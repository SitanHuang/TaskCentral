use axum::{
    middleware::Next,
    response::Response,
    http::{
        Request,
        HeaderValue,
        header::CACHE_CONTROL
    }
};

/// Dev frontend files change often; make browsers revalidate them.
pub async fn dev_no_cache<B>(
    request: Request<B>,
    next: Next<B>,
) -> Response {
    let dev = request.uri().path().starts_with("/client-dev/");
    let mut res = next.run(request).await;

    if dev && !res.headers().contains_key(CACHE_CONTROL) {
        res.headers_mut().insert(CACHE_CONTROL, HeaderValue::from_static("no-cache"));
    }

    res
}
