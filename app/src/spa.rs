//! One authenticated document for browser history routes. All resource data
//! is requested through the same versioned, authorized API as native clients.
use super::*;

#[derive(Template)]
#[template(path = "spa.html")]
struct Shell {
    account_id: String,
    csrf: String,
}
pub(super) async fn shell(State(s): State<AppState>, h: HeaderMap) -> Result<Response, ApiError> {
    let actor = s.auth(&h, false)?;
    let id = s
        .run(move |db| crate::core::actor_user(&db.conn, &actor, 1))
        .await?;
    let page = Shell {
        account_id: id.clone(),
        csrf: s.csrf_for(&h),
    }
    .render()
    .map_err(|_| Error::Invalid("Could not load Todoer".into()))?;
    let mut response = Html(page).into_response();
    if let Ok(scope) = id.parse() {
        response.headers_mut().insert("x-todoer-account", scope);
    }
    Ok(response)
}

pub(super) fn routes() -> Router<AppState> {
    Router::new()
        .route("/api/v1/session", get(session))
        .route("/api/v1/tasks/{id}/details", get(details))
        .route("/api/v1/lists/{id}/board", get(board))
        .route("/transfer", get(shell))
        .route("/checklists", get(shell))
        .route("/api/v1/trash/groups", get(trash))
        .route("/api/v1/recurring", get(recurring))
}

// The three offline reads already have an authenticated actor. Reuse it
// instead of authenticating again in response middleware.
pub(super) fn offline_headers(request: &HeaderMap, actor: &str) -> HeaderMap {
    let mut headers = HeaderMap::new();
    if !request.contains_key(header::AUTHORIZATION)
        && let Ok(scope) = actor.parse()
    {
        headers.insert("x-todoer-account", scope);
    }
    headers
}

async fn session(
    State(s): State<AppState>,
    h: HeaderMap,
) -> Result<(HeaderMap, Json<Value>), ApiError> {
    let actor = s.auth(&h, false)?;
    let headers = offline_headers(&h, &actor);
    let data = s
        .run(move |db| super::sidebar_ui::session(db, &actor))
        .await?;
    Ok((headers, Json(data)))
}

// Read related fields under the same store lock so the editor never mixes
// a task revision with newer tags, schedule or recurrence settings.
async fn details(
    State(s): State<AppState>,
    h: HeaderMap,
    Path(id): Path<String>,
) -> Result<Json<Value>, ApiError> {
    let actor = s.auth(&h, false)?;
    let data = s
        .run(move |db| {
            let task = crate::core::task(&db.conn, &id)?;
            crate::core::access_rank(&db.conn, &actor, &task.list_id, 1)?;
            let mut schedule = json!(db.get_schedule(&actor, &task.id)?);
            schedule["duration_minutes"] = json!(db.task_duration(&actor, &task.id)?);
            let recurrence = crate::scheduling::task_recurrence(&db.conn, &task.id)?;
            let reference = crate::defaults::public_id(&db.conn, "task", &task.id)?;
            let tags = db.task_tags(&actor, &task.id)?;
            let section_id = db.task_section(&actor, &task.id)?;
            let writable = crate::core::access_rank(&db.conn, &actor, &task.list_id, 2).is_ok()
                && db.list_archive_note(&actor, &task.list_id)?.is_none();
            Ok(json!({
                "task": TaskOverview { task, public_reference: reference },
                "schedule": schedule,
                "recurrence": recurrence,
                "section_id": section_id,
                "tags": tags,
                "writable": writable,
            }))
        })
        .await?;
    Ok(Json(data))
}

pub(super) fn cursor(db: &Store, actor: &str) -> Result<i64, Error> {
    Ok(db.conn.query_row("SELECT COALESCE(MAX(h.seq),0) FROM history h JOIN actor_list_access a ON a.list_id=h.list_id WHERE a.actor_id=?1",[actor],|r|r.get(0))?)
}

async fn board(
    State(s): State<AppState>,
    h: HeaderMap,
    Path(id): Path<String>,
) -> Result<(HeaderMap, Json<Value>), ApiError> {
    let actor = s.auth(&h, false)?;
    let headers = offline_headers(&h, &actor);
    let data = s
        .run(move |db| {
            let id = crate::defaults::resolve(&db.conn, "list", &id)?;
            board_data(db, &actor, &id)
        })
        .await?;
    Ok((headers, Json(data)))
}

