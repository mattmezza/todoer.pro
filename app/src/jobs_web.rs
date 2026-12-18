//! Read-only account job visibility; no queue mutation or transport disclosure.
use super::*;
use crate::jobs::{JobPage, JobQuery};
pub(super) fn routes() -> Router<AppState> {
    Router::new()
        .route("/api/v1/jobs", get(api))
        .route("/settings/jobs", get(super::settings_api::shell))
}
async fn load(s: &AppState, h: &HeaderMap, q: JobQuery) -> Result<JobPage, ApiError> {
    let actor = s.auth(h, false)?;
    s.run(move |db| db.job_status(&actor, q)).await
}
async fn api(
    State(s): State<AppState>,
    h: HeaderMap,
    Query(q): Query<JobQuery>,
) -> Result<Response, ApiError> {
    Ok((
        [(header::CACHE_CONTROL, "no-store, private")],
        Json(load(&s, &h, q).await?),
    )
        .into_response())
}
#[cfg(test)]
mod tests {
    use super::*;
    use crate::auth::{AuthStore, Permission};
    use axum::{body::Body, http::Request};
    use http_body_util::BodyExt;
    use tower::ServiceExt;
    struct Fixture {
        state: AppState,
        dir: std::path::PathBuf,
        cookie: String,
        token: String,
        admin: crate::auth::AgentGrant,
        scoped: crate::auth::AgentGrant,
        reader: crate::auth::AgentGrant,
        other: crate::auth::AgentGrant,
    }
    impl Fixture {
        fn new() -> Self {
            let dir = std::env::temp_dir().join(format!("todoer-jobs-{}", uuid::Uuid::new_v4()));
            std::fs::create_dir(&dir).unwrap();
            let path = dir.join("synthetic.db");
            let mut db = Store::open(path.to_str().unwrap()).unwrap();
            db.seed_dev().unwrap();
            db.conn.execute("INSERT INTO digest_outbox(id,user_id,kind,period,status,attempts,available_at,lease_owner,lease_token,last_error) VALUES('own-job','dev','daily','2026-10-26','pending',2,1,'secret-owner','secret-lease','secret-endpoint-or-recipient'),('other-job','other','daily','2026-10-26','dead',5,2,NULL,NULL,'other-secret')",[]).unwrap();
            let auth = AuthStore::open(path.to_str().unwrap()).unwrap();
            let session = auth.issue_session("dev", 3600).unwrap();
            let audience = "https://todoer.example/api/v1";
            let admin = auth
                .issue_agent("dev", audience, vec![Permission::Admin], None, None, 3600)
                .unwrap();
            let scoped = auth
                .issue_agent(
                    "dev",
                    audience,
                    vec![Permission::Admin],
                    Some(vec!["inbox".into()]),
                    None,
                    3600,
                )
                .unwrap();
            let reader = auth
                .issue_agent("dev", audience, vec![Permission::Read], None, None, 3600)
                .unwrap();
            let other = auth
                .issue_agent("other", audience, vec![Permission::Admin], None, None, 3600)
                .unwrap();
            let cookie = format!(
                "todoer_session={}; todoer_csrf={}",
                session.token, session.csrf
            );
            let state = AppState::production(
                Arc::new(Mutex::new(db)),
                auth,
                crate::oidc::GoogleOidc::test_fixture(),
                "https://todoer.example".into(),
            );
            Self {
                state,
                dir,
                cookie,
                token: session.token,
                admin,
                scoped,
                reader,
                other,
            }
        }
        async fn get(
            &self,
            path: &str,
            credential: Option<&str>,
        ) -> (StatusCode, String, Option<String>) {
            let mut req = Request::builder().uri(path);
            if let Some(token) = credential {
                req = req.header(header::AUTHORIZATION, format!("Bearer {token}"));
            } else {
                req = req.header(header::COOKIE, &self.cookie);
            }
            let response = routes()
                .with_state(self.state.clone())
                .oneshot(req.body(Body::empty()).unwrap())
                .await
                .unwrap();
            let status = response.status();
            let cache = response
                .headers()
                .get(header::CACHE_CONTROL)
                .map(|v| v.to_str().unwrap().to_owned());
            let body = response.into_body().collect().await.unwrap().to_bytes();
            (status, String::from_utf8(body.to_vec()).unwrap(), cache)
        }
    }
    impl Drop for Fixture {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.dir);
        }
    }
    #[tokio::test]
    async fn authenticated_router_hides_other_accounts_and_transport_data() {
        let f = Fixture::new();
        let (status, body, cache) = f.get("/api/v1/jobs", None).await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(cache.as_deref(), Some("no-store, private"));
        assert!(body.contains("own-job"));
        assert!(!body.contains("other-job"));
        assert!(!body.contains("secret"));
        assert!(body.contains("delivery_failed_or_ambiguous"));
        let (status, html, _) = f.get("/settings/jobs", None).await;
        assert_eq!(status, StatusCode::OK);
        assert!(html.contains("Enable JavaScript to open Todoer"));
        assert!(!html.contains("own-job"));
        assert!(!html.contains("secret"));
        assert!(!html.contains("other-job"));
        let (status, body, _) = f.get("/api/v1/jobs", Some(&f.other.token)).await;
        assert_eq!(status, StatusCode::OK);
        assert!(body.contains("other-job"));
        assert!(!body.contains("own-job"));
        assert!(
            !f.get("/api/v1/jobs?status=dead", Some(&f.admin.token))
                .await
                .1
                .contains("own-job")
        );
        assert_eq!(
            f.get("/api/v1/jobs?limit=101", None).await.0,
            StatusCode::BAD_REQUEST
        );
    }
    #[tokio::test]
    async fn job_counts_require_live_unbounded_admin_and_page_requires_browser() {
        let f = Fixture::new();
        assert_eq!(
            f.get("/api/v1/jobs", Some(&f.scoped.token)).await.0,
            StatusCode::FORBIDDEN
        );
        let workspace = f
            .state
            .production
            .as_ref()
            .unwrap()
            .store
            .lock()
            .unwrap()
            .issue_agent(
                "dev",
                "https://todoer.example/api/v1",
                vec![Permission::Admin],
                None,
                Some("synthetic-workspace".into()),
                3600,
            )
            .unwrap();
        assert_eq!(
            f.get("/api/v1/jobs", Some(&workspace.token)).await.0,
            StatusCode::FORBIDDEN
        );

        assert_eq!(
            f.get("/api/v1/jobs", Some(&f.reader.token)).await.0,
            StatusCode::FORBIDDEN
        );
        assert_eq!(
            f.get("/api/v1/jobs", Some(&f.admin.token)).await.0,
            StatusCode::OK
        );
        assert_eq!(
            f.get("/settings/jobs", Some(&f.admin.token)).await.0,
            StatusCode::FORBIDDEN
        );
        f.state
            .store
            .lock()
            .unwrap()
            .conn
            .execute(
                "UPDATE auth_agents SET expires_at=0 WHERE id=?1",
                [&workspace.id],
            )
            .unwrap();
        assert_eq!(
            f.get("/api/v1/jobs", Some(&workspace.token)).await.0,
            StatusCode::UNAUTHORIZED
        );

        f.state
            .production
            .as_ref()
            .unwrap()
            .store
            .lock()
            .unwrap()
            .revoke_agent("dev", &f.admin.id)
            .unwrap();
        assert_eq!(
            f.get("/api/v1/jobs", Some(&f.admin.token)).await.0,
            StatusCode::UNAUTHORIZED
        );
        f.state
            .production
            .as_ref()
            .unwrap()
            .store
            .lock()
            .unwrap()
            .revoke_session(&f.token)
            .unwrap();
        assert_eq!(
            f.get("/api/v1/jobs", None).await.0,
            StatusCode::UNAUTHORIZED
        );
    }
}
