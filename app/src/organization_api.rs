//! Authorized JSON projections for the spaces overview and list headings.
use super::*;
use crate::workspace::{Workspace, WorkspaceInput, WorkspaceList};
use chrono::Datelike;
use rusqlite::params;

pub(super) fn routes() -> Router<AppState> {
    Router::new()
        .route(
            "/api/v1/organization/spaces",
            get(spaces).post(create_space),
        )
        .route("/api/v1/organization/spaces/{id}", get(space))
        .route("/api/v1/organization/lists/{id}", get(list))
}

#[derive(Deserialize)]
struct SpaceQuery {
    #[serde(default)]
    archived: bool,
    page: Option<usize>,
}

#[derive(Serialize)]
struct SpaceHeading {
    #[serde(flatten)]
    workspace: Workspace,
    reference: String,
    slug: String,
    description_html: String,
    archived: bool,
    owner: bool,
    writable: bool,
}

fn space_heading(
    db: &Store,
    actor: &str,
    workspace: Workspace,
    archived: bool,
) -> Result<SpaceHeading, Error> {
    let rank = db.workspace_permission(actor, &workspace.id)?;
    let slug = entity_slug(db, "workspace", &workspace.id, &workspace.title)?;
    let reference = crate::defaults::public_id(&db.conn, "workspace", &workspace.id)?;
    let description_html =
        crate::taxonomy::render_description(&db.conn, actor, &workspace.description)?;
    Ok(SpaceHeading {
        workspace,
        reference,
        slug,
        description_html,
        archived,
        owner: rank >= 3,
        writable: rank >= 2 && !archived,
    })
}

fn entity_slug(db: &Store, kind: &str, id: &str, title: &str) -> Result<String, Error> {
    Ok(db
        .conn
        .query_row(
            "SELECT slug FROM entity_slugs WHERE kind=?1 AND entity_id=?2",
            params![kind, id],
            |row| row.get(0),
        )
        .optional()?
        .unwrap_or_else(|| title.to_owned()))
}

fn space_archived(db: &Store, id: &str) -> Result<bool, Error> {
    Ok(db.conn.query_row(
        "SELECT EXISTS(SELECT 1 FROM workspace_lifecycle WHERE workspace_id=?1 AND archived=1)",
        [id],
        |row| row.get(0),
    )?)
}

async fn spaces(
    State(s): State<AppState>,
    h: HeaderMap,
    Query(query): Query<SpaceQuery>,
) -> Result<Json<Value>, ApiError> {
    let actor = s.auth(&h, false)?;
    Ok(Json(
        s.run(move |db| {
            let can_create = crate::core::actor_user(&db.conn, &actor, 3).is_ok();
            let page = query.page.unwrap_or(1).clamp(1, 10000);
            let mut visible = Vec::new();
            for workspace in db.workspaces(&actor)? {
                let archived = space_archived(db, &workspace.id)?;
                if query.archived || !archived {
                    visible.push((workspace, archived));
                }
            }
            let has_next = visible.len() > page * 20;
            let spaces = visible
                .into_iter()
                .skip((page - 1) * 20)
                .take(20)
                .map(|(workspace, archived)| space_heading(db, &actor, workspace, archived))
                .collect::<Result<Vec<_>, _>>()?;
            Ok(json!({ "spaces": spaces, "can_create": can_create, "page": page, "has_next": has_next }))
        })
        .await?,
    ))
}

async fn create_space(
    State(s): State<AppState>,
    h: HeaderMap,
    Input(input): Input<WorkspaceInput>,
) -> Result<Json<Value>, ApiError> {
    let actor = s.auth(&h, true)?;
    Ok(Json(
        s.run(move |db| {
            let mut write = crate::agent_ops::StoreWrite::new(db)?;
            let workspace = write.create_workspace(&actor, input)?;
            let inbox_id = crate::defaults::workspace(&write.conn, &workspace.id)?;
            let space = space_heading(&write, &actor, workspace, false)?;
            write.commit()?;
            Ok(json!({ "space": space, "inbox_id": inbox_id }))
        })
        .await?,
    ))
}

