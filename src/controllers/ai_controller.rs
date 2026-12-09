//! AI integration. Agents reach /api/ and /mcp with a personal token, and the
//! browser manages tokens under /client/ai/. Requests are forwarded to the Node
//! service in ai/, which is started here on the first request and exits by
//! itself once idle. The service saves through /internal/save, and so this
//! server stays the only writer of user data.

use axum::{
    body::{self, Body, Bytes},
    extract::{DefaultBodyLimit, Path, State},
    http::{HeaderMap, HeaderValue, Request, StatusCode},
    response::{IntoResponse, Response},
    routing::{any, post},
};
use diesel::prelude::*;
use diesel_async::RunQueryDsl;
use rand::distributions::Alphanumeric;
use rand::Rng;
use std::process::Stdio;
use std::sync::OnceLock;
use std::time::Duration;
use tokio::io::AsyncWriteExt;
use tokio::process::{Child, Command};
use tokio::sync::Mutex;

use crate::helpers::storage;
use crate::middleware::client_area::UserContextWithUserExtractor;
use crate::models::users::User;
use crate::schema::users::dsl::{last_updated, username, users};
use super::app_controller::*;

pub struct AiController;

static SERVICE: OnceLock<Mutex<Option<Child>>> = OnceLock::new();
static SECRET: OnceLock<String> = OnceLock::new();

fn secret() -> &'static str {
    SECRET.get_or_init(|| {
        rand::thread_rng().sample_iter(&Alphanumeric).take(40).map(char::from).collect()
    })
}

fn service_port() -> u16 {
    std::env::var("AI_PORT").ok().and_then(|x| x.parse().ok()).unwrap_or(3124)
}

impl Controller for AiController {
    fn route(state: SharedState) -> Router {
        Router::new()
            .route("/api", any(Self::public))
            .route("/api/", any(Self::public))
            .route("/api/*rest", any(Self::public))
            .route("/mcp", any(Self::public))
            .route("/mcp/*rest", any(Self::public))
            .route("/internal/save", post(Self::save))
            .layer(DefaultBodyLimit::max(20971520)) // 20 MiB, as for /overwrite
            .with_state(state)
    }
}

impl AiController {
    /// Starts the service unless it is running, and waits until it listens.
    async fn ensure_service(state: &SharedState) -> Result<(), String> {
        let mut service = SERVICE.get_or_init(|| Mutex::new(None)).lock().await;

        if let Some(child) = service.as_mut() {
            if let Ok(None) = child.try_wait() {
                return Ok(());
            }
        }

        let node = std::env::var("AI_NODE").unwrap_or_else(|_| "node".into());
        let script = std::env::var("AI_SCRIPT").unwrap_or_else(|_| "ai/server.js".into());
        let mut child = Command::new(node)
            .arg(script)
            .env("TC_SECRET", secret())
            .env("TC_PORT", service_port().to_string())
            .env("TC_APP_DIR", &state.app_root)
            .env("TC_SAVE_URL", format!("http://127.0.0.1:{}/internal/save", state.get_port()))
            // the service exits when this pipe closes, so it never outlives the server
            .stdin(Stdio::piped())
            .kill_on_drop(true)
            .spawn()
            .map_err(|e| format!("Could not start the AI service: {e}"))?;

        for _ in 0..100 {
            if let Ok(Some(status)) = child.try_wait() {
                return Err(format!("The AI service exited during startup ({status})."));
            }
            if tokio::net::TcpStream::connect(("127.0.0.1", service_port())).await.is_ok() {
                *service = Some(child);
                return Ok(());
            }
            tokio::time::sleep(Duration::from_millis(50)).await;
        }

        let _ = child.kill().await;
        Err("The AI service did not start in time.".into())
    }

