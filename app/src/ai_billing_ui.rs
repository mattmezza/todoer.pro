//! Browser routes for account AI controls and platform administration.
use super::*;

pub(super) fn routes() -> Router<AppState> {
    let mut routes = Router::new()
        .route("/settings/billing", get(super::settings_api::shell))
        .route("/settings/ai/setup", get(super::settings_api::shell))
        .route("/settings/ai/usage", get(super::settings_api::shell));
    for path in [
        "/admin",
        "/admin/finance",
        "/admin/access",
        "/admin/models",
        "/admin/credits",
        "/admin/operations",
        "/admin/audit",
    ] {
        routes = routes.route(path, get(admin_shell));
    }
    routes
}

async fn admin_shell(State(s): State<AppState>, h: HeaderMap) -> Result<Response, ApiError> {
    admin_email::administrator(&s, &h, false).await?;
    super::settings_api::shell(State(s), h).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{body::Body, http::Request};
    use tower::ServiceExt;

    #[tokio::test]
    async fn admin_page_rejects_regular_and_bearer_accounts() {
        let mut db = Store::memory().unwrap();
        db.seed_dev().unwrap();
        let state = AppState::new(
            Arc::new(Mutex::new(db)),
            "synthetic-ui-token-at-least-24".into(),
            "http://127.0.0.1:8092".into(),
        );
        let csrf = state.csrf.clone();
        let store = state.store.clone();
        let app = router(state);
        let login = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/signin")
                    .header("content-type", "application/x-www-form-urlencoded")
                    .header("origin", "http://127.0.0.1:8092")
                    .body(Body::from(format!("csrf={csrf}")))
                    .unwrap(),
            )
            .await
            .unwrap();
        let cookie = login.headers()["set-cookie"]
            .to_str()
            .unwrap()
            .split(';')
            .next()
            .unwrap();
        for path in ["/settings/ai", "/settings/ai/setup", "/settings/ai/tools"] {
            let response = app
                .clone()
                .oneshot(
                    Request::builder()
                        .uri(path)
                        .header("cookie", cookie)
                        .body(Body::empty())
                        .unwrap(),
                )
                .await
                .unwrap();
            assert_eq!(response.status(), StatusCode::OK);
            let bytes = axum::body::to_bytes(response.into_body(), usize::MAX)
                .await
                .unwrap();
            let body = String::from_utf8(bytes.to_vec()).unwrap();
            assert!(body.contains("site.js"), "{path} did not load the SPA");
            assert!(!body.contains("data-ai-key"));
        }
        for (path, authorization) in [
            "/admin",
            "/admin/finance",
            "/admin/access",
            "/admin/models",
            "/admin/credits",
            "/admin/operations",
            "/admin/audit",
        ]
        .into_iter()
        .flat_map(|path| [false, true].map(|bearer| (path, bearer)))
        {
            let mut request = Request::builder().uri(path);
            if authorization {
                request = request.header("authorization", "Bearer synthetic-ui-token-at-least-24");
            } else {
                request = request.header("cookie", cookie);
            }
            assert_eq!(
                app.clone()
                    .oneshot(request.body(Body::empty()).unwrap())
                    .await
                    .unwrap()
                    .status(),
                StatusCode::FORBIDDEN
            );
        }
        store
            .lock()
            .unwrap()
            .conn
            .execute("INSERT INTO auth_admins VALUES('dev')", [])
            .unwrap();
        for screen in [
            "finance",
            "access",
            "models",
            "credits",
            "operations",
            "audit",
        ] {
            let response = app
                .clone()
                .oneshot(
                    Request::builder()
                        .uri(format!("/admin/{screen}"))
                        .header("cookie", cookie)
                        .body(Body::empty())
                        .unwrap(),
                )
                .await
                .unwrap();
            assert_eq!(response.status(), StatusCode::OK);
            let bytes = axum::body::to_bytes(response.into_body(), usize::MAX)
                .await
                .unwrap();
            let body = String::from_utf8(bytes.to_vec()).unwrap();
            assert!(body.contains("Enable JavaScript to open Todoer"));
            assert!(!body.contains("data-admin-screen="));
        }
    }
}
