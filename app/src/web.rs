#[path = "account_web.rs"]
mod account_http;
#[path = "activity_web.rs"]
mod activity_http;
#[path = "admin_email_web.rs"]
mod admin_email;
#[path = "agent_features.rs"]
pub(crate) mod agent_features;
#[path = "agent_web.rs"]
mod agent_http;
#[path = "ai_billing_ui.rs"]
mod ai_billing_ui;
#[path = "ai_policy_web.rs"]
mod ai_policy_http;
#[path = "ai_usage_web.rs"]
mod ai_usage_http;
#[path = "archive_web.rs"]
mod archive_http;
#[path = "assist_web.rs"]
mod assist_http;
#[path = "billing_web.rs"]
mod billing_http;
#[path = "auth_web.rs"]
mod browser_auth;
#[path = "browser_panel.rs"]
mod browser_panel;
#[path = "checklist_web.rs"]
mod checklist_http;
#[path = "cli_auth_web.rs"]
mod cli_auth_http;
#[path = "discussion_web.rs"]
mod discussion_http;
#[path = "invitation_web.rs"]
mod invitation_http;
#[path = "jobs_web.rs"]
mod jobs_http;
#[path = "list_move_web.rs"]
mod list_move_http;
#[path = "navigation_web.rs"]
mod navigation_http;
#[path = "notification_web.rs"]
mod notification_http;
#[path = "oauth_web.rs"]
mod oauth_http;
#[path = "onboarding_web.rs"]
mod onboarding_http;
#[path = "workspace_web.rs"]
mod organization;
#[path = "organization_api.rs"]
mod organization_api;
#[path = "planning_web.rs"]
mod planning_http;
#[path = "public_web.rs"]
mod public_http;
#[path = "push_web.rs"]
mod push_http;
#[path = "reports_web.rs"]
mod reports_http;
#[path = "scheduling_web.rs"]
mod scheduling_http;
#[path = "section_move_web.rs"]
mod section_move_http;
#[path = "settings_api.rs"]
mod settings_api;
#[path = "sidebar_ui.rs"]
mod sidebar_ui;
#[path = "spa.rs"]
mod spa;
#[path = "statistics_web.rs"]
mod statistics_http;
#[path = "search_web.rs"]
mod structured_search;
#[path = "task_page.rs"]
mod task_page;
#[path = "taxonomy_web.rs"]
pub(crate) mod taxonomy_http;
#[path = "transfer_web.rs"]
mod transfer_http;
#[path = "view_web.rs"]
mod view_http;
use crate::core::{Capture, Change, Error, List, Store, Task};
use askama::Template;
use axum::{
    Form, Json, Router,
    extract::{DefaultBodyLimit, Path, Query, State},
    http::{HeaderMap, StatusCode, header},
    response::{Html, IntoResponse, Redirect, Response},
    routing::{get, patch, post},
};
use rusqlite::OptionalExtension;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::sync::{Arc, Mutex};
use tower_http::services::ServeDir;
#[path = "static_assets.rs"]
mod static_assets;

#[derive(Clone)]
pub struct AppState {
    store: Arc<Mutex<Store>>,
    accounts: Arc<account_http::AccountRuntime>,
    production: Option<Arc<browser_auth::ProductionAuth>>,
    storage: Option<Arc<crate::object_storage::ObjectStorage>>,
    invitations: Option<Arc<crate::invitations::InvitationSigner>>,
    push: Option<Arc<crate::push::PushTransport>>,
    pub(crate) assist: crate::assist::AssistService,
    token_hash: [u8; 32],
    sessions: Arc<Mutex<std::collections::HashMap<[u8; 32], std::time::Instant>>>,
    csrf: String,
    origin: String,
    stopping: Arc<std::sync::atomic::AtomicBool>,
}
impl AppState {
    pub fn new(store: Arc<Mutex<Store>>, token: String, origin: String) -> Self {
        Self {
            store,
            production: None,
            accounts: Arc::new(account_http::AccountRuntime::new(
                &origin,
                uuid::Uuid::new_v4().to_string(),
            )),
            storage: None,
            invitations: None,
            push: None,
            assist: crate::assist::AssistService::default(),
            token_hash: Sha256::digest(token.as_bytes()).into(),
            sessions: Arc::new(Mutex::new(std::collections::HashMap::new())),
            csrf: uuid::Uuid::new_v4().to_string(),
            origin,
            stopping: Arc::new(std::sync::atomic::AtomicBool::new(false)),
        }
    }
    pub fn with_account_key(mut self, key: &str) -> Self {
        self.accounts = Arc::new(account_http::AccountRuntime::new(
            &self.origin,
            key.to_owned(),
        ));
        self
    }
    pub fn with_assist(mut self, assist: crate::assist::AssistService) -> Self {
        self.assist = assist;
        self
    }
    pub fn with_storage(mut self, storage: Option<crate::object_storage::ObjectStorage>) -> Self {
        self.storage = storage.map(Arc::new);
        self
    }
    pub fn with_invitations(mut self, signer: crate::invitations::InvitationSigner) -> Self {
        self.invitations = Some(Arc::new(signer));
        self
    }
    pub fn with_push(mut self, push: Option<crate::push::PushTransport>) -> Self {
        self.push = push.map(Arc::new);
        self
    }
    pub fn start_push_worker(&self) -> Option<tokio::task::JoinHandle<()>> {
        self.push
            .as_ref()
            .map(|transport| push_http::start_push_worker(self.clone(), transport.as_ref().clone()))
    }
    pub fn start_ai_accounting_worker(&self) -> tokio::task::JoinHandle<()> {
        let state = self.clone();
        tokio::spawn(async move {
            let mut interval = tokio::time::interval(std::time::Duration::from_secs(60));
            loop {
                interval.tick().await;
                if state.stopping.load(std::sync::atomic::Ordering::SeqCst) {
                    break;
                }
                let _ = state.run(|db| db.ai_reconcile_expired()).await;
            }
        })
    }
    pub fn start_billing_worker(&self) -> Option<tokio::task::JoinHandle<()>> {
        billing_http::start_worker(self.clone())
    }
    pub fn start_statistics_worker(&self) -> tokio::task::JoinHandle<()> {
        statistics_http::start_statistics_worker(self.clone())
    }
    pub fn request_shutdown(&self) {
        self.stopping
            .store(true, std::sync::atomic::Ordering::SeqCst);
    }
    fn auth(&self, h: &HeaderMap, write: bool) -> Result<String, ApiError> {
        if self.production.is_some() {
            return self.production_actor(h, write, false);
        }
        if let Some(token) = h
            .get(header::AUTHORIZATION)
            .and_then(|v| v.to_str().ok())
            .and_then(|s| s.strip_prefix("Bearer "))
        {
            let hash: [u8; 32] = Sha256::digest(token.as_bytes()).into();
            let diff = hash
                .iter()
                .zip(self.token_hash)
                .fold(0u8, |a, (x, y)| a | (x ^ y));
            if diff == 0 {
                return Ok("dev".into());
            }
            if let Ok(db) = self.store.lock()
                && let Ok(actor) = db.cli_bearer(
                    token,
                    &format!("{}/api/v1", self.origin.trim_end_matches('/')),
                    write,
                )
            {
                return Ok(actor);
            }
        }
        let cookie_ok = session_cookie(h).is_some_and(|value| {
            let hash: [u8; 32] = Sha256::digest(value.as_bytes()).into();
            self.sessions
                .lock()
                .ok()
                .and_then(|sessions| sessions.get(&hash).copied())
                .is_some_and(|created| {
                    created.elapsed() < std::time::Duration::from_secs(12 * 60 * 60)
                })
        });
        if cookie_ok {
            if write && h.get("x-csrf-token").and_then(|v| v.to_str().ok()) != Some(&self.csrf) {
                return Err(ApiError(
                    StatusCode::FORBIDDEN,
                    "csrf",
                    "Reload before saving".into(),
                ));
            }
            return Ok("dev".into());
        }
        Err(ApiError(
            StatusCode::UNAUTHORIZED,
            "unauthorized",
            "Authentication required".into(),
        ))
    }
    pub(crate) async fn run<T: Send + 'static>(
        &self,
        f: impl FnOnce(&mut Store) -> Result<T, Error> + Send + 'static,
    ) -> Result<T, ApiError> {
        let store = self.store.clone();
        let request_id = crate::audit::REQUEST_ID.try_with(Clone::clone).ok();
        tokio::task::spawn_blocking(move || {
            let mut guard = store
                .lock()
                .map_err(|_| Error::Invalid("Database unavailable".into()))?;
            crate::audit::with_request(request_id, || f(&mut guard))
        })
        .await
        .map_err(|_| {
            ApiError(
                StatusCode::INTERNAL_SERVER_ERROR,
                "internal",
                "Operation failed".into(),
            )
        })?
        .map_err(Into::into)
    }
}
#[derive(Debug)]
pub struct ApiError(
    pub(crate) StatusCode,
    pub(crate) &'static str,
    pub(crate) String,
);
impl From<Error> for ApiError {
    fn from(e: Error) -> Self {
        match e {
            Error::Invalid(s) => Self(StatusCode::BAD_REQUEST, "invalid", s),
            Error::NotFound => Self(StatusCode::NOT_FOUND, "not_found", "Not found".into()),
            Error::Forbidden => Self(StatusCode::FORBIDDEN, "forbidden", "Access denied".into()),
            Error::Conflict(s) => Self(StatusCode::CONFLICT, "conflict", s),
            Error::Database(_) => Self(
                StatusCode::INTERNAL_SERVER_ERROR,
                "database",
                "Database operation failed".into(),
            ),
        }
    }
}
impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        (
            self.0,
            Json(json!({"error":{"code":self.1,"message":self.2}})),
        )
            .into_response()
    }
}

