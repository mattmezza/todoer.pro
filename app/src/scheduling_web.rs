use super::*;
use crate::notifications::Preferences;
use crate::scheduling::{RecurrenceSchedule, RecurrenceSpec, Schedule, SeriesState};
use chrono::{Datelike, Duration, Utc};
pub(super) fn esc(value: &str) -> String {
    value
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}
pub(super) fn routes() -> Router<AppState> {
    Router::new()
        .route(
            "/api/v1/tasks/{id}/schedule",
            get(schedule).put(set_schedule),
        )
        .route("/api/v1/tasks/{id}/series", post(start_series))
        .route("/api/v1/tasks/{id}/skip", post(skip))
        .route("/api/v1/series", get(series_all))
        .route(
            "/api/v1/series/{id}",
            get(series).patch(set_series_schedule),
        )
        .route("/api/v1/series/{id}/state", post(series_state))
        .route("/api/v1/series/{id}/occurrences", get(occurrences))
        .route(
            "/api/v1/notification-preferences",
            get(preferences).put(set_preferences),
        )
        .route(
            "/api/v1/section-preferences/{id}",
            axum::routing::put(set_section_preference),
        )
        .route("/api/v1/planning", get(planning))
        .route("/api/v1/statistics", get(statistics))
        .route(
            "/settings/notifications",
            get(super::settings_api::shell).post(notification_form),
        )
        .route("/notifications", post(notification_form))
        .route("/recurring/{id}/state", post(series_state_form))
        .route("/settings", get(super::settings_api::shell))
        .route("/settings/account", get(super::settings_api::shell))
        .route(
            "/settings/appearance",
            get(super::settings_api::shell).post(save_appearance),
        )
        .route("/settings/general", get(super::settings_api::shell))
        .route("/api/v1/timeline", get(timeline))
        .route("/today", get(spa::shell))
        .route("/upcoming", get(spa::shell))
        .route("/recurring", get(spa::shell))
        .route("/statistics", get(|| async { Redirect::to("/review") }))
}
async fn schedule(
    State(s): State<AppState>,
    h: HeaderMap,
    Path(id): Path<String>,
) -> Result<Response, ApiError> {
    let a = s.auth(&h, false)?;
    let value = s
        .run(move |db| {
            let mut value = serde_json::to_value(db.get_schedule(&a, &id)?)
                .map_err(|_| Error::Invalid("Could not render schedule".into()))?;
            value["duration_minutes"] = serde_json::json!(db.task_duration(&a, &id)?);
            Ok(value)
        })
        .await?;
    Ok(Json(value).into_response())
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct ScheduleInput {
    revision: i64,
    schedule: Schedule,
    #[serde(default, deserialize_with = "crate::planning::present_duration")]
    duration_minutes: Option<Option<u32>>,
}
async fn set_schedule(
    State(s): State<AppState>,
    h: HeaderMap,
    Path(id): Path<String>,
    Input(input): Input<ScheduleInput>,
) -> Result<Response, ApiError> {
    let a = s.auth(&h, true)?;
    Ok(Json(
        s.run(move |db| {
            let state = db.set_schedule_with_duration(
                &a,
                &id,
                input.revision,
                input.schedule,
                input.duration_minutes,
            )?;
            let mut value = serde_json::to_value(state)
                .map_err(|_| Error::Invalid("Could not render schedule".into()))?;
            value["duration_minutes"] = serde_json::json!(db.task_duration(&a, &id)?);
            Ok(value)
        })
        .await?,
    )
    .into_response())
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct SeriesInput {
    revision: i64,
    spec: RecurrenceSpec,
}
async fn start_series(
    State(s): State<AppState>,
    h: HeaderMap,
    Path(id): Path<String>,
    Input(input): Input<SeriesInput>,
) -> Result<Response, ApiError> {
    let a = s.auth(&h, true)?;
    Ok((
        StatusCode::CREATED,
        Json(
            s.run(move |db| db.start_series(&a, &id, input.revision, input.spec))
                .await?,
        ),
    )
        .into_response())
}
async fn series_all(State(s): State<AppState>, h: HeaderMap) -> Result<Response, ApiError> {
    let a = s.auth(&h, false)?;
    Ok(Json(s.run(move |db| db.recurring_series(&a)).await?).into_response())
}
async fn series(
    State(s): State<AppState>,
    h: HeaderMap,
    Path(id): Path<String>,
) -> Result<Response, ApiError> {
    let a = s.auth(&h, false)?;
    Ok(Json(s.run(move |db| db.series(&a, &id)).await?).into_response())
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct SeriesScheduleInput {
    revision: i64,
    schedule_on: RecurrenceSchedule,
}
async fn set_series_schedule(
    State(s): State<AppState>,
    h: HeaderMap,
    Path(id): Path<String>,
    Input(input): Input<SeriesScheduleInput>,
) -> Result<Response, ApiError> {
    let a = s.auth(&h, true)?;
    Ok(Json(
        s.run(move |db| db.set_series_schedule(&a, &id, input.revision, input.schedule_on))
            .await?,
    )
    .into_response())
}
async fn occurrences(
    State(s): State<AppState>,
    h: HeaderMap,
    Path(id): Path<String>,
) -> Result<Response, ApiError> {
    let a = s.auth(&h, false)?;
    Ok(Json(s.run(move |db| db.occurrences(&a, &id)).await?).into_response())
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct StateInput {
    revision: i64,
    state: SeriesState,
}
async fn series_state(
    State(s): State<AppState>,
    h: HeaderMap,
    Path(id): Path<String>,
    Input(input): Input<StateInput>,
) -> Result<Response, ApiError> {
    let a = s.auth(&h, true)?;
    Ok(Json(
        s.run(move |db| {
            db.set_series_state(&a, &id, input.revision, input.state, Utc::now().timestamp())
        })
        .await?,
    )
    .into_response())
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Revision {
    revision: i64,
}
async fn skip(
    State(s): State<AppState>,
    h: HeaderMap,
    Path(id): Path<String>,
    Input(input): Input<Revision>,
) -> Result<Response, ApiError> {
    let a = s.auth(&h, true)?;
    Ok(Json(
        s.run(move |db| db.skip_occurrence(&a, &id, input.revision, Utc::now().timestamp()))
            .await?,
    )
    .into_response())
}
async fn preferences(State(s): State<AppState>, h: HeaderMap) -> Result<Response, ApiError> {
    if h.contains_key(header::AUTHORIZATION) {
        return Err(Error::Forbidden.into());
    }

    let a = s.auth(&h, false)?;
    Ok(Json(s.run(move |db| db.notification_preferences(&a)).await?).into_response())
}
async fn set_preferences(
    State(s): State<AppState>,
    h: HeaderMap,
    Input(input): Input<Preferences>,
) -> Result<Response, ApiError> {
    if h.contains_key(header::AUTHORIZATION) {
        return Err(Error::Forbidden.into());
    }

    if !s.origin_ok(&h) {
        return Err(Error::Forbidden.into());
    }
    let a = s.auth(&h, true)?;
    Ok(Json(
        s.run(move |db| db.set_notification_preferences(&a, input))
            .await?,
    )
    .into_response())
}
#[derive(Deserialize)]
struct SectionPreference {
    collapsed: bool,
}
async fn set_section_preference(
    State(s): State<AppState>,
    h: HeaderMap,
    Path(id): Path<String>,
    Input(input): Input<SectionPreference>,
) -> Result<Response, ApiError> {
    if h.contains_key(header::AUTHORIZATION) || !s.origin_ok(&h) {
        return Err(Error::Forbidden.into());
    }
    let actor = s.auth(&h, true)?;
    s.run(move |db| {
        let mut preferences = db.notification_preferences(&actor)?;
        preferences
            .collapsed_sections
            .retain(|section| section != &id);
        if input.collapsed {
            preferences.collapsed_sections.push(id);
        }
        db.set_notification_preferences(&actor, preferences)
    })
    .await?;
    Ok(StatusCode::NO_CONTENT.into_response())
}
#[derive(Deserialize)]
struct Range {
    from: Option<String>,
    to: Option<String>,
}
async fn planning(
    State(s): State<AppState>,
    h: HeaderMap,
    Query(q): Query<Range>,
) -> Result<Response, ApiError> {
    let a = s.auth(&h, false)?;
    let actor = a.clone();
    let prefs = s.run(move |db| db.notification_preferences(&actor)).await?;
    let tz: chrono_tz::Tz = prefs
        .timezone
        .parse()
        .map_err(|_| Error::Invalid("Invalid timezone".into()))?;
    let today = Utc::now().with_timezone(&tz).date_naive();
    let from = q.from.unwrap_or_else(|| today.to_string());
    let to =
        q.to.unwrap_or_else(|| (today + Duration::days(14)).to_string());
    Ok(Json(s.run(move |db| db.planning_tasks(&a, &from, &to)).await?).into_response())
}
async fn statistics(
    State(s): State<AppState>,
    h: HeaderMap,
    Query(q): Query<Range>,
) -> Result<Response, ApiError> {
    let a = s.auth(&h, false)?;
    let actor = a.clone();
    let prefs = s.run(move |db| db.notification_preferences(&actor)).await?;
    let tz: chrono_tz::Tz = prefs
        .timezone
        .parse()
        .map_err(|_| Error::Invalid("Invalid timezone".into()))?;
    let today = Utc::now().with_timezone(&tz).date_naive();
    let from = q.from.unwrap_or_else(|| {
        (today - Duration::days(today.weekday().num_days_from_monday().into())).to_string()
    });
    Ok(Json(s.run(move |db| db.weekly_statistics(&a, &from)).await?).into_response())
}
#[derive(Deserialize, Default)]
struct CalendarQuery {
    range: Option<String>,
    tz: Option<String>,
    spaces: Option<String>,
}
fn calendar_range(
    today: chrono::NaiveDate,
    key: &str,
    week_start: u32,
) -> Result<(chrono::NaiveDate, chrono::NaiveDate, &'static str), Error> {
    let monday = today
        - Duration::days(((today.weekday().number_from_monday() + 7 - week_start) % 7).into());
    Ok(match key {
        "past" => (
            chrono::NaiveDate::from_ymd_opt(1, 1, 1).unwrap(),
            monday - Duration::days(8),
            "Past",
        ),
        "previous" => (
            monday - Duration::days(7),
            monday - Duration::days(1),
            "Prev week",
        ),
        "week" => (monday, monday + Duration::days(6), "This week"),
        "wtn" => (monday, today, "Week so far"),
        "yesterday" => (
            today - Duration::days(1),
            today - Duration::days(1),
            "Yesterday",
        ),
        "today" => (today, today, "Today"),
        "tomorrow" => (
            today + Duration::days(1),
            today + Duration::days(1),
            "Tomorrow",
        ),
        "wte" => (today, monday + Duration::days(6), "Rest of week"),
        "next" => (
            monday + Duration::days(7),
            monday + Duration::days(13),
            "Next week",
        ),
        "upcoming" => (
            monday + Duration::days(14),
            chrono::NaiveDate::from_ymd_opt(9999, 12, 31).unwrap(),
            "Upcoming",
        ),
        _ => return Err(Error::Invalid("Unknown planning range".into())),
    })
}
async fn timeline(
    State(s): State<AppState>,
    h: HeaderMap,
    Query(q): Query<CalendarQuery>,
) -> Result<Json<Value>, ApiError> {
    let key = q.range.unwrap_or_else(|| "today".into());
    let timezone = q.tz;
    let selected_spaces = q.spaces;
    let a = s.auth(&h, false)?;
    let actor = a.clone();
    let prefs = s.run(move |db| db.notification_preferences(&actor)).await?;
    let timezone = timezone.unwrap_or_else(|| prefs.timezone.clone());
    let tz: chrono_tz::Tz = timezone
        .parse()
        .map_err(|_| Error::Invalid("Invalid timezone".into()))?;
    let today = Utc::now().with_timezone(&tz).date_naive();
    let (from, to, label) = calendar_range(today, &key, prefs.week_start)?;

    let requested = selected_spaces.unwrap_or_default();
    if requested.len() > 4096 {
        return Err(Error::Invalid("Too many space filters".into()).into());
    }
    let (rows, spaces, selected, task_counts, descriptions, writable_lists) = s
        .run(move |db| {
            let mut available = db.workspaces(&a)?;
            let inactive = db.conn.prepare("SELECT workspace_id FROM workspace_lifecycle WHERE archived=1 OR deleted_at IS NOT NULL")?.query_map([], |r| r.get::<_,String>(0))?.collect::<Result<std::collections::HashSet<_>,_>>()?;
            available.retain(|space| !inactive.contains(&space.id));
            let mut selected = std::collections::BTreeSet::new();
            for value in requested.split(',').filter(|v| !v.is_empty()) {
                let id = crate::defaults::resolve(&db.conn, "workspace", value)?;
                if !available.iter().any(|w| w.id == id) {
                    return Err(Error::Invalid("Space filter is unavailable".into()));
                }
                selected.insert(id);
            }
            let mut rows = db.planning_timeline(&a, &from.to_string(), &to.to_string())?;
            if !selected.is_empty() {
                let mut stmt = db
                    .conn
                    .prepare("SELECT id,workspace_id FROM lists WHERE workspace_id IS NOT NULL")?;
                let lists = stmt
                    .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))?
                    .collect::<Result<std::collections::HashMap<_, _>, _>>()?;
                rows.retain(|row| {
                    lists
                        .get(&row.task.list_id)
                        .is_some_and(|id| selected.contains(id))
                });
            }
            let spaces = available
                .into_iter()
                .map(|w| {
                    let alias = crate::defaults::public_id(&db.conn, "workspace", &w.id)?;
                    Ok((alias, w.title, selected.contains(&w.id)))
                })
                .collect::<Result<Vec<_>, Error>>()?;
            let selected = spaces
                .iter()
                .filter(|v| v.2)
                .map(|v| v.0.clone())
                .collect::<Vec<_>>()
                .join(",");
            let task_counts = db.task_counts(
                &a,
                &rows.iter().map(|row| row.task.id.as_str()).collect::<Vec<_>>(),
            )?;
            let descriptions = rows.iter().filter(|row| !row.task.description.trim().is_empty())
                .map(|row| Ok((row.task.id.clone(), crate::taxonomy::render_indexed_description(
                    &db.conn, &a, "task", &row.task.id, &row.task.description,
                )?)))
                .collect::<Result<std::collections::HashMap<_, _>, Error>>()?;
            let mut writable_lists = rows.iter().map(|row| row.task.list_id.clone())
                .collect::<std::collections::HashSet<_>>();
            writable_lists.retain(|id| crate::core::access_rank(&db.conn, &a, id, 2).is_ok());
            Ok((rows, spaces, selected, task_counts, descriptions, writable_lists))
        })
        .await?;
    let entries=rows.into_iter().map(|row|{
        let counts=task_counts.get(&row.task.id).copied().unwrap_or_default();
        json!({"task":row.task,"schedule":row.schedule.schedule,"description_html":descriptions.get(&row.task.id),
            "comment_count":counts.comments,"subtask_count":counts.subtasks,"writable":writable_lists.contains(&row.task.list_id)})
    }).collect::<Vec<_>>();
    Ok(Json(
        json!({"entries":entries,"range":key,"label":label,"from":from.to_string(),"to":to.to_string(),"today":today.to_string(),"timezone":timezone,
    "spaces":spaces.into_iter().map(|(id,title,selected)|json!({"id":id,"title":title,"selected":selected})).collect::<Vec<_>>(),"selected":selected}),
    ))
}
#[derive(Deserialize)]
struct SeriesForm {
    csrf: String,
    revision: i64,
    state: SeriesState,
}
async fn series_state_form(
    State(s): State<AppState>,
    mut h: HeaderMap,
    Path(id): Path<String>,
    Form(input): Form<SeriesForm>,
) -> Result<Response, ApiError> {
    if !s.origin_ok(&h) || h.contains_key(header::AUTHORIZATION) {
        return Err(Error::Forbidden.into());
    }
    h.insert(
        "x-csrf-token",
        input.csrf.parse().map_err(|_| Error::Forbidden)?,
    );
    let a = s.auth(&h, true)?;
    s.run(move |db| {
        db.set_series_state(&a, &id, input.revision, input.state, Utc::now().timestamp())
    })
    .await?;
    Ok(Redirect::to("/recurring").into_response())
}
async fn notification_form(
    State(s): State<AppState>,
    mut h: HeaderMap,
    Form(form): Form<std::collections::HashMap<String, String>>,
) -> Result<Response, ApiError> {
    if !s.origin_ok(&h) || h.contains_key(header::AUTHORIZATION) {
        return Err(Error::Forbidden.into());
    }
    h.insert(
        "x-csrf-token",
        form.get("csrf")
            .ok_or(Error::Forbidden)?
            .parse()
            .map_err(|_| Error::Forbidden)?,
    );
    let a = s.auth(&h, true)?;
    let field = |key: &str| form.get(key).cloned().unwrap_or_default();
    let nonempty = |key: &str| {
        let v = field(key);
        (!v.is_empty()).then_some(v)
    };
    let current_actor = a.clone();
    let current = s
        .run(move |db| db.notification_preferences(&current_actor))
        .await?;
    let prefs = Preferences {
        inbox_due: form.contains_key("inbox_due"),
        inbox_reminders: form.contains_key("inbox_reminders"),
        inbox_updates: form.contains_key("inbox_updates"),
        timezone: current.timezone,
        week_start: current.week_start,
        fun_animations: current.fun_animations,
        fun_animation: current.fun_animation,
        font: current.font,
        theme: current.theme,
        show_favorites: current.show_favorites,
        swipe_left: current.swipe_left,
        swipe_right: current.swipe_right,
        collapsed_sections: current.collapsed_sections,
        email_opt_in: form.contains_key("email_opt_in"),
        quiet_start: nonempty("quiet_start"),
        quiet_end: nonempty("quiet_end"),
        daily_opt_in: form.contains_key("daily_opt_in"),
        push_daily_opt_in: form.contains_key("push_daily_opt_in"),
        push_weekly_opt_in: form.contains_key("push_weekly_opt_in"),
        daily_time: field("daily_time"),
        weekly_opt_in: form.contains_key("weekly_opt_in"),
        weekly_day: field("weekly_day")
            .parse()
            .map_err(|_| Error::Invalid("Invalid weekday".into()))?,
        weekly_time: field("weekly_time"),
        list_opt_out: form
            .iter()
            .filter_map(|(key, value)| {
                key.strip_prefix("mute_")
                    .filter(|_| value.as_str() == "yes")
                    .map(str::to_owned)
            })
            .collect(),
    };
    s.run(move |db| db.set_notification_preferences(&a, prefs))
        .await?;
    Ok(Redirect::to("/settings/notifications").into_response())
}

/// Startup owns the returned task and awaits it during graceful shutdown.
pub(super) fn spawn_worker(
    state: AppState,
    config: crate::notifications::Notifications,
) -> tokio::task::JoinHandle<()> {
    tokio::spawn(async move {
        let mut interval = tokio::time::interval(std::time::Duration::from_secs(15));
        while !state.stopping.load(std::sync::atomic::Ordering::SeqCst) {
            interval.tick().await;
            if state.stopping.load(std::sync::atomic::Ordering::SeqCst) {
                break;
            }
            if let Some(signer) = &state.invitations
                && crate::invitations::deliver_invitation_mail(
                    &state.store,
                    &config,
                    signer,
                    &state.stopping,
                )
                .await
                .is_err()
            {
                eprintln!("invitation delivery state unavailable; durable jobs retained");
            }
            if crate::notifications::worker_tick_until(
                &state.store,
                &config,
                Some(state.stopping.as_ref()),
            )
            .await
            .is_err()
            {
                eprintln!(
                    "notification worker iteration failed; durable jobs remain available for retry"
                );
            }
        }
    })
}
impl AppState {
    pub fn start_notification_worker(
        &self,
        config: crate::notifications::Notifications,
    ) -> tokio::task::JoinHandle<()> {
        spawn_worker(self.clone(), config)
    }
}
async fn save_appearance(
    State(s): State<AppState>,
    mut h: HeaderMap,
    Form(form): Form<std::collections::HashMap<String, String>>,
) -> Result<Response, ApiError> {
    if !s.origin_ok(&h) || h.contains_key(header::AUTHORIZATION) {
        return Err(Error::Forbidden.into());
    }
    h.insert(
        "x-csrf-token",
        form.get("csrf")
            .ok_or(Error::Forbidden)?
            .parse()
            .map_err(|_| Error::Forbidden)?,
    );
    let actor = s.auth(&h, true)?;
    let font = form.get("font").cloned().unwrap_or_default();
    s.run(move |db| {
        let mut preferences = db.notification_preferences(&actor)?;
        preferences.font = font;
        if let Some(theme) = form.get("theme") {
            preferences.theme.clone_from(theme);
        }
        preferences.show_favorites = form.contains_key("show_favorites");
        preferences.swipe_left = form
            .get("swipe_left")
            .cloned()
            .unwrap_or_else(|| "archive".into());
        preferences.swipe_right = form
            .get("swipe_right")
            .cloned()
            .unwrap_or_else(|| "complete".into());
        db.set_notification_preferences(&actor, preferences)
    })
    .await?;
    Ok(Redirect::to("/settings/appearance").into_response())
}

#[cfg(test)]
mod tests {
    use super::*;
    use http_body_util::BodyExt;
    use tower::ServiceExt;
    #[test]
    fn planning_windows_respect_week_start_and_cross_year_boundaries() {
        let day = chrono::NaiveDate::from_ymd_opt(2027, 1, 3).unwrap();
        let (from, to, _) = calendar_range(day, "previous", 1).unwrap();
        assert_eq!(
            (from.to_string(), to.to_string()),
            ("2026-12-21".into(), "2026-12-27".into())
        );
        let (from, to, _) = calendar_range(day, "next", 7).unwrap();
        assert_eq!(
            (from.to_string(), to.to_string()),
            ("2027-01-10".into(), "2027-01-16".into())
        );
        let (_, past, _) = calendar_range(day, "past", 7).unwrap();
        let (previous, _, _) = calendar_range(day, "previous", 7).unwrap();
        assert_eq!(past + Duration::days(1), previous);
        assert!(calendar_range(day, "invalid", 1).is_err());
    }
    #[tokio::test]
    async fn schedule_http_conflicts_and_browser_preferences_are_protected() {
        let mut db = Store::memory().unwrap();
        db.seed_dev().unwrap();
        let task = db
            .capture(
                "dev",
                "http",
                Capture {
                    list_id: "inbox".into(),
                    tasks: vec![crate::core::NewTask {
                        title: "Planning <task>".into(),
                        description: String::new(),
                        parent_id: None,
                    }],
                },
            )
            .unwrap()
            .remove(0);
        let state = AppState::new(
            Arc::new(Mutex::new(db)),
            "agent".into(),
            "http://127.0.0.1:8000".into(),
        );
        state
            .sessions
            .lock()
            .unwrap()
            .insert(Sha256::digest(b"browser").into(), std::time::Instant::now());
        let app = routes().with_state(state.clone());
        let today = Utc::now().date_naive().to_string();
        let body=serde_json::json!({"revision":1,"schedule":{"planned":{"kind":"date","date":today},"reminders":[]}}).to_string();
        let request = || {
            axum::http::Request::builder()
                .uri(format!("/api/v1/tasks/{}/schedule", task.id))
                .method("PUT")
                .header("authorization", "Bearer agent")
                .header("content-type", "application/json")
                .body(axum::body::Body::from(body.clone()))
                .unwrap()
        };
        assert_eq!(
            app.clone().oneshot(request()).await.unwrap().status(),
            StatusCode::OK
        );
        assert_eq!(
            app.clone().oneshot(request()).await.unwrap().status(),
            StatusCode::CONFLICT
        );
        let response = app
            .clone()
            .oneshot(
                axum::http::Request::builder()
                    .uri("/api/v1/timeline")
                    .header("authorization", "Bearer agent")
                    .body(axum::body::Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        let text = String::from_utf8(
            response
                .into_body()
                .collect()
                .await
                .unwrap()
                .to_bytes()
                .to_vec(),
        )
        .unwrap();
        assert!(text.contains("Planning <task>"));
        for path in ["/settings", "/settings/general", "/settings/notifications"] {
            let response = app
                .clone()
                .oneshot(
                    axum::http::Request::builder()
                        .uri(path)
                        .header("cookie", "todoer_dev=browser")
                        .body(axum::body::Body::empty())
                        .unwrap(),
                )
                .await
                .unwrap();
            assert_eq!(response.status(), StatusCode::OK);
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
            assert!(!html.contains("OAuth is not configured"));
        }
        let request = |csrf: &str| {
            axum::http::Request::builder()
                .uri("/api/v1/notification-preferences")
                .method("PUT")
                .header("cookie", "todoer_dev=browser")
                .header("content-type", "application/json")
                .header("x-csrf-token", csrf)
                .body(axum::body::Body::from("{\"timezone\":\"Europe/Zurich\"}"))
                .unwrap()
        };
        assert!(
            app.clone()
                .oneshot(request("wrong"))
                .await
                .unwrap()
                .status()
                .is_client_error()
        );
        assert_eq!(
            app.clone()
                .oneshot(request(&state.csrf))
                .await
                .unwrap()
                .status(),
            StatusCode::OK
        );
        let mut bearer = request(&state.csrf);
        bearer
            .headers_mut()
            .insert("authorization", "Bearer agent".parse().unwrap());
        assert_eq!(
            app.oneshot(bearer).await.unwrap().status(),
            StatusCode::FORBIDDEN
        );
    }
}