fn board_data(db: &Store, actor: &str, id: &str) -> Result<Value, Error> {
    let info = db.list_info(actor, id)?;
    let slugs = db.entity_slugs(actor)?;
    let sections = db
        .sections(actor, id)?
        .into_iter()
        .map(|section| {
            let mut row = json!(section);
            row["slug"] = json!(slugs.sections.get(&section.id).unwrap_or(&section.title));
            row["reference"] = json!(crate::defaults::public_id(
                &db.conn,
                "section",
                &section.id
            )?);
            row["description_html"] = json!(crate::taxonomy::render_description(
                &db.conn,
                actor,
                &section.description
            )?);
            Ok(row)
        })
        .collect::<Result<Vec<_>, Error>>()?;
    let tasks = preorder_tasks(db.tasks(actor, id)?)?;
    let counts = db.task_counts(
        actor,
        &tasks.iter().map(|t| t.id.as_str()).collect::<Vec<_>>(),
    )?;
    // Join metadata once, scoped to the previously authorized list. Never count
    // files staged in a different user's unpublished comment.
    let mut stmt=db.conn.prepare("SELECT t.id, CASE WHEN d.section_id IS NULL THEN loc.section_id END,
        s.document, p.short_id, dur.minutes, slot.local_time, slot.timezone,
        (SELECT count(*) FROM attachments f JOIN upload_intents u ON u.id=f.intent_id
          LEFT JOIN comments c ON c.id=f.comment_id WHERE f.task_id=t.id AND f.deleted_at IS NULL
          AND u.comment_draft=0 AND (f.comment_id IS NULL OR c.deleted_at IS NULL)),
        (SELECT json_group_array(g.name) FROM task_tags tt JOIN tags g ON g.id=tt.tag_id WHERE tt.task_id=t.id)
        FROM tasks t LEFT JOIN task_locations loc ON loc.task_id=t.id
        LEFT JOIN list_defaults d ON d.section_id=loc.section_id
        LEFT JOIN task_schedule s ON s.task_id=t.id LEFT JOIN task_public_ids p ON p.task_id=t.id
        LEFT JOIN task_durations dur ON dur.task_id=t.id LEFT JOIN plan_slots slot ON slot.task_id=t.id
        WHERE t.list_id=?1 AND t.deleted_at IS NULL")?;
    let mut meta = stmt
        .query_map([id], |r| {
            Ok((
                r.get::<_, String>(0)?,
                (
                    r.get::<_, Option<String>>(1)?,
                    r.get::<_, Option<String>>(2)?,
                    r.get::<_, Option<String>>(3)?,
                    r.get::<_, Option<i64>>(4)?,
                    r.get::<_, Option<String>>(5)?,
                    r.get::<_, Option<String>>(6)?,
                    r.get::<_, i64>(7)?,
                    r.get::<_, String>(8)?,
                ),
            ))
        })?
        .collect::<Result<std::collections::HashMap<_, _>, _>>()?;
    let mut rows = Vec::with_capacity(tasks.len());
    let mut locations = std::collections::HashMap::new();
    for task in tasks {
        let (section, schedule, reference, duration, time, zone, files, tags) =
            meta.remove(&task.id).ok_or(Error::NotFound)?;
        let section = section.or_else(|| {
            task.parent_id
                .as_ref()
                .and_then(|parent| locations.get(parent).cloned())
        });
        if let Some(id) = &section {
            locations.insert(task.id.clone(), id.clone());
        }
        let count = counts.get(&task.id).copied().unwrap_or_default();
        let reference = match reference {
            Some(value) => value,
            None => crate::defaults::public_id(&db.conn, "task", &task.id)?,
        };
        let mut row = json!(task);
        row["public_reference"] = json!(reference);
        row["section_id"] = json!(section);
        row["comment_count"] = json!(count.comments);
        row["subtask_count"] = json!(count.subtasks);
        row["attachment_count"] = json!(files);
        row["duration_minutes"] = json!(duration);
        row["local_time"] = json!(time);
        row["timezone"] = json!(zone);
        row["schedule"] = serde_json::from_str(schedule.as_deref().unwrap_or("{}"))
            .map_err(|_| Error::Invalid("Invalid task schedule".into()))?;
        row["priority"] = json!(row["schedule"]["priority"].as_u64().unwrap_or(3));
        row["tags"] =
            serde_json::from_str(&tags).map_err(|_| Error::Invalid("Invalid task tags".into()))?;
        if !task.description.is_empty() {
            row["description_html"] = json!(crate::taxonomy::render_indexed_description(
                &db.conn,
                actor,
                "task",
                &task.id,
                &task.description
            )?);
        }
        rows.push(row);
    }
    Ok(
        json!({"list_id":id,"list_revision":info.list.revision,"sections":sections,"tasks":rows,"cursor":cursor(db,actor)?}),
    )
}

#[derive(Deserialize)]
struct TrashFilter {
    page: Option<usize>,
    spaces: Option<String>,
}
async fn trash(
    State(s): State<AppState>,
    h: HeaderMap,
    Query(filter): Query<TrashFilter>,
) -> Result<Json<Value>, ApiError> {
    let actor = s.auth(&h, false)?;
    let page = filter.page.unwrap_or(1).max(1);
    Ok(Json(
        s.run(move |db| {
            let (roots, more) =
                db.trash_roots_in_spaces(&actor, page, filter.spaces.as_deref().unwrap_or(""))?;
            let groups = roots
                .into_iter()
                .map(|root| trash_group(db, &actor, root))
                .collect::<Result<Vec<_>, Error>>()?;
            Ok(json!({"groups":groups,"page":page,"more":more}))
        })
        .await?,
    ))
}

fn trash_group(db: &Store, actor: &str, root: Task) -> Result<Value, Error> {
    let tree = db.trash_tree(actor, &root)?;
    let mut query = db.conn.prepare_cached(
        "WITH RECURSIVE ancestors(id, parent_id, title, deleted, depth) AS (
          SELECT id,parent_id,title,deleted_at IS NOT NULL,0 FROM tasks WHERE id=?1 AND list_id=?2
          UNION ALL
          SELECT t.id,t.parent_id,t.title,t.deleted_at IS NOT NULL,a.depth+1
          FROM tasks t JOIN ancestors a ON a.parent_id=t.id WHERE t.list_id=?2
        ) SELECT title, deleted FROM ancestors ORDER BY depth DESC",
    )?;
    let mut blocked = false;
    let mut ancestors = Vec::new();
    let mut rows = query.query(rusqlite::params![root.parent_id, root.list_id])?;
    while let Some(row) = rows.next()? {
        ancestors.push(row.get::<_, String>(0)?);
        blocked |= row.get::<_, bool>(1)?;
    }
    let ids = tree.iter().map(|(task, _)| &task.id).collect::<Vec<_>>();
    let mut ranks = db.conn.prepare_cached(
        "SELECT s.task_id,json_extract(s.document,'$.priority')
         FROM json_each(?1) ids JOIN task_schedule s ON s.task_id=ids.value
         WHERE json_extract(s.document,'$.priority') IS NOT NULL",
    )?;
    let priorities = ranks
        .query_map([json!(ids).to_string()], |r| {
            Ok((r.get::<_, String>(0)?, r.get::<_, u8>(1)?))
        })?
        .collect::<Result<std::collections::HashMap<_, _>, _>>()?;
    let list = db.list_info(actor, &root.list_id)?;
    let space = list
        .workspace_id
        .map(|id| db.workspace(actor, &id).map(|w| w.title))
        .transpose()?;
    let writable = db.list_permission(actor, &root.list_id)? >= 2;
    Ok(
        json!({"root":root,"tree":tree,"writable":writable,"blocked":blocked,
        "space":space,"list":list.list.title,"ancestors":ancestors,"priorities":priorities}),
    )
}

