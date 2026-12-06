// @generated automatically by Diesel CLI.

diesel::table! {
    signup_limit (id) {
        id -> Integer,
        last_signup -> Bigint,
        window_started -> Bigint,
        signup_count -> Integer,
    }
}

diesel::table! {
    users (username) {
        #[max_length = 255]
        username -> Varchar,
        #[max_length = 255]
        password -> Varchar,
        create -> Bigint,
        status -> Integer,
        last_visited -> Nullable<Bigint>,
        last_updated -> Nullable<Bigint>,
        #[max_length = 255]
        email -> Nullable<Varchar>,
        notes -> Text,
    }
}

diesel::allow_tables_to_appear_in_same_query!(
    signup_limit,
    users,
);
