use super::*;
use crate::notifications::Preferences;

pub(super) fn routes() -> Router<AppState> {
    Router::new()
        .route("/api/v1/account/settings", get(account))
        .route(
            "/api/v1/notification-preferences",
            axum::routing::patch(update_preferences),
        )
        .route(
            "/api/v1/account/session-duration",
            axum::routing::put(account_http::update_session_duration),
        )
        .layer(tower_http::set_header::SetResponseHeaderLayer::overriding(
            header::CACHE_CONTROL,
            axum::http::HeaderValue::from_static("private, no-store"),
        ))
}

pub(super) async fn shell(State(s): State<AppState>, h: HeaderMap) -> Result<Response, ApiError> {
    if h.contains_key(header::AUTHORIZATION) {
        return Err(Error::Forbidden.into());
    }
    super::spa::shell(State(s), h).await
}

fn browser(s: &AppState, h: &HeaderMap, write: bool) -> Result<String, ApiError> {
    if h.contains_key(header::AUTHORIZATION) || (write && !s.origin_ok(h)) {
        return Err(Error::Forbidden.into());
    }
    s.auth(h, write)
}

async fn account(State(s): State<AppState>, h: HeaderMap) -> Result<Json<Value>, ApiError> {
    browser(&s, &h, false)?;
    Ok(Json(json!({
        "session_until_sign_out": browser_auth::session_until_sign_out(&s, &h)?,
        "account_security": s.production.is_some(),
        "credential_management": s.production.is_some(),
        "push_available": s.production.is_some() && s.push.is_some()
    })))
}

async fn update_preferences(
    State(s): State<AppState>,
    h: HeaderMap,
    Json(patch): Json<serde_json::Map<String, Value>>,
) -> Result<Json<Preferences>, ApiError> {
    let actor = browser(&s, &h, true)?;
    Ok(Json(
        s.run(move |db| {
            let mut document = serde_json::to_value(db.notification_preferences(&actor)?)
                .expect("notification preferences serialize");
            for (key, value) in patch {
                if key == "collapsed_sections" || document.get(&key).is_none() {
                    return Err(Error::Invalid(format!(
                        "Unknown settings preference: {key}"
                    )));
                }
                document[&key] = value;
            }
            let preferences = serde_json::from_value(document)
                .map_err(|error| Error::Invalid(format!("Invalid preference: {error}")))?;
            db.set_notification_preferences(&actor, preferences)
        })
        .await?,
    ))
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{body::Body, http::Request};
    use tower::ServiceExt;

    #[tokio::test]
    async fn preference_patch_preserves_other_preferences_and_requires_browser_csrf() {
        let mut db = Store::memory().unwrap();
        db.seed_dev().unwrap();
        let state = AppState::new(
            Arc::new(Mutex::new(db)),
            "synthetic-settings-token-at-least-24".into(),
            "http://127.0.0.1:8092".into(),
        );
        let csrf = state.csrf.clone();
        let app = router(state);
        let login = app
            .clone()
            .oneshot(
                Request::post("/signin")
                    .header(header::CONTENT_TYPE, "application/x-www-form-urlencoded")
                    .body(Body::from(format!("csrf={csrf}")))
                    .unwrap(),
            )
            .await
            .unwrap();
        let cookie = login.headers()[header::SET_COOKIE]
            .to_str()
            .unwrap()
            .split(';')
            .next()
            .unwrap();
        let patch = |proof: &str, body: &'static str| {
            Request::patch("/api/v1/notification-preferences")
                .header(header::COOKIE, cookie)
                .header(header::CONTENT_TYPE, "application/json")
                .header("x-csrf-token", proof)
                .body(Body::from(body))
                .unwrap()
        };
        let rejected = app
            .clone()
            .oneshot(patch("wrong", r#"{"font":"inter"}"#))
            .await
            .unwrap();
        assert_eq!(rejected.status(), StatusCode::FORBIDDEN);
        let appearance = app
            .clone()
            .oneshot(patch(&csrf, r#"{"font":"inter","corner_radius":"small","progress_animation":"30s","completion_sound":"felt","reopening_sound":"pulse","auto_settle_completed":false}"#))
            .await
            .unwrap();
        assert_eq!(appearance.status(), StatusCode::OK);
        for document in [
            r#"{"completion_sound":"unknown"}"#,
            r#"{"progress_animation":"unknown"}"#,
        ] {
            let invalid = app.clone().oneshot(patch(&csrf, document)).await.unwrap();
            assert_eq!(invalid.status(), StatusCode::BAD_REQUEST);
        }
        let calendar = app
            .oneshot(patch(
                &csrf,
                r#"{"timezone":"Europe/Zurich","week_start":7}"#,
            ))
            .await
            .unwrap();
        assert_eq!(calendar.status(), StatusCode::OK);
        let body = axum::body::to_bytes(calendar.into_body(), 10_000)
            .await
            .unwrap();
        let preferences: Preferences = serde_json::from_slice(&body).unwrap();
        assert_eq!(preferences.font, "inter");
        assert_eq!(preferences.corner_radius, "small");
        assert_eq!(preferences.progress_animation, "30s");
        assert_eq!(preferences.completion_sound, "felt");
        assert_eq!(preferences.reopening_sound, "pulse");
        assert!(!preferences.auto_settle_completed);
        assert_eq!(preferences.timezone, "Europe/Zurich");
        assert_eq!(preferences.week_start, 7);
    }
}