#[derive(Serialize)]
struct ListCard {
    id: String,
    title: String,
    reference: String,
    description_html: String,
    color: String,
    emoji: String,
    archived: bool,
    archive_note: Option<String>,
    restricted: bool,
    open: i64,
    completed: i64,
    p0: i64,
    p1: i64,
}

fn space_lists(db: &Store, actor: &str, id: &str) -> Result<Vec<ListCard>, Error> {
    let mut statement = db.conn.prepare(
        "SELECT l.id,l.title,l.description,coalesce(l.color_hex,l.color,'blue'),l.emoji,l.archived,l.restricted,
                coalesce(sum(t.complete=0),0),coalesce(sum(t.complete=1),0),
                coalesce(sum(t.complete=0 AND json_extract(s.document,'$.priority')=0),0),
                coalesce(sum(t.complete=0 AND json_extract(s.document,'$.priority')=1),0)
         FROM lists l JOIN actor_list_access a ON a.list_id=l.id AND a.actor_id=?1 AND a.rank>=1
         LEFT JOIN tasks t ON t.list_id=l.id AND t.deleted_at IS NULL
         LEFT JOIN task_schedule s ON s.task_id=t.id WHERE l.workspace_id=?2
         GROUP BY l.id ORDER BY l.archived,l.position,l.id",
    )?;
    let rows = statement.query_map(params![actor, id], |r| {
        Ok((
            ListCard {
                id: r.get(0)?,
                title: r.get(1)?,
                reference: String::new(),
                description_html: String::new(),
                color: r.get(3)?,
                emoji: r.get(4)?,
                archived: r.get(5)?,
                archive_note: None,
                restricted: r.get(6)?,
                open: r.get(7)?,
                completed: r.get(8)?,
                p0: r.get(9)?,
                p1: r.get(10)?,
            },
            r.get::<_, String>(2)?,
        ))
    })?;
    rows.map(|row| {
        let (mut card, description) = row?;
        card.reference = crate::defaults::public_id(&db.conn, "list", &card.id)?;
        let mut chars = description.chars();
        let mut preview = chars.by_ref().take(160).collect::<String>();
        if chars.next().is_some() {
            preview.push('…');
        }
        card.description_html = crate::taxonomy::render_description(&db.conn, actor, &preview)?;
        if card.archived {
            card.archive_note = db.list_archive_note(actor, &card.id)?;
        }
        Ok(card)
    })
    .collect()
}

async fn space(
    State(s): State<AppState>,
    h: HeaderMap,
    Path(id): Path<String>,
) -> Result<Json<Value>, ApiError> {
    let actor = s.auth(&h, false)?;
    Ok(Json(
        s.run(move |db| {
            let id = crate::defaults::resolve(&db.conn, "workspace", &id)?;
            let workspace = db.workspace(&actor, &id)?;
            let archived = space_archived(db, &id)?;
            let space = space_heading(db, &actor, workspace, archived)?;
            let lists = space_lists(db, &actor, &id)?;
            let active = lists
                .iter()
                .filter(|list| !list.archived)
                .map(|list| list.id.as_str())
                .collect::<std::collections::HashSet<_>>();
            let (mut planned_today, mut planned_week) = (0, 0);
            if !archived && !active.is_empty() {
                let prefs = db.notification_preferences(&actor)?;
                let timezone: chrono_tz::Tz = prefs.timezone.parse().map_err(|_| Error::Invalid("Invalid timezone".into()))?;
                let today = chrono::Utc::now().with_timezone(&timezone).date_naive();
                let week = today - chrono::Duration::days(((today.weekday().number_from_monday() + 7 - prefs.week_start) % 7).into());
                let tasks = db.planning_timeline(&actor, &week.to_string(), &(week + chrono::Duration::days(6)).to_string(), timezone)?;
                let today = today.to_string();
                for task in tasks.iter().filter(|row| active.contains(row.task.list_id.as_str())) {
                    planned_week += 1;
                    if task.dates.contains(&today) {
                        planned_today += 1;
                    }
                }
            }
            Ok(json!({ "space": space, "lists": lists, "planned_today": planned_today, "planned_week": planned_week }))
        })
        .await?,
    ))
}