    async fn forward(
        state: &SharedState,
        req: Request<Body>,
        path: String,
        extra: Vec<(&'static str, String)>,
    ) -> Response {
        let (parts, body) = req.into_parts();
        let body = match hyper014::body::to_bytes(body).await {
            Ok(x) => x,
            Err(_) => return StatusCode::BAD_REQUEST.into_response(),
        };

        let mut headers = HeaderMap::new();
        for (name, value) in parts.headers.iter() {
            let name_str = name.as_str();
            if name_str == "host" || name_str == "connection" || name_str.starts_with("x-tc-") {
                continue;
            }
            headers.append(name.clone(), value.clone());
        }
        headers.insert("x-tc-secret", HeaderValue::from_static(secret()));
        for (name, value) in extra {
            if let Ok(value) = HeaderValue::from_str(&value) {
                headers.insert(name, value);
            }
        }

        // The service may have exited for idleness just before this request,
        // and so a refused connection is retried once after a restart.
        for attempt in 0..2 {
            if let Err(msg) = Self::ensure_service(state).await {
                eprintln!("{} {msg}", chrono::Local::now());
                return (StatusCode::SERVICE_UNAVAILABLE, msg).into_response();
            }

            let mut builder = Request::builder()
                .method(parts.method.clone())
                .uri(format!("http://127.0.0.1:{}{}", service_port(), path));
            *builder.headers_mut().unwrap() = headers.clone();
            let request = builder.body(Body::from(body.clone())).unwrap();

            match client().request(request).await {
                Ok(response) => {
                    let (parts, body) = response.into_parts();
                    return Response::from_parts(parts, body::boxed(body));
                }
                Err(e) if attempt == 0 && e.is_connect() => {
                    tokio::time::sleep(Duration::from_millis(100)).await;
                }
                Err(e) => {
                    eprintln!("{} AI service request failed: {e}", chrono::Local::now());
                    return (StatusCode::BAD_GATEWAY, "The AI service failed to respond.").into_response();
                }
            }
        }
        StatusCode::BAD_GATEWAY.into_response()
    }

    /// /api/ and /mcp, which the service authenticates by token
    async fn public(State(state): State<SharedState>, req: Request<Body>) -> Response {
        let path = req.uri().path_and_query().map(|x| x.to_string()).unwrap_or_default();
        Self::forward(&state, req, path, vec![]).await
    }

    /// /client/ai/*, for the signed-in user in the browser
    pub async fn manage(
        State(state): State<SharedState>,
        UserContextWithUserExtractor(ucontext, _): UserContextWithUserExtractor,
        Path(rest): Path<String>,
        req: Request<Body>,
    ) -> Response {
        let query = req.uri().query().map(|q| format!("?{q}")).unwrap_or_default();
        let path = format!("/manage/{}{}", rest.trim_start_matches('/'), query);
        Self::forward(&state, req, path, vec![
            ("x-tc-user", ucontext.su.clone()),
            ("x-tc-root", ucontext.root.to_string()),
            ("x-tc-viewer", ucontext.user.clone()),
        ]).await
    }

    /// Saves a user's data for the service. The x-tc-base header carries the
    /// mtime the service loaded, and a 409 with the current mtime is returned
    /// when the file changed since.
    async fn save(State(state): State<SharedState>, headers: HeaderMap, body: Bytes) -> Response {
        let header = |name: &str| headers.get(name).and_then(|x| x.to_str().ok()).unwrap_or("");
        if header("x-tc-secret") != secret() {
            return StatusCode::FORBIDDEN.into_response();
        }

        let user = match User::get_by_uname(&state, header("x-tc-user")).await {
            Ok(Some(user)) => user,
            Ok(None) => return StatusCode::NOT_FOUND.into_response(),
            Err(_) => return StatusCode::INTERNAL_SERVER_ERROR.into_response(),
        };
        if body.last() != Some(&b'}') {
            return StatusCode::BAD_REQUEST.into_response();
        }
        if body.len() as u64 > user.quota() {
            return (StatusCode::PAYLOAD_TOO_LARGE,
                format!("File size {} KiB > user quota of {} KiB", body.len() / 1024, user.quota() / 1024)).into_response();
        }

        let path = user.data_path_app(&state);
        let suffix: String = rand::thread_rng().sample_iter(&Alphanumeric).take(4).map(char::from).collect();
        let tmp_path = format!("{path}.{suffix}.tmp");
        let written = async {
            let mut file = tokio::fs::File::create(&tmp_path).await?;
            file.write_all(&body).await?;
            file.sync_all().await
        }.await;
        if written.is_err() {
            return StatusCode::INTERNAL_SERVER_ERROR.into_response();
        }

        match storage::commit(&path, &tmp_path, Some(header("x-tc-base"))).await {
            Err(code) => code.into_response(),
            Ok(Err(current)) => (StatusCode::CONFLICT, current).into_response(),
            Ok(Ok(mtime)) => {
                if !user.is_root() {
                    if let Ok(mut con) = state.db().get().await {
                        let _ = diesel::update(users)
                            .filter(username.eq(&user.username))
                            .set(last_updated.eq(Some(crate::commons::timestamp() as i64)))
                            .execute(&mut *con)
                            .await;
                    }
                }
                mtime.into_response()
            }
        }
    }
}

fn client() -> &'static hyper014::Client<hyper014::client::HttpConnector> {
    static CLIENT: OnceLock<hyper014::Client<hyper014::client::HttpConnector>> = OnceLock::new();
    CLIENT.get_or_init(hyper014::Client::new)
}
