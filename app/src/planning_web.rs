use super::*;
use crate::planning::Placement;
use chrono::NaiveDate;
use rusqlite::params;
pub(super) fn routes() -> Router<AppState> {
    Router::new()
        .route("/inbox", get(spa::shell))
        .route("/plan", get(spa::shell))
        .route("/api/v1/inbox", get(intake))
        .route("/api/v1/tasks/{id}/inbox", axum::routing::put(settle_inbox))
        .route("/api/v1/plan", get(plan))
        .route("/api/v1/tasks/{id}/placement", axum::routing::put(place))
        .route("/api/v1/triage/destinations", get(destinations))
}
#[derive(Deserialize, Default)]
struct InboxPageQuery {
    limit: Option<usize>,
    before: Option<String>,
}
async fn intake(
    State(s): State<AppState>,
    h: HeaderMap,
    Query(q): Query<InboxPageQuery>,
) -> Result<Json<Value>, ApiError> {
    let a = s.auth(&h, false)?;
    let before = q
        .before
        .as_deref()
        .map(|value| {
            let (created, row) = value
                .split_once(':')
                .ok_or_else(|| Error::Invalid("Invalid inbox cursor".into()))?;
            let created = created
                .parse::<i64>()
                .map_err(|_| Error::Invalid("Invalid inbox cursor".into()))?;
            let row = row
                .parse::<i64>()
                .map_err(|_| Error::Invalid("Invalid inbox cursor".into()))?;
            if row <= 0 {
                return Err(Error::Invalid("Invalid inbox cursor".into()));
            }
            Ok((created, row))
        })
        .transpose()?;
    if before.is_some() && q.limit.is_none() {
        return Err(Error::Invalid("Inbox cursor requires a page size".into()).into());
    }
    Ok(Json(
        s.run(move |db| {
            let list_id = db.personal_inbox(&a)?;
            let (entries, next) = if let Some(limit) = q.limit {
                db.inbox_page(&a, before, limit)?
            } else {
                (db.intake_tasks(&a)?, None)
            };
            let entries =
                spa::linked_entries(db, entries.into_iter().map(|entry| json!(entry)).collect())?;
            let mut data = json!({"list_id":list_id});
            data["entries"] = Value::Array(entries);
            if q.limit.is_some() {
                data["next"] = json!(next);
            }
            Ok(data)
        })
        .await?,
    ))
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct InboxSettlement {
    settled: bool,
}
async fn settle_inbox(
    State(s): State<AppState>,
    h: HeaderMap,
    Path(id): Path<String>,
    Input(input): Input<InboxSettlement>,
) -> Result<Json<Value>, ApiError> {
    let actor = s.auth(&h, true)?;
    s.run(move |db| db.set_inbox_settled(&actor, &id, input.settled))
        .await?;
    Ok(Json(json!({"settled": input.settled})))
}
#[derive(Deserialize)]
struct Range {
    from: String,
    to: String,
}
async fn plan(
    State(s): State<AppState>,
    h: HeaderMap,
    Query(q): Query<Range>,
) -> Result<Json<Value>, ApiError> {
    let a = s.auth(&h, false)?;
    validate_range(&q.from, &q.to)?;
    Ok(Json(
        s.run(move |db| {
            let rows = db.plan_entries(&a, Some(&q.from), Some(&q.to), None)?;
            let entries =
                spa::linked_entries(db, rows.into_iter().map(|entry| json!(entry)).collect())?;
            let mut data = json!({});
            data["entries"] = Value::Array(entries);
            Ok(data)
        })
        .await?,
    ))
}
pub(super) fn validate_range(from: &str, to: &str) -> Result<(), ApiError> {
    let f = NaiveDate::parse_from_str(from, "%Y-%m-%d")
        .map_err(|_| Error::Invalid("Invalid start date".into()))?;
    let t = NaiveDate::parse_from_str(to, "%Y-%m-%d")
        .map_err(|_| Error::Invalid("Invalid end date".into()))?;
    if t < f || (t - f).num_days() > 366 {
        return Err(Error::Invalid("Choose a range of up to one year".into()).into());
    }
    Ok(())
}
async fn place(
    State(s): State<AppState>,
    h: HeaderMap,
    Path(id): Path<String>,
    Input(input): Input<Placement>,
) -> Result<Json<crate::scheduling::ScheduleState>, ApiError> {
    let a = s.auth(&h, true)?;
    Ok(Json(s.run(move |db| db.place_task(&a, &id, input)).await?))
}
#[derive(Deserialize, Default)]
#[serde(default)]
struct DestinationQuery {
    q: String,
    space: Option<String>,
}
async fn destinations(
    State(s): State<AppState>,
    h: HeaderMap,
    Query(q): Query<DestinationQuery>,
) -> Result<Json<Value>, ApiError> {
    let a = s.auth(&h, false)?;
    if q.q.len() > 500 {
        return Err(Error::Invalid("Search is too long".into()).into());
    }
    Ok(Json(s.run(move|db|{
 let mut stmt=db.conn.prepare("SELECT l.id,l.title,CASE WHEN wa.rank>=1 THEN w.title ELSE 'Shared with you' END,CASE WHEN wa.rank>=1 THEN l.workspace_id ELSE NULL END FROM lists l JOIN actor_list_access a ON a.list_id=l.id AND a.actor_id=?1 AND a.rank>=2 LEFT JOIN workspaces w ON w.id=l.workspace_id LEFT JOIN actor_workspace_access wa ON wa.workspace_id=w.id AND wa.actor_id=?1 WHERE l.archived=0 AND NOT EXISTS(SELECT 1 FROM workspace_lifecycle x WHERE x.workspace_id=l.workspace_id AND (x.archived=1 OR x.deleted_at IS NOT NULL)) AND NOT EXISTS(SELECT 1 FROM user_inboxes i WHERE i.list_id=l.id) AND (?3 IS NULL OR l.workspace_id=?3) AND (instr(lower(l.title),lower(?2))>0 OR (wa.rank>=1 AND instr(lower(w.title),lower(?2))>0)) ORDER BY lower(l.title),l.id LIMIT 20")?;
 let rows=stmt.query_map(params![a,q.q,q.space],|r|Ok(json!({"id":r.get::<_,String>(0)?,"title":r.get::<_,String>(1)?,"space":r.get::<_,Option<String>>(2)?,"workspace_id":r.get::<_,Option<String>>(3)?})))?.collect::<Result<Vec<_>,_>>()?;
 Ok(json!({"choices":rows,"limit":20}))
 }).await?))
}