pub fn router(state: AppState) -> Router {
    Router::new()
        .route("/", get(home))
        .route("/sw.js", get(service_worker))
        .route("/signin", get(signin).post(login))
        .route("/signup", get(signup))
        .route("/forgot-password", get(forgot_screen))
        .route("/reset-password", get(reset_screen))
        .route("/verify-email", get(verify_screen))
        .route("/auth/google", get(browser_auth::google_start))
        .route("/auth/google/callback", get(browser_auth::google_callback))
        .route("/logout", post(logout))
        .route("/capture", get(capture_page).post(capture_form))
        .route(
            "/api/extension/panel",
            post(browser_panel::connect).get(browser_panel::verify_frame),
        )
        .route("/lists/{id}", get(legacy_list_page))
        .route("/health", get(|| async { Json(json!({"status":"ok"})) }))
        .route("/ready", get(ready))
        .route("/api/v1/lists", get(lists))
        .route("/api/v1/view/{kind}/{reference}", get(view_http::view))
        .route("/api/v1/overview/{kind}", get(view_http::overview))
        .route(
            "/api/v1/archive/{kind}/{reference}",
            axum::routing::put(archive_http::change),
        )
        .route("/api/v1/cli/overview/{kind}", get(view_http::overview))
        .route("/api/v1/cli/tags/{id}", get(view_http::tag))
        .route(
            "/api/v1/cli/lifecycle/{kind}/{reference}",
            post(archive_http::change),
        )
        .route("/api/v1/lists/{id}/tasks", get(tasks))
        .route("/api/v1/capture", post(capture))
        .route("/api/v1/capture/options", get(capture_options))
        .route(
            "/api/v1/capture/preferences",
            get(capture_preferences).put(save_capture_preferences),
        )
        .route("/api/v1/search", get(search))
        .route("/api/v1/tasks/{id}/move-preview", get(move_preview))
        .route("/api/v1/tasks/{id}", get(get_task).patch(update))
        .route("/api/v1/tasks/{id}/subtree", get(subtree))
        .route("/api/v1/tasks/{id}/structured-edit", post(structured_edit))
        .route("/api/v1/tasks/{id}/subtree/query", post(subtree_query))
        .route("/api/v1/tasks/{id}/move", post(move_task))
        .route("/api/v1/changes", get(changes))
        .route("/api/v1/events", get(events))
        .route("/api/v1/trash", get(trash_tasks))
        .route("/api/v1/tasks/{id}/trash", post(trash_task))
        .route("/api/v1/tasks/{id}/restore", post(restore_task))
        .route("/api/v1/history/{seq}/undo", post(undo))
        .route(
            "/api/v1/history/{seq}/undo-completion",
            post(undo_completion),
        )
        .route("/api/v1/capabilities", get(capabilities))
        .route("/api/v1/openapi.json", get(openapi))
        .route("/search", get(spa::shell))
        .route("/trash", get(spa::shell))
        .route("/activity", get(home))
        .fallback(not_found)
        .route(
            &format!("{}{{colors}}", static_assets::PALETTE_BASE),
            get(static_assets::palette),
        )
        .nest_service(
            static_assets::BASE.trim_end_matches('/'),
            ServeDir::new(static_assets::directory())
                .precompressed_br()
                .precompressed_gzip(),
        )
        .route("/assets/manifest.webmanifest", get(static_assets::manifest))
        .nest_service(
            "/assets",
            ServeDir::new(static_assets::directory())
                .precompressed_br()
                .precompressed_gzip(),
        )
        .nest_service("/legacy-assets", ServeDir::new("app/assets/icons"))
        .layer(DefaultBodyLimit::max(128 * 1024))
        .merge(spa::routes())
        .merge(settings_api::routes())
        .merge(organization_api::routes())
        .merge(checklist_http::routes())
        .merge(activity_http::routes())
        .merge(planning_http::routes())
        .merge(reports_http::routes())
        .merge(public_http::routes())
        .merge(oauth_http::routes())
        .merge(account_http::routes())
        .merge(onboarding_http::routes())
        .merge(cli_auth_http::routes())
        .merge(organization::routes())
        .merge(agent_http::routes())
        .merge(agent_features::routes())
        .merge(invitation_http::routes())
        .merge(navigation_http::routes())
        .merge(list_move_http::routes())
        .merge(push_http::routes())
        .merge(structured_search::routes())
        .merge(statistics_http::routes())
        .merge(assist_http::routes())
        .merge(ai_policy_http::routes())
        .merge(ai_usage_http::routes())
        .merge(billing_http::routes())
        .merge(ai_billing_ui::routes())
        .merge(admin_email::routes())
        .merge(jobs_http::routes())
        .merge(notification_http::routes())
        .merge(task_page::routes())
        .merge(section_move_http::routes())
        .merge(taxonomy_http::routes())
        .merge(transfer_http::routes())
        .merge(discussion_http::routes())
        .merge(scheduling_http::routes())
        .with_state(state.clone())
        .merge(
            crate::mcp::router(state.clone()).layer(axum::middleware::from_fn_with_state(
                state.clone(),
                mcp_auth,
            )),
        )
        .layer(axum::middleware::from_fn_with_state(
            state.clone(),
            public_http::metadata_layer,
        ))
        .layer(axum::middleware::from_fn_with_state(
            state,
            response_security,
        ))
        // Compression wraps HTML versioning and excludes SSE by default.
        .layer(tower_http::compression::CompressionLayer::new())
}
async fn home(State(s): State<AppState>, h: HeaderMap) -> Result<Redirect, ApiError> {
    Ok(Redirect::to(if s.auth(&h, false).is_ok() {
        "/inbox"
    } else {
        "/signin"
    }))
}

