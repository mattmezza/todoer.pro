use crate::agent_ops::{StoreWrite, begin_atomic};
use crate::core::{
    Error, NewTask, Store, Task, access_rank, actor_user, capture_task, idempotent_response,
    last_task_position, task, title, validate_task_description,
};
use crate::taxonomy::{TagSelector, normalize_tag_name};
use crate::workspace::SectionInput;
use rusqlite::{Connection, OptionalExtension, Row, params, types::Type};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::HashSet;
use uuid::Uuid;

const MAX_ITEMS: usize = 100;
const MAX_DEPTH: usize = 20;

#[derive(Debug, Deserialize, Serialize)]
#[serde(untagged)]
enum ChecklistItem {
    Title(String),
    Detailed(ChecklistItemDetails),
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct ChecklistItemDetails {
    title: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    description: String,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    tags: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    subtasks: Vec<ChecklistItem>,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct ChecklistFields {
    pub(crate) name: String,
    items: Vec<ChecklistItem>,
}

impl ChecklistFields {
    fn normalize(mut self) -> Result<Self, Error> {
        title(&self.name).map_err(|_| {
            Error::Invalid("Checklist name must be a single line of 1–500 characters".into())
        })?;
        self.name = self.name.trim().to_owned();
        if self.items.is_empty() {
            return Err(Error::Invalid("Enter 1–100 checklist items".into()));
        }
        let mut remaining = MAX_ITEMS;
        normalize_items(&mut self.items, 1, &mut remaining)?;
        Ok(self)
    }
}

fn normalize_items(
    items: &mut [ChecklistItem],
    depth: usize,
    remaining: &mut usize,
) -> Result<(), Error> {
    for item in items {
        if *remaining == 0 {
            return Err(Error::Invalid(
                "A checklist can contain at most 100 items including subtasks".into(),
            ));
        }
        if depth > MAX_DEPTH {
            return Err(Error::Invalid(
                "Checklist items can be nested up to 20 levels".into(),
            ));
        }
        *remaining -= 1;
        let item_title = match item {
            ChecklistItem::Title(title) => title,
            ChecklistItem::Detailed(details) => &mut details.title,
        };
        title(item_title).map_err(|_| {
            Error::Invalid("Each checklist item must be a single line of 1–500 characters".into())
        })?;
        *item_title = item_title.trim().to_owned();
        if let ChecklistItem::Detailed(details) = item {
            validate_task_description(&details.description)?;
            if details.tags.len() > 50 {
                return Err(Error::Invalid("at most 50 tags per task".into()));
            }
            let mut seen = HashSet::new();
            let mut tags = Vec::new();
            for tag in &details.tags {
                let (name, normalized) = normalize_tag_name(tag)?;
                if seen.insert(normalized) {
                    tags.push(name);
                }
            }
            details.tags = tags;
            normalize_items(&mut details.subtasks, depth + 1, remaining)?;
        }
    }
    Ok(())
}

#[derive(Debug, Serialize)]
pub(crate) struct Checklist {
    pub(crate) id: String,
    pub(crate) revision: i64,
    #[serde(flatten)]
    pub(crate) fields: ChecklistFields,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct ChecklistApplication {
    revision: i64,
    list_id: String,
    section_id: Option<String>,
    new_section: Option<String>,
}

#[derive(Debug, Deserialize, Serialize)]
pub(crate) struct ChecklistTask {
    #[serde(flatten)]
    task: Task,
    #[serde(skip_serializing_if = "Option::is_none")]
    section_id: Option<String>,
}

fn checklist_row(row: &Row<'_>) -> rusqlite::Result<Checklist> {
    let items = serde_json::from_str(&row.get::<_, String>(3)?).map_err(|error| {
        rusqlite::Error::FromSqlConversionFailure(3, Type::Text, Box::new(error))
    })?;
    Ok(Checklist {
        id: row.get(0)?,
        revision: row.get(1)?,
        fields: ChecklistFields {
            name: row.get(2)?,
            items,
        },
    })
}

fn find_checklist(conn: &Connection, user: &str, id: &str) -> Result<Checklist, Error> {
    conn.query_row(
        "SELECT id, revision, name, items FROM checklists WHERE user_id=?1 AND id=?2",
        params![user, id],
        checklist_row,
    )
    .optional()?
    .ok_or(Error::NotFound)
}

fn current_checklist(
    conn: &Connection,
    user: &str,
    id: &str,
    revision: i64,
) -> Result<Checklist, Error> {
    let checklist = find_checklist(conn, user, id)?;
    if checklist.revision != revision {
        return Err(Error::Conflict(
            "This checklist changed. Reopen Checklists to load the latest version.".into(),
        ));
    }
    Ok(checklist)
}

impl Store {
    pub(crate) fn checklists(&self, actor: &str) -> Result<Vec<Checklist>, Error> {
        let user = actor_user(&self.conn, actor, 1)?;
        let mut query = self.conn.prepare(
            "SELECT id, revision, name, items FROM checklists WHERE user_id=?1 ORDER BY name COLLATE NOCASE, id",
        )?;
        Ok(query
            .query_map([user], checklist_row)?
            .collect::<Result<_, _>>()?)
    }

    pub(crate) fn create_checklist(
        &mut self,
        actor: &str,
        key: &str,
        fields: ChecklistFields,
    ) -> Result<Checklist, Error> {
        let fields = fields.normalize()?;
        let tx = begin_atomic(&mut self.conn)?;
        let user = actor_user(&tx, actor, 2)?;
        let payload = format!(
            "checklist-create:{:x}",
            Sha256::digest(serde_json::to_vec(&fields).expect("serialize checklist fields")),
        );
        if let Some(id) = idempotent_response::<String>(&tx, actor, key, &payload)? {
            return find_checklist(&tx, &user, &id);
        }
        let id = Uuid::new_v4().simple().to_string();
        tx.execute(
            "INSERT INTO checklists(id, user_id, name, items) VALUES(?1, ?2, ?3, ?4)",
            params![
                id,
                user,
                fields.name,
                serde_json::to_string(&fields.items).unwrap()
            ],
        )?;
        tx.execute(
            "INSERT INTO idempotency(actor,key,payload,response) VALUES(?1,?2,?3,?4)",
            params![actor, key, payload, serde_json::to_string(&id).unwrap()],
        )?;
        tx.commit()?;
        Ok(Checklist {
            id,
            revision: 1,
            fields,
        })
    }

    pub(crate) fn update_checklist(
        &mut self,
        actor: &str,
        id: &str,
        revision: i64,
        fields: ChecklistFields,
    ) -> Result<Checklist, Error> {
        let fields = fields.normalize()?;
        let tx = begin_atomic(&mut self.conn)?;
        let user = actor_user(&tx, actor, 2)?;
        let mut checklist = current_checklist(&tx, &user, id, revision)?;
        tx.execute(
            "UPDATE checklists SET name=?1, items=?2, revision=revision+1 WHERE id=?3",
            params![
                fields.name,
                serde_json::to_string(&fields.items).unwrap(),
                id
            ],
        )?;
        tx.commit()?;
        checklist.revision += 1;
        checklist.fields = fields;
        Ok(checklist)
    }

    pub(crate) fn delete_checklist(
        &mut self,
        actor: &str,
        id: &str,
        revision: i64,
    ) -> Result<(), Error> {
        let tx = begin_atomic(&mut self.conn)?;
        let user = actor_user(&tx, actor, 2)?;
        current_checklist(&tx, &user, id, revision)?;
        tx.execute("DELETE FROM checklists WHERE id=?1", [id])?;
        tx.commit()?;
        Ok(())
    }

    pub(crate) fn apply_checklist(
        &mut self,
        actor: &str,
        id: &str,
        key: &str,
        input: ChecklistApplication,
    ) -> Result<Vec<ChecklistTask>, Error> {
        let ChecklistApplication {
            revision,
            list_id,
            section_id,
            new_section,
        } = input;
        if section_id.is_some() && new_section.is_some() {
            return Err(Error::Invalid(
                "Choose an existing section or name a new section".into(),
            ));
        }
        let new_section = new_section
            .map(|name| -> Result<_, Error> {
                title(&name)?;
                Ok(name.trim().to_owned())
            })
            .transpose()?;
        let mut tx = StoreWrite::new(self)?;
        let user = actor_user(&tx.conn, actor, 2)?;
        let list_id = crate::defaults::resolve(&tx.conn, "list", &list_id)?;
        access_rank(&tx.conn, actor, &list_id, 2)?;
        let section_id = section_id
            .map(|reference| crate::defaults::resolve(&tx.conn, "section", &reference))
            .transpose()?;
        let mut payload =
            serde_json::json!({"checklist_id": id, "revision": revision, "list_id": list_id});
        if let Some(section_id) = &section_id {
            payload["section_id"] = serde_json::json!(section_id);
        }
        if let Some(name) = &new_section {
            payload["new_section"] = serde_json::json!(name);
        }
        let payload = payload.to_string();
        if let Some(result) =
            idempotent_response::<Vec<ChecklistTask>>(&tx.conn, actor, key, &payload)?
        {
            for original in &result {
                let current = task(&tx.conn, &original.task.id)?;
                access_rank(&tx.conn, actor, &current.list_id, 2)?;
            }
            return Ok(result);
        }
        let checklist = current_checklist(&tx.conn, &user, id, revision)?;
        if tx.conn.query_row(
            "SELECT archived FROM lists WHERE id=?1",
            [&list_id],
            |row| row.get::<_, bool>(0),
        )? {
            return Err(Error::Conflict(
                "Restore this list before adding a checklist.".into(),
            ));
        }
        let section_id = if let Some(section_id) = section_id {
            let valid = tx.conn.query_row(
                "SELECT EXISTS(SELECT 1 FROM sections WHERE id=?1 AND list_id=?2 AND archived=0)",
                params![section_id, list_id],
                |row| row.get::<_, bool>(0),
            )?;
            if !valid {
                return Err(Error::Invalid(
                    "section is not in the destination list".into(),
                ));
            }
            Some(section_id)
        } else if let Some(title) = new_section {
            Some(
                tx.create_section(
                    actor,
                    &list_id,
                    SectionInput {
                        title,
                        description: String::new(),
                    },
                )?
                .id,
            )
        } else {
            None
        };
        let mut position = last_task_position(&tx.conn, &list_id)?;
        let mut pending: Vec<_> = checklist
            .fields
            .items
            .into_iter()
            .rev()
            .map(|item| (item, None))
            .collect();
        let mut created = Vec::<ChecklistTask>::new();
        while let Some((item, parent_index)) = pending.pop() {
            let (title, description, tags, subtasks) = match item {
                ChecklistItem::Title(title) => (title, String::new(), Vec::new(), Vec::new()),
                ChecklistItem::Detailed(ChecklistItemDetails {
                    title,
                    description,
                    tags,
                    subtasks,
                }) => (title, description, tags, subtasks),
            };
            position += 1;
            let parent_id = parent_index.map(|index: usize| created[index].task.id.clone());
            let mut task = capture_task(
                &tx.conn,
                actor,
                &list_id,
                NewTask {
                    title,
                    parent_id,
                    description,
                },
                position,
                section_id.as_deref(),
            )?;
            if !tags.is_empty() {
                task = tx.set_task_tags(
                    actor,
                    &task.id,
                    task.revision,
                    tags.into_iter().map(TagSelector::Name).collect(),
                )?;
            }
            let index = created.len();
            created.push(ChecklistTask {
                task,
                section_id: if parent_index.is_none() {
                    section_id.clone()
                } else {
                    None
                },
            });
            pending.extend(subtasks.into_iter().rev().map(|item| (item, Some(index))));
        }
        tx.conn.execute(
            "INSERT INTO idempotency(actor,key,payload,response) VALUES(?1,?2,?3,?4)",
            params![
                actor,
                key,
                payload,
                serde_json::to_string(&created).unwrap()
            ],
        )?;
        tx.commit()?;
        Ok(created)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn fields() -> ChecklistFields {
        serde_json::from_value(json!({
            "name": " Before leaving ",
            "items": ["Turn off lights ", "Lock the door"],
        }))
        .unwrap()
    }

    fn rich_fields() -> ChecklistFields {
        serde_json::from_value(json!({
            "name": "Before leaving",
            "items": [
                {
                    "title": "Turn off lights ",
                    "description": "Review each room.\nKeep the alley light on.",
                    "tags": [" Evening ", "evening", "Priority, medium"],
                    "subtasks": [
                        {
                            "title": "Check the kitchen",
                            "description": "Turn off the oven too.",
                            "tags": ["Appliances"],
                            "subtasks": ["Check the display"],
                        },
                        "Check the hallway",
                    ],
                },
                "Lock the door",
            ],
        }))
        .unwrap()
    }

    fn destination(list_id: &str, revision: i64) -> ChecklistApplication {
        ChecklistApplication {
            revision,
            list_id: list_id.into(),
            section_id: None,
            new_section: None,
        }
    }

    #[test]
    fn checklist_is_private_and_checks_template_and_destination_permissions() {
        let mut db = Store::memory().unwrap();
        db.seed_dev().unwrap();
        let saved = db.create_checklist("dev", "create", fields()).unwrap();
        let id = &saved.id;
        let retry = db.create_checklist("dev", "create", fields()).unwrap();
        assert_eq!(retry.id, *id);
        assert_eq!(db.checklists("dev").unwrap().len(), 1);
        assert!(matches!(
            db.create_checklist(
                "dev",
                "create",
                ChecklistFields {
                    name: "Another checklist".into(),
                    ..fields()
                }
            ),
            Err(Error::Conflict(_))
        ));
        assert_eq!(saved.fields.name, "Before leaving");
        assert_eq!(db.checklists("dev").unwrap()[0].id, *id);
        assert!(db.checklists("other").unwrap().is_empty());
        assert!(matches!(
            db.update_checklist("other", id, 1, fields()),
            Err(Error::NotFound)
        ));
        assert!(matches!(
            db.delete_checklist("other", id, 1),
            Err(Error::NotFound)
        ));
        assert!(matches!(
            db.apply_checklist("other", id, "not-owner", destination("private", 1)),
            Err(Error::NotFound)
        ));

        db.conn.execute_batch("INSERT INTO memberships VALUES('private','dev'); INSERT INTO membership_roles VALUES('private','dev','viewer'); UPDATE lists SET archived=1 WHERE id='groceries';").unwrap();
        assert!(matches!(
            db.apply_checklist("dev", id, "viewer", destination("private", 1)),
            Err(Error::Forbidden)
        ));
        assert!(matches!(
            db.apply_checklist("dev", id, "archived", destination("groceries", 1)),
            Err(Error::Conflict(_))
        ));

        let updated = db.update_checklist("dev", id, 1, fields()).unwrap();
        assert_eq!(updated.revision, 2);
        assert!(matches!(
            db.delete_checklist("dev", id, 1),
            Err(Error::Conflict(_))
        ));
        assert!(matches!(
            db.apply_checklist("dev", id, "stale", destination("inbox", 1)),
            Err(Error::Conflict(_))
        ));
        assert!(db.tasks("dev", "inbox").unwrap().is_empty());
        assert!(matches!(
            db.create_checklist(
                "dev",
                "invalid",
                ChecklistFields {
                    items: vec![],
                    ..fields()
                }
            ),
            Err(Error::Invalid(_))
        ));
    }

    #[test]
    fn legacy_checklist_applications_still_create_fresh_tasks_and_replay_old_payloads() {
        let mut db = Store::memory().unwrap();
        db.seed_dev().unwrap();
        let saved = db.create_checklist("dev", "create", fields()).unwrap();
        let id = &saved.id;
        assert_eq!(
            serde_json::to_value(&db.checklists("dev").unwrap()[0]).unwrap()["items"],
            json!(["Turn off lights", "Lock the door"])
        );
        let legacy_tasks = db
            .capture_with_payload(
                "dev",
                "first",
                crate::core::Capture {
                    list_id: "inbox".into(),
                    tasks: ["Turn off lights", "Lock the door"]
                        .into_iter()
                        .map(|title| NewTask {
                            title: title.into(),
                            parent_id: None,
                            description: String::new(),
                        })
                        .collect(),
                },
                &json!({"checklist_id":id,"revision":1,"list_id":"inbox"}).to_string(),
            )
            .unwrap();

        let updated = db.update_checklist("dev", id, 1, fields()).unwrap();
        assert!(matches!(
            db.apply_checklist("dev", id, "first", destination("inbox", updated.revision)),
            Err(Error::Conflict(_))
        ));
        let retry = db
            .apply_checklist("dev", id, "first", destination("inbox", 1))
            .unwrap();
        assert_eq!(
            serde_json::to_value(&legacy_tasks).unwrap(),
            serde_json::to_value(&retry).unwrap(),
        );
        assert_eq!(db.tasks("dev", "inbox").unwrap().len(), 2);

        let second = db
            .apply_checklist(
                "dev",
                id,
                "second",
                destination("groceries", updated.revision),
            )
            .unwrap();
        assert_ne!(legacy_tasks[0].id, second[0].task.id);
        assert!(second.iter().all(|item| !item.task.complete
            && item.task.parent_id.is_none()
            && item.section_id.is_none()));
        assert_eq!(second[0].task.title, "Turn off lights");
        assert_eq!(second[1].task.title, "Lock the door");
        assert!(second[0].task.position < second[1].task.position);
        db.delete_checklist("dev", id, updated.revision).unwrap();
        let retry = db
            .apply_checklist("dev", id, "first", destination("inbox", 1))
            .unwrap();
        assert_eq!(retry[0].task.id, legacy_tasks[0].id);
        assert!(matches!(
            db.create_checklist("dev", "create", fields()),
            Err(Error::NotFound)
        ));
        assert!(db.checklists("dev").unwrap().is_empty());
        assert_eq!(db.tasks("dev", "inbox").unwrap().len(), 2);
        assert_eq!(db.tasks("dev", "groceries").unwrap().len(), 2);
    }

    #[test]
    fn checklist_applies_descriptions_tags_and_ordered_subtrees_to_an_existing_section() {
        let mut db = Store::memory().unwrap();
        db.seed_dev().unwrap();
        let saved = db.create_checklist("dev", "create", rich_fields()).unwrap();
        let stored = serde_json::to_value(&db.checklists("dev").unwrap()[0]).unwrap();
        assert_eq!(
            stored["items"][0]["tags"],
            json!(["Evening", "Priority, medium"])
        );
        assert_eq!(
            stored["items"][0]["subtasks"][0]["subtasks"],
            json!(["Check the display"])
        );
        let existing_tag = db.create_tag("dev", "inbox", "evening").unwrap();
        let section = db
            .create_section(
                "dev",
                "inbox",
                SectionInput {
                    title: "Closing".into(),
                    description: String::new(),
                },
            )
            .unwrap();
        let public_section = crate::defaults::public_id(&db.conn, "section", &section.id).unwrap();
        let input = |list, section_id: String| ChecklistApplication {
            section_id: Some(section_id),
            ..destination(list, saved.revision)
        };
        assert!(matches!(
            db.apply_checklist(
                "dev",
                &saved.id,
                "apply",
                input("groceries", section.id.clone())
            ),
            Err(Error::Invalid(_)),
        ));
        let applied = db
            .apply_checklist("dev", &saved.id, "apply", input("inbox", public_section))
            .unwrap();
        let tasks: Vec<_> = applied.iter().map(|item| &item.task).collect();
        assert_eq!(
            tasks
                .iter()
                .map(|task| task.title.as_str())
                .collect::<Vec<_>>(),
            [
                "Turn off lights",
                "Check the kitchen",
                "Check the display",
                "Check the hallway",
                "Lock the door"
            ],
        );
        assert_eq!(
            tasks[0].description,
            "Review each room.\nKeep the alley light on."
        );
        assert_eq!(tasks[1].description, "Turn off the oven too.");
        assert_eq!(tasks[1].parent_id.as_deref(), Some(tasks[0].id.as_str()));
        assert_eq!(tasks[2].parent_id.as_deref(), Some(tasks[1].id.as_str()));
        assert_eq!(tasks[3].parent_id.as_deref(), Some(tasks[0].id.as_str()));
        assert!(
            tasks
                .windows(2)
                .all(|pair| pair[0].position < pair[1].position)
        );
        for item in &applied {
            assert_eq!(
                db.task_section("dev", &item.task.id).unwrap().as_deref(),
                Some(section.id.as_str())
            );
            assert_eq!(item.section_id.is_some(), item.task.parent_id.is_none());
        }
        let root_tags = db.task_tags("dev", &tasks[0].id).unwrap();
        assert_eq!(root_tags[0].id, existing_tag.id);
        assert_eq!(root_tags[1].name, "Priority, medium");
        assert_eq!(
            db.task_tags("dev", &tasks[1].id).unwrap()[0].name,
            "Appliances"
        );
        assert!(db.task_tags("dev", &tasks[4].id).unwrap().is_empty());
        assert_eq!(db.tasks("dev", "groceries").unwrap().len(), 0);

        let replayed = db
            .apply_checklist(
                "dev",
                &saved.id,
                "apply",
                input("inbox", section.id.clone()),
            )
            .unwrap();
        assert_eq!(
            serde_json::to_value(&applied).unwrap(),
            serde_json::to_value(replayed).unwrap()
        );
        db.conn
            .execute("UPDATE sections SET archived=1 WHERE id=?1", [&section.id])
            .unwrap();
        assert!(matches!(
            db.apply_checklist("dev", &saved.id, "archived", input("inbox", section.id)),
            Err(Error::Invalid(_)),
        ));
    }

    #[test]
    fn creating_a_section_with_a_checklist_rolls_back_and_retries_as_one_write() {
        let mut db = Store::memory().unwrap();
        db.seed_dev().unwrap();
        let saved = db.create_checklist("dev", "create", rich_fields()).unwrap();
        let apply = |name: &str| ChecklistApplication {
            new_section: Some(name.into()),
            ..destination("inbox", saved.revision)
        };
        assert!(matches!(
            db.apply_checklist(
                "dev",
                &saved.id,
                "apply",
                ChecklistApplication {
                    section_id: Some("any".into()),
                    ..apply("Closing")
                }
            ),
            Err(Error::Invalid(_)),
        ));
        assert!(matches!(
            db.apply_checklist("dev", &saved.id, "apply", apply("  ")),
            Err(Error::Invalid(_)),
        ));
        let original_revision = db.list_info("dev", "inbox").unwrap().list.revision;
        db.conn.execute_batch("CREATE TRIGGER fail_checklist_task BEFORE INSERT ON tasks WHEN NEW.title='Lock the door' BEGIN SELECT RAISE(ABORT, 'synthetic failure'); END;").unwrap();
        assert!(matches!(
            db.apply_checklist("dev", &saved.id, "apply", apply("Closing")),
            Err(Error::Database(_)),
        ));
        assert!(db.sections("dev", "inbox").unwrap().is_empty());
        assert!(db.tasks("dev", "inbox").unwrap().is_empty());
        assert!(db.list_tags("dev", "inbox", "", 100).unwrap().is_empty());
        assert_eq!(
            db.list_info("dev", "inbox").unwrap().list.revision,
            original_revision
        );
        db.conn
            .execute_batch("DROP TRIGGER fail_checklist_task")
            .unwrap();

        let applied = db
            .apply_checklist("dev", &saved.id, "apply", apply(" Closing "))
            .unwrap();
        let replayed = db
            .apply_checklist("dev", &saved.id, "apply", apply("Closing"))
            .unwrap();
        assert_eq!(
            serde_json::to_value(&applied).unwrap(),
            serde_json::to_value(replayed).unwrap()
        );
        let sections = db.sections("dev", "inbox").unwrap();
        assert_eq!(sections.len(), 1);
        assert_eq!(sections[0].title, "Closing");
        assert_eq!(
            applied[0].section_id.as_deref(),
            Some(sections[0].id.as_str())
        );
        assert_eq!(db.tasks("dev", "inbox").unwrap().len(), 5);
        assert!(matches!(
            db.apply_checklist("dev", &saved.id, "apply", apply("Different section")),
            Err(Error::Conflict(_)),
        ));
    }

    #[test]
    fn checklist_validation_checks_detail_fields_and_subtasks_before_saving() {
        let oversized = std::iter::repeat_n("Task", MAX_ITEMS).collect::<Vec<_>>();
        let mut too_deep = json!("Leaf");
        for _ in 0..MAX_DEPTH {
            too_deep = json!({"title": "Parent", "subtasks": [too_deep]});
        }
        for items in [
            json!([{"title": "Task", "description": "é".repeat(50_001)}]),
            json!([{"title": "Task", "tags": ["\n"]}]),
            json!([{"title": "Task", "tags": vec!["tag"; 51]}]),
            json!([{"title": "Task", "subtasks": ["\n"]}]),
            json!([{"title": "Task", "subtasks": oversized}]),
            json!([too_deep]),
        ] {
            let fields: ChecklistFields =
                serde_json::from_value(json!({"name": "Valid", "items": items})).unwrap();
            assert!(matches!(fields.normalize(), Err(Error::Invalid(_))));
        }
    }
}
