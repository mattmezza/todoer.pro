//! Dedicated stable task URLs. Rendering uses the same live authorization as API reads.
use super::*;
pub(super) fn routes() -> Router<AppState> {
    Router::new().route("/tasks/{id}", get(legacy_page))
}
async fn legacy_page(
    State(s): State<AppState>,
    h: HeaderMap,
    Path(id): Path<String>,
    axum::extract::RawQuery(query): axum::extract::RawQuery,
) -> Result<Response, ApiError> {
    if super::public_http::requested(&s, &h, "task", &id).await? {
        return super::public_http::show(&s, "task", &id, 1).await;
    }
    let Ok(actor) = s.auth(&h, false) else {
        return Ok(Redirect::to("/signin").into_response());
    };
    let requested = id.clone();
    let alias = s
        .run(move |db| {
            let id = crate::defaults::resolve(&db.conn, "task", &id)?;
            let task = crate::core::task(&db.conn, &id)?;
            crate::core::access_rank(&db.conn, &actor, &task.list_id, 1)?;
            crate::defaults::public_id(&db.conn, "task", &task.id)
        })
        .await?;
    if requested == alias {
        return spa::shell(State(s), h).await;
    }
    Ok(resource_redirect(format!("/tasks/{alias}"), query))
}
#[cfg(test)]
mod tests {
    use super::*;
    use axum::{body::Body, http::Request};
    use http_body_util::BodyExt;
    use tower::ServiceExt;
    #[tokio::test]
    async fn task_routes_do_not_embed_inbox_or_parent_data() {
        let mut db = Store::memory().unwrap();
        db.seed_dev().unwrap();
        let inbox = crate::planning::ensure_personal_inbox(&db.conn, "dev").unwrap();
        let parent = db
            .capture(
                "dev",
                "breadcrumb-parent",
                Capture {
                    list_id: inbox.clone(),
                    tasks: vec![crate::core::NewTask {
                        title: "Inbox parent".into(),
                        description: String::new(),
                        parent_id: None,
                    }],
                },
            )
            .unwrap()
            .remove(0);
        let child = db
            .capture(
                "dev",
                "breadcrumb-child",
                Capture {
                    list_id: inbox.clone(),
                    tasks: vec![crate::core::NewTask {
                        title: "Inbox child".into(),
                        description: String::new(),
                        parent_id: Some(parent.id.clone()),
                    }],
                },
            )
            .unwrap()
            .remove(0);
        let regular = db
            .capture(
                "dev",
                "breadcrumb-list",
                Capture {
                    list_id: "inbox".into(),
                    tasks: vec![crate::core::NewTask {
                        title: "A task in a list".into(),
                        description: String::new(),
                        parent_id: None,
                    }],
                },
            )
            .unwrap()
            .remove(0);
        let urls: Vec<_> = [parent, child, regular]
            .iter()
            .map(|task| crate::defaults::public_id(&db.conn, "task", &task.id).unwrap())
            .collect();
        let app = router(AppState::new(
            Arc::new(Mutex::new(db)),
            "task-page-synthetic-token-24plus".into(),
            "http://127.0.0.1:8092".into(),
        ));
        for url in &urls {
            let response = app
                .clone()
                .oneshot(
                    Request::builder()
                        .uri(format!("/tasks/{url}"))
                        .header("authorization", "Bearer task-page-synthetic-token-24plus")
                        .body(Body::empty())
                        .unwrap(),
                )
                .await
                .unwrap();
            assert_eq!(response.status(), StatusCode::OK);
            let body = response.into_body().collect().await.unwrap().to_bytes();
            let html = String::from_utf8(body.to_vec()).unwrap();
            assert!(html.contains("site.js"));
            assert!(!html.contains("/lists/intake:"));
        }
    }
    #[tokio::test]
    async fn dedicated_task_page_is_authorized_sanitized_and_hides_guest_workspace_context() {
        let mut db = Store::memory().unwrap();
        db.seed_dev().unwrap();
        db.conn.execute_batch("INSERT INTO workspaces(id,title) VALUES('hidden-workspace','Hidden workspace sentinel');INSERT INTO workspace_members VALUES('hidden-workspace','other','owner');UPDATE lists SET workspace_id='hidden-workspace' WHERE id='inbox';").unwrap();
        let public = db
            .capture(
                "dev",
                "page-public",
                Capture {
                    list_id: "inbox".into(),
                    tasks: vec![crate::core::NewTask {
                        title: "Dedicated task sentinel".into(),
                        description: "**Preserved brief** <script>danger()</script>".into(),
                        parent_id: None,
                    }],
                },
            )
            .unwrap()
            .remove(0);
        let private = db
            .capture(
                "other",
                "page-private",
                Capture {
                    list_id: "private".into(),
                    tasks: vec![crate::core::NewTask {
                        title: "Private task sentinel".into(),
                        description: String::new(),
                        parent_id: None,
                    }],
                },
            )
            .unwrap()
            .remove(0);
        let public_url = crate::defaults::public_id(&db.conn, "task", &public.id).unwrap();
        let state = AppState::new(
            Arc::new(Mutex::new(db)),
            "task-page-synthetic-token-24plus".into(),
            "http://127.0.0.1:8092".into(),
        );
        let app = router(state);
        let response = app
            .clone()
            .oneshot(
                Request::builder()
                    .uri(format!("/tasks/{}", public_url))
                    .header("authorization", "Bearer task-page-synthetic-token-24plus")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(response.status(), StatusCode::OK);
        assert!(!response.headers().contains_key("location"));
        let html = String::from_utf8(
            response
                .into_body()
                .collect()
                .await
                .unwrap()
                .to_bytes()
                .to_vec(),
        )
        .unwrap();
        assert!(html.contains("site.js"));
        assert!(!html.contains("Dedicated task sentinel"));
        assert!(!html.contains("Hidden workspace sentinel"));
        let response = app
            .oneshot(
                Request::builder()
                    .uri(format!("/tasks/{}", private.id))
                    .header("authorization", "Bearer task-page-synthetic-token-24plus")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(response.status(), StatusCode::FORBIDDEN);
        let body = response.into_body().collect().await.unwrap().to_bytes();
        assert!(!String::from_utf8_lossy(&body).contains("Private task sentinel"));
    }
}