fn encode_query(value: &str) -> String {
    value
        .bytes()
        .map(|b| {
            if b.is_ascii_alphanumeric() || b"-._~".contains(&b) {
                char::from(b).to_string()
            } else {
                format!("%{b:02X}")
            }
        })
        .collect()
}
#[derive(Deserialize, Default)]
struct SigninQuery {
    next: Option<String>,
    step: Option<String>,
}
async fn forgot_screen(
    State(s): State<AppState>,
    Query(mut q): Query<SigninQuery>,
) -> Html<String> {
    q.step = Some("forgot".into());
    auth_screen(s, q, false)
}
async fn reset_screen(State(s): State<AppState>, Query(mut q): Query<SigninQuery>) -> Html<String> {
    q.step = Some("reset".into());
    auth_screen(s, q, false)
}
async fn verify_screen(
    State(s): State<AppState>,
    Query(mut q): Query<SigninQuery>,
) -> Html<String> {
    q.step = Some("verify".into());
    auth_screen(s, q, false)
}
async fn signup(State(s): State<AppState>, Query(q): Query<SigninQuery>) -> Html<String> {
    auth_screen(s, q, true)
}
async fn signin(
    State(s): State<AppState>,
    h: HeaderMap,
    Query(q): Query<SigninQuery>,
) -> Html<String> {
    if browser_panel::frame_ancestor("/signin", &h).is_some() {
        return browser_panel::signin_link(q.next.as_deref());
    }
    auth_screen(s, q, false)
}
fn auth_screen(s: AppState, q: SigninQuery, signup: bool) -> Html<String> {
    let next = browser_auth::safe_next(q.next.as_deref());
    let encoded = encode_query(&next);
    let capture_draft = if next.split('?').next() == Some("/capture") {
        r#"<script type="module" src="/assets/browser-capture.js"></script>"#
    } else {
        ""
    };
    let step = q.step.as_deref().unwrap_or("");
    let title = if step == "mfa" {
        "One more step."
    } else if step == "forgot" {
        "Forgot your password?"
    } else if step == "reset" {
        "Choose a new password."
    } else if step == "verify" {
        "Confirm your email."
    } else if signup {
        "Make room for what matters."
    } else {
        "Welcome back."
    };
    let intro = if signup {
        "A little clarity for everything you want to do."
    } else {
        "Your tasks, plans, and a little peace of mind."
    };
    let content = if s.production.is_some() {
        let policy = s
            .production
            .as_ref()
            .and_then(|a| a.store.lock().ok().and_then(|db| db.auth_policy().ok()));
        let Some(policy) = policy else {
            return Html("Sign-in is temporarily unavailable. Please try again.".into());
        };
        let mode = match step {
            "mfa" | "forgot" | "reset" | "verify" => step,
            _ if signup => "register",
            _ => "login",
        };
        format!(
            r#"<div id="auth" data-mode="{mode}" data-next="{}" data-google="{}" data-signup="{}"></div><script type="module" src="/assets/account-auth.js"></script>"#,
            scheduling_http::esc(&next),
            policy.google_enabled,
            policy.signup_enabled
        )
    } else {
        let action = if q.next.is_some() {
            format!("/signin?next={encoded}")
        } else {
            "/signin".into()
        };
        format!(
            r#"<form method="post" action="{action}"><input type="hidden" name="csrf" value="{}"><button class="primary auth-dev">Enter development workspace</button></form><p class="auth-access-note">Local development workspace · synthetic account</p>"#,
            s.csrf
        )
    };
    Html(format!(
        r##"<!doctype html><html lang="en"><head>{favicon}<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="color-scheme" content="dark light"><link rel="manifest" href="/assets/manifest.webmanifest"><link rel="apple-touch-icon" sizes="180x180" href="/assets/apple-touch-icon-v2.png"><meta name="theme-color" content="#030712"><meta name="mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-status-bar-style" content="black-translucent"><meta name="apple-mobile-web-app-title" content="Todoer"><title>{} · Todoer</title><link rel="stylesheet" href="/assets/app.css">{capture_draft}</head><body class="auth-page"><main class="auth-shell"><section class="auth-card" aria-labelledby="auth-heading"><a class="brand auth-brand todoer-logo" href="/" aria-label="Todoer Pro"><span class="todoer-logo-word"><span class="logo-expanded">todoer</span><span class="logo-collapsed">t</span></span><span class="todoer-logo-pro">pro</span></a><h1 id="auth-heading">{title}</h1><p class="auth-intro">{intro}</p>{content}</section><p class="auth-footer">One thing at a time.</p></main></body></html>"##,
        if signup { "Create account" } else { "Sign in" },
        favicon = include_str!("../templates/favicon-head.html"),
    ))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Login {
    csrf: String,
}
async fn login(
    State(s): State<AppState>,
    h: HeaderMap,
    Query(q): Query<SigninQuery>,
    Form(f): Form<Login>,
) -> Result<Response, ApiError> {
    if s.production.is_some() {
        return Err(ApiError(
            StatusCode::NOT_FOUND,
            "not_found",
            "Development login is disabled".into(),
        ));
    }
    if f.csrf != s.csrf_for(&h) || !s.origin_ok(&h) {
        return Err(ApiError(
            StatusCode::FORBIDDEN,
            "csrf",
            "Invalid sign-in request".into(),
        ));
    }
    let session = uuid::Uuid::new_v4().to_string();
    let hash: [u8; 32] = Sha256::digest(session.as_bytes()).into();
    {
        let mut sessions = s.sessions.lock().map_err(|_| {
            ApiError(
                StatusCode::INTERNAL_SERVER_ERROR,
                "session",
                "Session unavailable".into(),
            )
        })?;
        sessions
            .retain(|_, created| created.elapsed() < std::time::Duration::from_secs(12 * 60 * 60));
        if sessions.len() >= 1000 {
            return Err(ApiError(
                StatusCode::TOO_MANY_REQUESTS,
                "session_limit",
                "Too many development sessions".into(),
            ));
        }
        sessions.insert(hash, std::time::Instant::now());
    }
    let next = browser_auth::safe_next(q.next.as_deref().or(Some("/lists/groceries")));
    let mut r = Redirect::to(&next).into_response();
    r.headers_mut().insert(
        header::SET_COOKIE,
        format!(
            "todoer_dev={}; Max-Age=43200; HttpOnly; SameSite=Lax; Path=/",
            session
        )
        .parse()
        .unwrap(),
    );
    Ok(r)
}
async fn logout(
    State(s): State<AppState>,
    mut h: HeaderMap,
    form: Result<Form<Login>, axum::extract::rejection::FormRejection>,
) -> Result<Response, ApiError> {
    if !h.contains_key("x-csrf-token")
        && let Ok(Form(input)) = form
    {
        h.insert(
            "x-csrf-token",
            input
                .csrf
                .parse()
                .map_err(|_| crate::auth::AuthError::Forbidden)?,
        );
    }
    s.auth(&h, true)?;
    if let Some(auth) = &s.production {
        let cookie = h
            .get(header::COOKIE)
            .and_then(|v| v.to_str().ok())
            .unwrap_or("");
        let token = cookie
            .split(';')
            .find_map(|v| v.trim().strip_prefix("todoer_session="))
            .ok_or(crate::auth::AuthError::Unauthorized)?;
        auth.store
            .lock()
            .map_err(|_| crate::auth::AuthError::Unauthorized)?
            .revoke_session(token)?;
        let mut response = Redirect::to("/signin").into_response();
        browser_auth::set_session_cookies(&mut response, &s.origin, "", "", 0);
        return Ok(response);
    }
    if let Some(value) = session_cookie(&h) {
        let hash: [u8; 32] = Sha256::digest(value.as_bytes()).into();
        if let Ok(mut sessions) = s.sessions.lock() {
            sessions.remove(&hash);
        }
    }
    let mut r = Redirect::to("/signin").into_response();
    r.headers_mut().insert(
        header::SET_COOKIE,
        "todoer_dev=; Max-Age=0; HttpOnly; SameSite=Lax; Path=/"
            .parse()
            .unwrap(),
    );
    Ok(r)
}
// Positions are per sibling group. A global ORDER BY position would interleave
// children with unrelated roots after reorder; preserve sibling order in preorder.
fn preorder_tasks(tasks: Vec<Task>) -> Result<Vec<Task>, Error> {
    use std::collections::{HashMap, HashSet};
    let count = tasks.len();
    let ids = tasks.iter().map(|t| t.id.clone()).collect::<HashSet<_>>();
    let mut children: HashMap<Option<String>, Vec<Task>> = HashMap::new();
    for task in tasks {
        if task.parent_id.as_ref().is_some_and(|p| !ids.contains(p)) {
            return Err(Error::Conflict(
                "Task hierarchy contains an unavailable parent".into(),
            ));
        }
        children
            .entry(task.parent_id.clone())
            .or_default()
            .push(task);
    }
    let mut stack = children.remove(&None).unwrap_or_default();
    stack.reverse();
    let mut result = Vec::with_capacity(count);
    while let Some(task) = stack.pop() {
        if let Some(mut descendants) = children.remove(&Some(task.id.clone())) {
            descendants.reverse();
            stack.extend(descendants);
        }
        result.push(task);
    }
    if result.len() != count {
        return Err(Error::Conflict("Task hierarchy contains a cycle".into()));
    }
    Ok(result)
}
#[derive(Deserialize, Default)]
struct ListQuery {
    browser: Option<String>,
}
async fn legacy_list_page(
    State(s): State<AppState>,
    h: HeaderMap,
    Path(id): Path<String>,
    Query(q): Query<ListQuery>,
    axum::extract::RawQuery(query): axum::extract::RawQuery,
) -> Result<Response, ApiError> {
    if public_http::requested(&s, &h, "list", &id).await? {
        return public_http::show(&s, "list", &id, 1).await;
    }
    let Ok(actor) = s.auth(&h, false) else {
        if q.browser.as_deref() == Some("1") {
            let next = format!("/lists/{}?browser=1", encode_query(&id));
            return Ok(
                Redirect::to(&format!("/signin?next={}", encode_query(&next))).into_response(),
            );
        }
        return Ok(Redirect::to("/signin").into_response());
    };
    let requested = id.clone();
    let target = s
        .run(move |db| {
            let resolved = crate::defaults::resolve(&db.conn, "list", &id)?;
            let id = if db.lists(&actor)?.iter().any(|l| l.id == resolved) {
                resolved
            } else {
                db.resolve_destination(&actor, Some(&id), None, false)?
                    .destination
                    .ok_or(Error::NotFound)?
                    .id
            };
            crate::core::access_rank(&db.conn, &actor, &id, 1)?;
            crate::defaults::public_id(&db.conn, "list", &id)
        })
        .await;
    let target = match target {
        Err(ApiError(StatusCode::NOT_FOUND | StatusCode::FORBIDDEN, _, _))
            if q.browser.as_deref() == Some("1") =>
        {
            return Ok(Redirect::to("/inbox").into_response());
        }
        result => result?,
    };
    if requested == target {
        return spa::shell(State(s), h).await;
    }
    Ok(resource_redirect(format!("/lists/{target}"), query))
}
fn resource_redirect(mut path: String, query: Option<String>) -> Response {
    if let Some(query) = query {
        path.push('?');
        path.push_str(&query);
    }
    Redirect::to(&path).into_response()
}
#[derive(Serialize)]
struct ListOverview {
    #[serde(flatten)]
    list: List,
    reference: String,
}

async fn lists(
    State(s): State<AppState>,
    h: HeaderMap,
) -> Result<Json<Vec<ListOverview>>, ApiError> {
    let actor = s.auth(&h, false)?;
    Ok(Json(
        s.run(move |db| {
            db.lists(&actor)?
                .into_iter()
                .map(|list| {
                    let reference = crate::defaults::public_id(&db.conn, "list", &list.id)?;
                    Ok(ListOverview { list, reference })
                })
                .collect()
        })
        .await?,
    ))
}
async fn tasks(
    State(s): State<AppState>,
    h: HeaderMap,
    Path(id): Path<String>,
) -> Result<Json<Vec<TaskOverview>>, ApiError> {
    let actor = s.auth(&h, false)?;
    Ok(Json(
        s.run(move |db| {
            let id = crate::defaults::resolve(&db.conn, "list", &id)?;
            db.tasks(&actor, &id)?
                .into_iter()
                .map(|task| {
                    let public_reference = crate::defaults::public_id(&db.conn, "task", &task.id)?;
                    Ok(TaskOverview {
                        task,
                        public_reference,
                    })
                })
                .collect()
        })
        .await?,
    ))
}
#[derive(Serialize)]
struct TaskOverview {
    #[serde(flatten)]
    task: Task,
    public_reference: String,
}
#[derive(Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct CapturePreferences {
    smart_enabled: bool,
    date_enabled: bool,
    repeat_capture: bool,
    ai_instructions: String,
}
impl Default for CapturePreferences {
    fn default() -> Self {
        Self {
            smart_enabled: true,
            date_enabled: true,
            repeat_capture: false,
            ai_instructions: String::new(),
        }
    }
}
fn read_capture_preferences(db: &Store, actor: &str) -> Result<CapturePreferences, Error> {
    let user = crate::core::actor_identity(&db.conn, actor)?.0;
    use rusqlite::OptionalExtension;
    Ok(db.conn.query_row("SELECT smart_enabled,date_enabled,repeat_capture,ai_instructions FROM capture_preferences WHERE user_id=?1", [&user], |r| Ok(CapturePreferences {smart_enabled:r.get(0)?,date_enabled:r.get(1)?,repeat_capture:r.get(2)?,ai_instructions:r.get(3)?})).optional()?.unwrap_or_default())
}
async fn capture_preferences(
    State(s): State<AppState>,
    h: HeaderMap,
) -> Result<Json<CapturePreferences>, ApiError> {
    let actor = s.auth(&h, false)?;
    Ok(Json(
        s.run(move |db| read_capture_preferences(db, &actor))
            .await?,
    ))
}
async fn save_capture_preferences(
    State(s): State<AppState>,
    h: HeaderMap,
    Input(value): Input<CapturePreferences>,
) -> Result<Json<CapturePreferences>, ApiError> {
    let actor = s.auth(&h, true)?;
    if value.ai_instructions.len() > 1000 {
        return Err(ApiError::from(Error::Invalid(
            "AI instructions are limited to 1000 bytes".into(),
        )));
    }
    let result = value.clone();
    s.run(move |db| {
        let user=crate::core::actor_identity(&db.conn,&actor)?.0;
        db.conn.execute("INSERT INTO capture_preferences(user_id,smart_enabled,date_enabled,repeat_capture,ai_instructions) VALUES(?1,?2,?3,?4,?5) ON CONFLICT(user_id) DO UPDATE SET smart_enabled=excluded.smart_enabled,date_enabled=excluded.date_enabled,repeat_capture=excluded.repeat_capture,ai_instructions=excluded.ai_instructions",rusqlite::params![user,value.smart_enabled,value.date_enabled,value.repeat_capture,value.ai_instructions])?;
        Ok(())
    }).await?;
    Ok(Json(result))
}
async fn capture_options(State(s): State<AppState>, h: HeaderMap) -> Result<Json<Value>, ApiError> {
    let actor = s.auth(&h, false)?;
    Ok(Json(s.run(move |db| {
        let prefs=read_capture_preferences(db,&actor)?;
        let mut destinations=Vec::new();
        let mut list_colors=std::collections::BTreeMap::new();
        let mut tags = std::collections::BTreeSet::new();
        for list in db.lists(&actor)? {
            if crate::core::access_rank(&db.conn,&actor,&list.id,2).is_err() {continue;}
            list_colors.insert(list.id.clone(), db.list_color(&actor, &list.id)?);
            for tag in db.list_tags(&actor, &list.id, "", 100)? { tags.insert(tag.name); }
            let workspace = db.list_info(&actor, &list.id)?;
            if workspace.archived { continue; }
            if let Some(id) = workspace.workspace_id
                && let Ok(space) = db.workspace(&actor,&id) {
                    let default_list:bool=db.conn.query_row("SELECT EXISTS(SELECT 1 FROM workspace_defaults WHERE workspace_id=?1 AND list_id=?2)",rusqlite::params![id,list.id],|r|r.get(0))?;
                    destinations.push(json!({"space":space.title,"space_id":id,"list":list.title,"list_id":list.id,"default_list":default_list}));
                }
        }
        Ok(json!({"preferences":{"smart_enabled":prefs.smart_enabled,"date_enabled":prefs.date_enabled,"repeat_capture":prefs.repeat_capture},"destinations":destinations,"list_colors":list_colors,"tags":tags,"timezone":db.notification_preferences(&actor)?.timezone}))
    }).await?))
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct CaptureAt {
    list_id: String,
    tasks: Vec<crate::core::NewTask>,
    #[serde(default)]
    section_id: Option<String>,
    #[serde(default)]
    metadata: Option<crate::capture_at::CaptureMetadata>,
}
async fn capture(
    State(s): State<AppState>,
    h: HeaderMap,
    Input(c): Input<CaptureAt>,
) -> Result<Json<Vec<Task>>, ApiError> {
    let actor = s.auth(&h, true)?;
    let key = idempotency_key(&h)?;
    Ok(Json(
        s.run(move |db| {
            let input = Capture {
                list_id: crate::defaults::resolve(&db.conn, "list", &c.list_id)?,
                tasks: c.tasks,
            };
            match c.metadata {
                Some(metadata) => {
                    db.capture_with_metadata(&actor, &key, input, c.section_id, metadata)
                }
                None => db.capture_at(&actor, &key, input, c.section_id),
            }
        })
        .await?,
    ))
}
fn idempotency_key(headers: &HeaderMap) -> Result<String, ApiError> {
    headers
        .get("idempotency-key")
        .and_then(|value| value.to_str().ok())
        .filter(|key| !key.is_empty() && key.len() <= 200)
        .map(str::to_owned)
        .ok_or_else(|| {
            ApiError(
                StatusCode::BAD_REQUEST,
                "invalid",
                "Idempotency-Key required (1–200 characters)".into(),
            )
        })
}
async fn get_task(
    State(s): State<AppState>,
    h: HeaderMap,
    Path(id): Path<String>,
) -> Result<Json<TaskOverview>, ApiError> {
    let actor = s.auth(&h, false)?;
    Ok(Json(
        s.run(move |db| {
            let task = crate::core::task(&db.conn, &id)?;
            crate::core::access_rank(&db.conn, &actor, &task.list_id, 1)?;
            let public_reference = crate::defaults::public_id(&db.conn, "task", &task.id)?;
            Ok(TaskOverview {
                task,
                public_reference,
            })
        })
        .await?,
    ))
}
async fn update(
    State(s): State<AppState>,
    h: HeaderMap,
    Path(id): Path<String>,
    Input(c): Input<Change>,
) -> Result<Json<TaskUpdate>, ApiError> {
    let actor = s.auth(&h, true)?;
    let updated = s
        .run(move |db| {
            let (task, completion_undo) = if c.complete.is_some() {
                db.update_with_completion_undo(&actor, &id, c)?
            } else {
                (db.update(&actor, &id, c)?, None)
            };
            Ok(TaskUpdate {
                task,
                completion_undo,
            })
        })
        .await?;
    Ok(Json(updated))
}
#[derive(Serialize)]
struct TaskUpdate {
    #[serde(flatten)]
    task: Task,
    #[serde(skip_serializing_if = "Option::is_none")]
    completion_undo: Option<i64>,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct StructuredEdit {
    revision: i64,
    title: String,
    description: Option<String>,
    metadata: crate::capture_at::CaptureMetadata,
}
async fn structured_edit(
    State(s): State<AppState>,
    h: HeaderMap,
    Path(id): Path<String>,
    Input(c): Input<StructuredEdit>,
) -> Result<Json<Task>, ApiError> {
    let actor = s.auth(&h, true)?;
    Ok(Json(
        s.run(move |db| {
            db.edit_with_metadata(
                &actor,
                &id,
                Change {
                    revision: c.revision,
                    title: Some(c.title),
                    description: c.description,
                    complete: None,
                    complete_subtree: false,
                },
                c.metadata,
            )
        })
        .await?,
    ))
}
async fn subtree_query(
    State(s): State<AppState>,
    h: HeaderMap,
    Path(id): Path<String>,
    Json(input): Json<crate::subtree_query::SubtreeRead>,
) -> Result<Json<crate::subtree_query::SubtreePage>, ApiError> {
    let actor = s.auth(&h, false)?;
    Ok(Json(
        s.run(move |db| {
            let id = crate::defaults::resolve(&db.conn, "task", &id)?;
            let mut page = db.read_subtree(&actor, &id, input)?;
            for item in &mut page.items {
                if item.get("public_reference").is_some() {
                    let task_id = item["id"]
                        .as_str()
                        .ok_or_else(|| Error::Invalid("subtree omitted task ID".into()))?;
                    item["public_reference"] =
                        json!(crate::defaults::public_id(&db.conn, "task", task_id)?);
                }
            }
            Ok(page)
        })
        .await?,
    ))
}
async fn subtree(
    State(s): State<AppState>,
    h: HeaderMap,
    Path(id): Path<String>,
) -> Result<Json<Vec<Task>>, ApiError> {
    let actor = s.auth(&h, false)?;
    Ok(Json(s.run(move |db| db.subtree(&actor, &id)).await?))
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Move {
    destination: String,
    revision: i64,
    #[serde(default)]
    acknowledge_access_change: bool,
}
async fn move_task(
    State(s): State<AppState>,
    h: HeaderMap,
    Path(id): Path<String>,
    Input(c): Input<Move>,
) -> Result<Json<Task>, ApiError> {
    let actor = s.auth(&h, true)?;
    Ok(Json(
        s.run(move |db| {
            db.move_subtree(
                &actor,
                &id,
                &c.destination,
                c.revision,
                c.acknowledge_access_change,
            )
        })
        .await?,
    ))
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Since {
    #[serde(default)]
    after: i64,
}
async fn changes(
    State(s): State<AppState>,
    h: HeaderMap,
    Query(q): Query<Since>,
) -> Result<Json<Vec<Value>>, ApiError> {
    let actor = s.auth(&h, false)?;
    Ok(Json(s.run(move |db| db.changes(&actor, q.after)).await?))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct SearchQuery {
    #[serde(default)]
    query: String,
    list: Option<String>,
    complete: Option<bool>,
    #[serde(default = "search_limit")]
    limit: i64,
    after: Option<String>,
}
fn search_limit() -> i64 {
    50
}
async fn search(
    State(s): State<AppState>,
    h: HeaderMap,
    Query(q): Query<SearchQuery>,
) -> Result<Json<Vec<Task>>, ApiError> {
    let actor = s.auth(&h, false)?;
    Ok(Json(
        s.run(move |db| {
            db.search(
                &actor,
                &q.query,
                q.list.as_deref(),
                q.complete,
                q.limit,
                q.after.as_deref(),
            )
        })
        .await?,
    ))
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct PreviewQuery {
    destination: String,
}
async fn move_preview(
    State(s): State<AppState>,
    h: HeaderMap,
    Path(id): Path<String>,
    Query(q): Query<PreviewQuery>,
) -> Result<Json<Value>, ApiError> {
    let actor = s.auth(&h, false)?;
    Ok(Json(
        s.run(move |db| db.move_preview(&actor, &id, &q.destination))
            .await?,
    ))
}

async fn mcp_auth(
    State(s): State<AppState>,
    req: axum::extract::Request,
    next: axum::middleware::Next,
) -> Response {
    if req
        .headers()
        .get(header::ORIGIN)
        .and_then(|v| v.to_str().ok())
        .is_some_and(|o| o != s.origin)
    {
        return ApiError(StatusCode::FORBIDDEN, "origin", "Untrusted origin".into())
            .into_response();
    }
    match s.mcp_actor(req.headers()) {
        Ok(_) => next.run(req).await,
        Err(e) => {
            let mut response = e.into_response();
            if response.status() == StatusCode::UNAUTHORIZED && s.production.is_some() {
                response.headers_mut().insert(
                    header::WWW_AUTHENTICATE,
                    format!(
                        "Bearer resource_metadata=\"{}/.well-known/oauth-protected-resource/mcp\"",
                        s.origin
                    )
                    .parse()
                    .unwrap(),
                );
            }
            response
        }
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Revision {
    revision: i64,
}
async fn trash_tasks(
    State(s): State<AppState>,
    h: HeaderMap,
) -> Result<Json<Vec<TaskOverview>>, ApiError> {
    let actor = s.auth(&h, false)?;
    Ok(Json(
        s.run(move |db| {
            db.trash_tasks(&actor)?
                .into_iter()
                .map(|task| {
                    let public_reference = crate::defaults::public_id(&db.conn, "task", &task.id)?;
                    Ok(TaskOverview {
                        task,
                        public_reference,
                    })
                })
                .collect()
        })
        .await?,
    ))
}
async fn trash_task(
    State(s): State<AppState>,
    h: HeaderMap,
    Path(id): Path<String>,
    Input(c): Input<Revision>,
) -> Result<Json<Task>, ApiError> {
    let actor = s.auth(&h, true)?;
    Ok(Json(
        s.run(move |db| db.trash(&actor, &id, c.revision)).await?,
    ))
}
async fn restore_task(
    State(s): State<AppState>,
    h: HeaderMap,
    Path(id): Path<String>,
    Input(c): Input<Revision>,
) -> Result<Json<Task>, ApiError> {
    let actor = s.auth(&h, true)?;
    Ok(Json(
        s.run(move |db| {
            let id = crate::defaults::resolve(&db.conn, "task", &id)?;
            db.restore(&actor, &id, c.revision)
        })
        .await?,
    ))
}
async fn undo(
    State(s): State<AppState>,
    h: HeaderMap,
    Path(seq): Path<i64>,
    Input(c): Input<Revision>,
) -> Result<Json<Task>, ApiError> {
    let actor = s.auth(&h, true)?;
    Ok(Json(
        s.run(move |db| db.undo_update(&actor, seq, c.revision))
            .await?,
    ))
}
async fn undo_completion(
    State(s): State<AppState>,
    h: HeaderMap,
    Path(seq): Path<i64>,
) -> Result<StatusCode, ApiError> {
    let actor = s.auth(&h, true)?;
    s.run(move |db| db.undo_completion(&actor, seq)).await?;
    Ok(StatusCode::NO_CONTENT)
}
async fn capabilities(State(s): State<AppState>, h: HeaderMap) -> Result<Json<Value>, ApiError> {
    s.auth(&h, false)?;
    Ok(Json(
        json!({"version":format!("{}{}", env!("TODOER_BUILD_VERSION"), if s.production.is_some() { "" } else { "-dev" }),"mode":if s.production.is_some(){"private-preview"}else{"development-only"},"interfaces":["rest","cli","mcp"],"operations":["lists.read","tasks.read","capture","tasks.update","subtree.read","subtree.move","move.preview","search","changes","trash","restore","undo.update","workspaces","sections","sharing","comments","attachments","schedules","recurrence","statistics","bulk.preview","bulk.apply","destinations.resolve","destinations.preferences","destinations.search","query","tags","references","favorites","exports","imports","invitations","review","lists.workspace.move","assist"],"limits":{"capture_batch":100,"bulk_operations":50,"bulk_affected_tasks":500,"bulk_preview_ttl_seconds":600,"search_limit":100,"subtree_page":100,"subtree_response_bytes":262144,"changes_page":1000,"title_characters":500,"description_bytes":100000},"search":{"matching":"unicode-token-prefix","fuzzy":false,"legacy_endpoint":"/api/v1/search","structured_endpoint":"/api/v1/query","sorts":["relevance","title","created","updated","planned","due","id"],"entities":["workspace","list","section","task","comment","tag","attachment"],"cursor_resync_status":409},"production_auth":s.production.is_some()}),
    ))
}
async fn openapi() -> impl IntoResponse {
    (
        [(header::CONTENT_TYPE, "application/json")],
        include_str!("../openapi.json"),
    )
}
fn session_cookie(h: &HeaderMap) -> Option<&str> {
    h.get(header::COOKIE)?
        .to_str()
        .ok()?
        .split(';')
        .find_map(|cookie| cookie.trim().strip_prefix("todoer_dev="))
}
async fn response_security(
    State(s): State<AppState>,
    req: axum::extract::Request,
    next: axum::middleware::Next,
) -> Response {
    let started = std::time::Instant::now();
    let request_id = uuid::Uuid::new_v4().to_string();
    let method = req.method().to_string();
    let frame_ancestor =
        browser_panel::frame_ancestor(req.uri().path(), req.headers()).map(str::to_owned);
    let destination = req
        .uri()
        .path_and_query()
        .map(|v| v.as_str().to_owned())
        .unwrap_or_else(|| "/".into());
    let versioned_asset = req.uri().path().starts_with(static_assets::BASE)
        || req.uri().path().starts_with(static_assets::PALETTE_BASE)
        || static_assets::hashed_bundle(req.uri().path())
        || req.uri().path() == env!("TODOER_ICONS_URL")
        || req.uri().path() == env!("TODOER_ICON_URL");
    let public_asset =
        req.uri().path().starts_with("/assets/") || req.uri().path() == "/favicon.ico";
    let browser_page = method == "GET"
        && req
            .headers()
            .get(header::ACCEPT)
            .and_then(|v| v.to_str().ok())
            .is_some_and(|v| v.contains("text/html"))
        && !req.uri().path().starts_with("/api/")
        && !req.uri().path().starts_with("/auth/");
    let renewal = if browser_page && s.production.is_some() && !public_asset && !versioned_asset {
        browser_auth::session_cookies_to_renew(req.headers())
    } else {
        None
    };
    let mut res = crate::audit::REQUEST_ID
        .scope(request_id.clone(), next.run(req))
        .await;
    if browser_page && res.status() == StatusCode::UNAUTHORIZED {
        res = Redirect::to(&format!(
            "/signin?next={}",
            encode_query(&browser_auth::safe_next(Some(&destination)))
        ))
        .into_response();
    }
    if let Some((token, csrf)) = renewal
        && res.status().is_success()
        && !res.headers().contains_key(header::SET_COOKIE)
        && res
            .headers()
            .get(header::CONTENT_TYPE)
            .and_then(|value| value.to_str().ok())
            .is_some_and(|value| value.starts_with("text/html"))
    {
        browser_auth::renew_session_cookies(&s, &mut res, &token, &csrf);
    }
    res.headers_mut()
        .insert("x-request-id", request_id.parse().unwrap());
    eprintln!(
        "{}",
        json!({"event":"http","request_id":request_id,"method":method,"status":res.status().as_u16(),"duration_ms":started.elapsed().as_millis()})
    );
    let cacheable = res.status().is_success() || res.status() == StatusCode::NOT_MODIFIED;
    // ServeDir negotiates precompressed files before CompressionLayer. Include
    // the identity response too so intermediaries key both variants correctly.
    if (versioned_asset || public_asset) && cacheable {
        res.headers_mut().insert(
            header::VARY,
            header::HeaderValue::from_static("accept-encoding"),
        );
    }
    let cache_policy = if versioned_asset && cacheable {
        "public, max-age=31536000, immutable"
    } else if public_asset && cacheable {
        "public, no-cache"
    } else {
        "no-store"
    };
    res.headers_mut()
        .insert(header::CACHE_CONTROL, cache_policy.parse().unwrap());
    res.headers_mut().insert(
        "x-todoer-build",
        env!("TODOER_ASSET_VERSION").parse().unwrap(),
    );
    res = static_assets::version_response(res, &destination).await;
    res.headers_mut()
        .insert("x-content-type-options", "nosniff".parse().unwrap());
    res.headers_mut()
        .entry("referrer-policy")
        .or_insert("same-origin".parse().unwrap());
    let frame_ancestor = frame_ancestor
        .as_deref()
        .filter(|_| {
            res.status().is_success()
                && res
                    .headers()
                    .get(header::CONTENT_TYPE)
                    .and_then(|value| value.to_str().ok())
                    .is_some_and(|value| value.starts_with("text/html"))
        })
        .unwrap_or("'none'");
    res.headers_mut().insert("content-security-policy",format!("default-src 'self'; script-src 'self'; style-src 'self' https://fonts.bunny.net; font-src 'self' https://fonts.bunny.net; img-src 'self' data: https://www.gravatar.com https://gravatar.com https://secure.gravatar.com https://*.googleusercontent.com; connect-src 'self'; frame-ancestors {frame_ancestor}; base-uri 'none'; form-action 'self'").parse().unwrap());
    res
}

async fn service_worker() -> impl IntoResponse {
    (
        [
            (header::CONTENT_TYPE, "text/javascript; charset=utf-8"),
            (
                header::HeaderName::from_static("service-worker-allowed"),
                "/",
            ),
        ],
        include_str!("../assets/sw.js")
            .replace("__TODOER_BUILD__", env!("TODOER_ASSET_VERSION"))
            .replace("__TODOER_STYLE__", static_assets::style_url())
            .replace("__TODOER_NUMERIC__", static_assets::numeric_url()),
    )
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Feed {
    #[serde(default)]
    after: i64,
    list_id: Option<String>,
}
async fn events(
    State(s): State<AppState>,
    h: HeaderMap,
    Query(q): Query<Feed>,
) -> Result<impl IntoResponse, ApiError> {
    let last = h
        .get("last-event-id")
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.parse::<i64>().ok())
        .unwrap_or(q.after)
        .max(0);
    let (actor, auth) = browser_auth::EventAuthentication::connect(&s, h)?;
    if let Some(list) = q.list_id.clone()
        && s.run(move |db| db.list_permission(&actor, &list)).await? < 1
    {
        return Err(Error::Forbidden.into());
    }
    let stream = futures_util::stream::unfold(
        (s, auth, last, false, q.list_id),
        |(s, auth, mut cursor, ended, list)| async move {
            if ended || s.stopping.load(std::sync::atomic::Ordering::SeqCst) {
                return None;
            }
            tokio::time::sleep(std::time::Duration::from_secs(2)).await;
            let actor = match auth.actor(&s) {
                Ok(actor) => actor,
                Err(_) => {
                    return Some((
                        Ok::<_, std::convert::Infallible>(
                            axum::response::sse::Event::default()
                                .event("session-expired")
                                .data("{}"),
                        ),
                        (s, auth, cursor, true, list),
                    ));
                }
            };
            if let Some(id) = list.clone() {
                let checked_actor = actor.clone();
                if !s
                    .run(move |db| db.list_permission(&checked_actor, &id))
                    .await
                    .is_ok_and(|rank| rank >= 1)
                {
                    return Some((
                        Ok(axum::response::sse::Event::default()
                            .event("access-revoked")
                            .data("{}")),
                        (s, auth, cursor, true, list),
                    ));
                }
            }
            let values = s.run(move |db| db.changes(&actor, cursor)).await;
            let data = match values {
                Ok(changes) => {
                    for v in &changes {
                        cursor = cursor.max(v["seq"].as_i64().unwrap_or(cursor));
                    }
                    let count = changes
                        .iter()
                        .filter(|v| {
                            list.as_ref().is_none_or(|id| {
                                v["task"]["list_id"].as_str() == Some(id.as_str())
                                    || v["source_list_id"].as_str() == Some(id.as_str())
                            })
                        })
                        .count();
                    json!({"cursor":cursor,"count":count})
                }
                Err(_) => json!({"resync":true}),
            };
            Some((
                Ok(axum::response::sse::Event::default()
                    .event("changes")
                    .id(cursor.to_string())
                    .data(data.to_string())),
                (s, auth, cursor, false, list),
            ))
        },
    );
    Ok((
        [(header::HeaderName::from_static("x-accel-buffering"), "no")],
        axum::response::Sse::new(stream).keep_alive(axum::response::sse::KeepAlive::default()),
    ))
}

async fn ready(State(s): State<AppState>) -> Result<Json<Value>, ApiError> {
    if s.stopping.load(std::sync::atomic::Ordering::SeqCst) {
        return Err(ApiError(
            StatusCode::SERVICE_UNAVAILABLE,
            "stopping",
            "Shutting down".into(),
        ));
    }
    s.run(|db| {
        db.conn.query_row("SELECT 1", [], |_| Ok(()))?;
        Ok(())
    })
    .await?;
    Ok(Json(json!({"ready":true})))
}

struct Input<T>(T);
impl<S, T> axum::extract::FromRequest<S> for Input<T>
where
    S: Send + Sync,
    T: serde::de::DeserializeOwned,
{
    type Rejection = ApiError;
    async fn from_request(req: axum::extract::Request, state: &S) -> Result<Self, Self::Rejection> {
        let Json(value) = Json::<T>::from_request(req, state)
            .await
            .map_err(|error| ApiError(error.status(), "invalid", error.body_text()))?;
        Ok(Self(value))
    }
}

#[derive(Deserialize, Default)]
struct CaptureContext {
    list: Option<String>,
}
async fn capture_page(
    State(s): State<AppState>,
    h: HeaderMap,
    Query(q): Query<CaptureContext>,
) -> Result<Response, ApiError> {
    let Ok(_) = s.auth(&h, false) else {
        let mut next = "/capture".to_owned();
        if let Some(list) = q.list {
            next.push_str(&format!("?list={}", encode_query(&list)));
        }
        return Ok(Redirect::to(&format!("/signin?next={}", encode_query(&next))).into_response());
    };
    spa::shell(State(s), h).await
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct CaptureForm {
    csrf: String,
    title: String,
    #[serde(default)]
    description: String,
    list_id: String,
    key: String,
}
async fn capture_form(
    State(s): State<AppState>,
    h: HeaderMap,
    Form(f): Form<CaptureForm>,
) -> Result<Redirect, ApiError> {
    let actor = s.auth(&h, false)?;
    if f.csrf != s.csrf_for(&h) || !s.origin_ok(&h) {
        return Err(ApiError(
            StatusCode::FORBIDDEN,
            "csrf",
            "Invalid capture request".into(),
        ));
    }
    let list = f.list_id.clone();
    s.run(move |db| {
        db.capture(
            &actor,
            &f.key,
            Capture {
                list_id: f.list_id,
                tasks: vec![crate::core::NewTask {
                    title: f.title,
                    description: f.description,
                    parent_id: None,
                }],
            },
        )
    })
    .await?;
    Ok(Redirect::to(&format!("/lists/{list}")))
}

async fn not_found(req: axum::extract::Request) -> Result<Response, ApiError> {
    if req.uri().path().starts_with("/api/") {
        return Ok((
            StatusCode::NOT_FOUND,
            Json(json!({"error":{"code":"not_found","message":"Endpoint not found"}})),
        )
            .into_response());
    }
    Ok((StatusCode::NOT_FOUND,Html(r#"<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width,initial-scale=1"><meta property="og:image" content="/og/default.png"><title>Page not found · Todoer</title><link rel="stylesheet" href="/assets/app.css"></head><body><main><h1>Page not found.</h1><a href="/">Return to Todoer</a></main></body></html>"#)).into_response())
}

#[cfg(test)]
#[path = "ai_billing_integration_tests.rs"]
mod ai_billing_integration_tests;
