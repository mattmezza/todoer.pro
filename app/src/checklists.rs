use crate::agent_ops::{StoreWrite, begin_atomic};
use crate::core::{
    Capture, Error, NewTask, Store, Task, access_rank, actor_user, idempotent_response,
    replay_capture, title,
};
use rusqlite::{Connection, OptionalExtension, Row, params, types::Type};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use uuid::Uuid;

#[derive(Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct ChecklistFields {
    pub(crate) name: String,
    pub(crate) items: Vec<String>,
}

impl ChecklistFields {
    fn normalize(mut self) -> Result<Self, Error> {
        title(&self.name).map_err(|_| {
            Error::Invalid("Checklist name must be a single line of 1–500 characters".into())
        })?;
        self.name = self.name.trim().to_owned();
        if !(1..=100).contains(&self.items.len()) {
            return Err(Error::Invalid("Enter 1–100 checklist items".into()));
        }
        for item in &mut self.items {
            title(item).map_err(|_| {
                Error::Invalid(
                    "Each checklist item must be a single line of 1–500 characters".into(),
                )
            })?;
            *item = item.trim().to_owned();
        }
        Ok(self)
    }
}

#[derive(Debug, Serialize)]
pub(crate) struct Checklist {
    pub(crate) id: String,
    pub(crate) revision: i64,
    #[serde(flatten)]
    pub(crate) fields: ChecklistFields,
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
        revision: i64,
        list_reference: &str,
        key: &str,
    ) -> Result<Vec<Task>, Error> {
        let mut tx = StoreWrite::new(self)?;
        let user = actor_user(&tx.conn, actor, 2)?;
        let list_id = crate::defaults::resolve(&tx.conn, "list", list_reference)?;
        access_rank(&tx.conn, actor, &list_id, 2)?;
        let payload =
            serde_json::json!({"checklist_id": id, "revision": revision, "list_id": list_id})
                .to_string();
        if let Some(result) = replay_capture(&tx.conn, actor, key, &payload)? {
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
        let tasks = checklist
            .fields
            .items
            .into_iter()
            .map(|title| NewTask {
                title,
                parent_id: None,
                description: String::new(),
            })
            .collect();
        let created = tx.capture_with_payload(actor, key, Capture { list_id, tasks }, &payload)?;
        tx.commit()?;
        Ok(created)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fields() -> ChecklistFields {
        ChecklistFields {
            name: " Before leaving ".into(),
            items: vec!["Turn off lights ".into(), "Lock the door".into()],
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
            db.apply_checklist("other", id, 1, "private", "not-owner"),
            Err(Error::NotFound)
        ));

        db.conn.execute_batch("INSERT INTO memberships VALUES('private','dev'); INSERT INTO membership_roles VALUES('private','dev','viewer'); UPDATE lists SET archived=1 WHERE id='groceries';").unwrap();
        assert!(matches!(
            db.apply_checklist("dev", id, 1, "private", "viewer"),
            Err(Error::Forbidden)
        ));
        assert!(matches!(
            db.apply_checklist("dev", id, 1, "groceries", "archived"),
            Err(Error::Conflict(_))
        ));

        let updated = db.update_checklist("dev", id, 1, fields()).unwrap();
        assert_eq!(updated.revision, 2);
        assert!(matches!(
            db.delete_checklist("dev", id, 1),
            Err(Error::Conflict(_))
        ));
        assert!(matches!(
            db.apply_checklist("dev", id, 1, "inbox", "stale"),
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
    fn applying_a_checklist_is_atomic_and_each_application_creates_fresh_tasks() {
        let mut db = Store::memory().unwrap();
        db.seed_dev().unwrap();
        let saved = db.create_checklist("dev", "create", fields()).unwrap();
        let id = &saved.id;
        db.conn.execute_batch("CREATE TRIGGER fail_second_checklist_task BEFORE INSERT ON tasks WHEN NEW.title='Lock the door' BEGIN SELECT RAISE(ABORT, 'synthetic failure'); END;").unwrap();
        assert!(matches!(
            db.apply_checklist("dev", id, 1, "inbox", "first"),
            Err(Error::Database(_))
        ));
        assert!(db.tasks("dev", "inbox").unwrap().is_empty());
        db.conn
            .execute_batch("DROP TRIGGER fail_second_checklist_task")
            .unwrap();

        let first = db.apply_checklist("dev", id, 1, "inbox", "first").unwrap();
        let updated = db.update_checklist("dev", id, 1, fields()).unwrap();
        assert!(matches!(
            db.apply_checklist("dev", id, updated.revision, "inbox", "first"),
            Err(Error::Conflict(_))
        ));
        let retry = db.apply_checklist("dev", id, 1, "inbox", "first").unwrap();
        assert_eq!(
            first.iter().map(|task| &task.id).collect::<Vec<_>>(),
            retry.iter().map(|task| &task.id).collect::<Vec<_>>()
        );
        assert_eq!(db.tasks("dev", "inbox").unwrap().len(), 2);
        assert_eq!(first[0].title, "Turn off lights");
        assert_eq!(first[1].title, "Lock the door");
        assert!(first[0].position < first[1].position);

        let second = db
            .apply_checklist("dev", id, updated.revision, "groceries", "second")
            .unwrap();
        assert_ne!(first[0].id, second[0].id);
        assert!(
            second
                .iter()
                .all(|task| !task.complete && task.parent_id.is_none())
        );
        db.delete_checklist("dev", id, updated.revision).unwrap();
        let retry = db.apply_checklist("dev", id, 1, "inbox", "first").unwrap();
        assert_eq!(retry[0].id, first[0].id);
        assert!(matches!(
            db.create_checklist("dev", "create", fields()),
            Err(Error::NotFound)
        ));
        assert!(db.checklists("dev").unwrap().is_empty());
        assert_eq!(db.tasks("dev", "inbox").unwrap().len(), 2);
        assert_eq!(db.tasks("dev", "groceries").unwrap().len(), 2);
    }
}