// Planning snapshots already contain only authorized tasks. Resolve their
// browser links in one read, including subtasks, without changing mutation IDs.
pub(super) fn linked_entries(db: &Store, mut entries: Vec<Value>) -> Result<Vec<Value>, Error> {
    if entries.is_empty() {
        return Ok(entries);
    }
    let ids = entries
        .iter()
        .map(|entry| &entry["task"]["id"])
        .collect::<Vec<_>>();
    let mut query = db.conn.prepare_cached(
        "SELECT j.key,j.value,p.short_id FROM json_each(?1) j
         LEFT JOIN task_public_ids p ON p.task_id=j.value",
    )?;
    let mut rows = query.query([json!(ids).to_string()])?;
    while let Some(row) = rows.next()? {
        let index = row.get::<_, i64>(0)? as usize;
        let reference = match row.get::<_, Option<String>>(2)? {
            Some(reference) => reference,
            None => crate::defaults::public_id(&db.conn, "task", &row.get::<_, String>(1)?)?,
        };
        entries[index]["task"]["public_reference"] = json!(reference);
    }
    Ok(entries)
}

async fn recurring(State(s): State<AppState>, h: HeaderMap) -> Result<Json<Vec<Value>>, ApiError> {
    let actor = s.auth(&h, false)?;
    Ok(Json(
        s.run(move |db| {
            db.recurring_series(&actor)?
                .into_iter()
                .map(|series| {
                    let latest = crate::scheduling::series_task(&db.conn, &series.id)?;
                    crate::core::access_rank(&db.conn, &actor, &latest.list_id, 1)?;
                    let writable =
                        crate::core::access_rank(&db.conn, &actor, &latest.list_id, 2).is_ok();
                    // An occurrence can be deleted, or moved between lists. Show the
                    // latest visible task while management follows the series ACL.
                    let (id, priority): (String, u8) = db.conn.query_row(
                        "SELECT t.id,coalesce(json_extract(s.document,'$.priority'),3)
                         FROM recurrence_occurrences o JOIN tasks t ON t.id=o.task_id
                         JOIN actor_list_access a ON a.list_id=t.list_id AND a.actor_id=?2
                         LEFT JOIN task_schedule s ON s.task_id=t.id
                         WHERE o.series_id=?1 AND t.deleted_at IS NULL AND a.rank>=1
                         ORDER BY o.ordinal DESC LIMIT 1",
                        rusqlite::params![series.id, actor],
                        |row| Ok((row.get(0)?, row.get(1)?)),
                    )?;
                    let task = if id == latest.id {
                        latest
                    } else {
                        crate::core::task(&db.conn, &id)?
                    };
                    let public_reference = crate::defaults::public_id(&db.conn,"task",&task.id)?;
                    Ok(json!({"series":series,"task":TaskOverview{task,public_reference},"priority":priority,"writable":writable}))
                })
                .collect()
        })
        .await?,
    ))
}