#[derive(Deserialize)]
struct ListQuery {
    #[serde(default, rename = "move")]
    move_options: bool,
}

#[derive(Serialize)]
struct ListHeading {
    #[serde(flatten)]
    info: WorkspaceList,
    reference: String,
    slug: String,
    description_html: String,
    workspace_title: Option<String>,
    workspace_reference: Option<String>,
    color: String,
    emoji: String,
    archive_note: Option<String>,
    owner: bool,
    can_write: bool,
    can_archive: bool,
    can_restore: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    move_destinations: Option<Vec<Workspace>>,
}

async fn list(
    State(s): State<AppState>,
    h: HeaderMap,
    Path(id): Path<String>,
    Query(query): Query<ListQuery>,
) -> Result<(HeaderMap, Json<ListHeading>), ApiError> {
    let actor = s.auth(&h, false)?;
    let headers = super::spa::offline_headers(&h, &actor);
    let data = s
        .run(move |db| {
            let id = crate::defaults::resolve(&db.conn, "list", &id)?;
            let info = db.list_info(&actor, &id)?;
            let rank = db.list_permission(&actor, &id)?;
            let mut owner = false;
            let (workspace_title, workspace_reference) =
                if let Some(workspace_id) = &info.workspace_id {
                    let workspace = db.workspace(&actor, workspace_id)?;
                    owner = db.workspace_permission(&actor, workspace_id)? >= 3;
                    (
                        Some(entity_slug(
                            db,
                            "workspace",
                            workspace_id,
                            &workspace.title,
                        )?),
                        Some(crate::defaults::public_id(
                            &db.conn,
                            "workspace",
                            workspace_id,
                        )?),
                    )
                } else {
                    (None, None)
                };
            let archive_note = db.list_archive_note(&actor, &id)?;
            let can_write = rank >= 2 && archive_note.is_none();
            let is_inbox = db.conn.query_row(
                "SELECT EXISTS(SELECT 1 FROM user_inboxes WHERE list_id=?1)",
                [&id],
                |row| row.get::<_, bool>(0),
            )?;
            let can_restore = rank >= 2
                && info.archived
                && archive_note
                    .as_ref()
                    .is_some_and(|note| !note.starts_with("Archived space"));
            let move_destinations = if query.move_options && owner && can_write {
                let mut destinations = Vec::new();
                for workspace in db.workspaces(&actor)? {
                    if info.workspace_id.as_ref() != Some(&workspace.id)
                        && db.workspace_permission(&actor, &workspace.id)? >= 3
                        && !space_archived(db, &workspace.id)?
                    {
                        destinations.push(workspace);
                    }
                }
                Some(destinations)
            } else {
                None
            };
            Ok(ListHeading {
                reference: crate::defaults::public_id(&db.conn, "list", &id)?,
                slug: entity_slug(db, "list", &id, &info.list.title)?,
                description_html: crate::taxonomy::render_description(
                    &db.conn,
                    &actor,
                    &info.list.description,
                )?,
                color: db.list_color(&actor, &id)?.unwrap_or_else(|| "blue".into()),
                emoji: db.list_emoji(&actor, &id)?,
                info,
                workspace_title,
                workspace_reference,
                archive_note,
                owner,
                can_write,
                can_archive: can_write && !is_inbox,
                can_restore,
                move_destinations,
            })
        })
        .await?;
    Ok((headers, Json(data)))
}
