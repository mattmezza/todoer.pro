//! A focused weekly review; all counts and observations use live authorization.
use super::*;
use crate::statistics::{ReviewRange, WeeklyReview};
use chrono::{Datelike, Duration, Utc};
const REVIEW_CSS: &str = include_str!("../assets/review.css");
#[derive(Deserialize, Default)]
#[serde(deny_unknown_fields)]
struct QueryRange {
    range: Option<String>,
    from: Option<String>,
    to: Option<String>,
    list: Option<String>,
    workspace: Option<String>,
}
pub(super) fn routes() -> Router<AppState> {
    Router::new()
        .route("/review.css", get(review_css))
        .route("/review", get(super::spa::shell))
        .route("/api/v1/review", get(review_json))
}
async fn review_css() -> impl IntoResponse {
    (
        [
            (header::CONTENT_TYPE, "text/css; charset=utf-8"),
            (header::CACHE_CONTROL, "public, max-age=60"),
        ],
        REVIEW_CSS,
    )
}
async fn review(s: &AppState, h: &HeaderMap, q: QueryRange) -> Result<WeeklyReview, ApiError> {
    let actor = s.auth(h, false)?;
    let a = actor.clone();
    let timezone = s.run(move |db| db.review_timezone(&a)).await?;
    let tz: chrono_tz::Tz = timezone
        .parse()
        .map_err(|_| Error::Invalid("Invalid review timezone".into()))?;
    let now = Utc::now();
    let today = now.with_timezone(&tz).date_naive();
    let interval = q
        .range
        .as_deref()
        .unwrap_or(if q.from.is_some() || q.to.is_some() {
            "custom"
        } else {
            "last_month"
        });
    let all_time = interval == "all";
    let actor_for_prefs = actor.clone();
    let prefs = s
        .run(move |db| {
            db.notification_preferences(&crate::core::actor_identity(&db.conn, &actor_for_prefs)?.0)
        })
        .await?;
    let week_start = today
        - Duration::days(
            ((today.weekday().number_from_monday() + 7 - prefs.week_start) % 7).into(),
        );
    let month_start = today.with_day(1).unwrap();
    let (mut from, to) = match interval {
        "all" => (today, today),
        "ytd" => (
            chrono::NaiveDate::from_ymd_opt(today.year(), 1, 1).unwrap(),
            today,
        ),
        "last_month" => {
            let last = month_start - Duration::days(1);
            (last.with_day(1).unwrap(), last)
        }
        "mtd" => (month_start, today),
        "last_week" => (
            week_start - Duration::days(7),
            week_start - Duration::days(1),
        ),
        "wtd" => (week_start, today),
        "yesterday" => (today - Duration::days(1), today - Duration::days(1)),
        "today" => (today, today),
        "custom" => {
            let from = q.from.as_deref().unwrap_or("");
            let to = q.to.as_deref().unwrap_or(from);
            (
                chrono::NaiveDate::parse_from_str(from, "%Y-%m-%d")
                    .map_err(|_| Error::Invalid("Choose a start date".into()))?,
                chrono::NaiveDate::parse_from_str(to, "%Y-%m-%d")
                    .map_err(|_| Error::Invalid("Choose an end date".into()))?,
            )
        }
        _ => return Err(Error::Invalid("Unknown review range".into()).into()),
    };
    if all_time {
        let a = actor.clone();
        let list = q.list.clone();
        let space = q.workspace.clone();
        let earliest=s.run(move|db|{let list=list.map(|id|crate::defaults::resolve(&db.conn,"list",&id)).transpose()?;let space=space.map(|id|crate::defaults::resolve(&db.conn,"workspace",&id)).transpose()?;let value:Option<i64>=db.conn.query_row("SELECT min(h.occurred_at) FROM history h JOIN actor_list_access a ON a.list_id=h.list_id AND a.actor_id=?1 JOIN tasks t ON t.id=json_extract(h.event,'$.task.id') JOIN actor_list_access live ON live.list_id=t.list_id AND live.actor_id=?1 JOIN lists l ON l.id=h.list_id WHERE (?2 IS NULL OR h.list_id=?2) AND (?3 IS NULL OR l.workspace_id=?3)",rusqlite::params![a,list,space],|r|r.get(0))?;Ok(value)}).await?;
        if let Some(first) = earliest.and_then(|value| chrono::DateTime::from_timestamp(value, 0)) {
            from = first.with_timezone(&tz).date_naive().min(today);
        }
    }
    let from = from.to_string();
    let to = to.to_string();
    s.run(move |db| {
        let range = ReviewRange {
            from,
            to,
            list_id: q
                .list
                .map(|id| crate::defaults::resolve(&db.conn, "list", &id))
                .transpose()?,
            workspace_id: q
                .workspace
                .map(|id| crate::defaults::resolve(&db.conn, "workspace", &id))
                .transpose()?,
        };
        if all_time {
            db.all_time_review(&actor, range, now.timestamp())
        } else {
            db.weekly_review(&actor, range, now.timestamp())
        }
    })
    .await
}
async fn review_json(
    State(s): State<AppState>,
    h: HeaderMap,
    Query(q): Query<QueryRange>,
) -> Result<Response, ApiError> {
    Ok((
        [(header::CACHE_CONTROL, "no-store, private")],
        Json(review(&s, &h, q).await?),
    )
        .into_response())
}
/// Always enabled independently of SMTP; no network transport or credentials.
pub(super) fn start_statistics_worker(state: AppState) -> tokio::task::JoinHandle<()> {
    tokio::spawn(async move {
        while !state.stopping.load(std::sync::atomic::Ordering::Acquire) {
            let result = state
                .run(|db| db.record_stats_observations(Utc::now().timestamp()))
                .await;
            if result.is_err() {
                eprintln!("Daily statistics observation failed; no historical point fabricated");
            }
            for _ in 0..60 {
                if state.stopping.load(std::sync::atomic::Ordering::Acquire) {
                    return;
                }
                tokio::time::sleep(std::time::Duration::from_secs(1)).await;
            }
        }
    })
}
#[cfg(test)]
mod tests {
    use super::*;
    use axum::{
        body::{Body, to_bytes},
        http::Request,
    };
    use tower::ServiceExt;
    fn state() -> AppState {
        let mut db = Store::memory().unwrap();
        db.seed_dev().unwrap();
        let today = Utc::now().date_naive().to_string();
        for (actor, list, title) in [
            ("dev", "inbox", "<script>synthetic()</script>"),
            ("other", "private", "Private commitment"),
        ] {
            let task = db
                .capture(
                    actor,
                    &uuid::Uuid::new_v4().to_string(),
                    crate::core::Capture {
                        list_id: list.into(),
                        tasks: vec![crate::core::NewTask {
                            title: title.into(),
                            description: String::new(),
                            parent_id: None,
                        }],
                    },
                )
                .unwrap()
                .remove(0);
            db.set_schedule(
                actor,
                &task.id,
                task.revision,
                crate::scheduling::Schedule {
                    planned: Some(crate::scheduling::Moment::Date {
                        date: today.clone(),
                    }),
                    priority: Some(1),
                    ..Default::default()
                },
            )
            .unwrap();
        }
        AppState::new(
            Arc::new(Mutex::new(db)),
            "synthetic-review-token".into(),
            "http://localhost".into(),
        )
    }
    #[tokio::test]
    async fn review_http_is_private_bounded_and_csp_compatible() {
        let app = routes().with_state(state());
        let no_auth = app
            .clone()
            .oneshot(
                Request::builder()
                    .uri("/api/v1/review")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(no_auth.status(), StatusCode::UNAUTHORIZED);
        let bad = app
            .clone()
            .oneshot(
                Request::builder()
                    .uri("/api/v1/review?from=2024-01-01&to=2025-01-01")
                    .header("authorization", "Bearer synthetic-review-token")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(bad.status(), StatusCode::BAD_REQUEST);
        let private = app
            .clone()
            .oneshot(
                Request::builder()
                    .uri("/api/v1/review?list=private")
                    .header("authorization", "Bearer synthetic-review-token")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(private.status(), StatusCode::FORBIDDEN);
        let report = app
            .clone()
            .oneshot(
                Request::builder()
                    .uri("/api/v1/review")
                    .header("authorization", "Bearer synthetic-review-token")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(report.status(), StatusCode::OK);
        assert_eq!(report.headers()[header::CACHE_CONTROL], "no-store, private");
        let bytes = to_bytes(report.into_body(), 100000).await.unwrap();
        let data: Value = serde_json::from_slice(&bytes).unwrap();
        let upcoming = data["upcoming"].as_array().unwrap();
        assert!(
            upcoming
                .iter()
                .any(|item| item["task"]["title"] == "<script>synthetic()</script>")
        );
        assert!(
            !upcoming
                .iter()
                .any(|item| item["task"]["title"] == "Private commitment")
        );
        let css = app
            .oneshot(
                Request::builder()
                    .uri("/review.css")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(css.status(), StatusCode::OK);
        assert_eq!(
            css.headers()[header::CONTENT_TYPE],
            "text/css; charset=utf-8"
        );
    }
}