#[cfg(test)]
mod list_rows_tests {
    use super::*;
    use crate::core::{Change, NewTask};
    use crate::workspace::SectionInput;

    fn capture(db: &mut Store, title: &str, parent_id: Option<String>) -> Task {
        db.capture(
            "dev",
            title,
            Capture {
                list_id: "inbox".into(),
                tasks: vec![NewTask {
                    title: title.into(),
                    description: String::new(),
                    parent_id,
                }],
            },
        )
        .unwrap()
        .remove(0)
    }

    #[test]
    fn deleted_children_identify_their_parent_and_restore_order() {
        let mut db = Store::memory().unwrap();
        db.seed_dev().unwrap();
        let parent = capture(&mut db, "Parent", None);
        let child = capture(&mut db, "Child", Some(parent.id.clone()));
        let deleted = db.trash("dev", &child.id, child.revision).unwrap();
        assert!(trash_group(&db, "other", deleted.clone()).is_err());
        let group = trash_group(&db, "dev", deleted.clone()).unwrap();
        assert_eq!(group["ancestors"], json!(["Parent"]));
        assert_eq!(group["writable"], true);
        assert_eq!(group["blocked"], false);
        let rev = crate::core::task(&db.conn, &parent.id).unwrap().revision;
        db.trash("dev", &parent.id, rev).unwrap();
        assert_eq!(trash_group(&db, "dev", deleted).unwrap()["blocked"], true);
    }

    #[test]
    fn board_preserves_hierarchy_and_section_metadata_for_authorized_readers() {
        let mut db = Store::memory().unwrap();
        db.seed_dev().unwrap();
        let root = capture(&mut db, "Buy milk", None);
        let child = capture(&mut db, "Two cartons", Some(root.id.clone()));
        let grandchild = capture(&mut db, "Whole milk", Some(child.id.clone()));
        let other = capture(&mut db, "Bread", None);
        let section = db
            .create_section(
                "dev",
                "inbox",
                SectionInput {
                    title: "Shopping Today".into(),
                    description: "Homegrown".into(),
                },
            )
            .unwrap();
        db.set_section("dev", &root.id, root.revision, Some(section.id.clone()))
            .unwrap();
        let grandchild_revision = crate::core::task(&db.conn, &grandchild.id)
            .unwrap()
            .revision;
        db.update(
            "dev",
            &grandchild.id,
            Change {
                revision: grandchild_revision,
                complete: Some(true),
                ..Default::default()
            },
        )
        .unwrap();
        let board = board_data(&db, "dev", "inbox").unwrap();
        assert_eq!(board["sections"][0]["slug"], "shopping-today");
        let tasks = board["tasks"].as_array().unwrap();
        assert_eq!(tasks.len(), 4);
        for id in [&root.id, &child.id, &grandchild.id] {
            let row = tasks.iter().find(|t| t["id"] == *id).unwrap();
            assert_eq!(row["section_id"], section.id);
            assert_eq!(row["complete"], *id == grandchild.id);
        }
        assert!(
            tasks
                .iter()
                .any(|t| t["id"] == other.id && t["section_id"].is_null())
        );
        assert!(board_data(&db, "other", "inbox").is_err());
    }
}
