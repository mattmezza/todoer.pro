use super::*;
use rusqlite::OptionalExtension;

pub(super) fn session(db: &Store, actor: &str) -> Result<Value, Error> {
    let user = crate::core::actor_user(&db.conn, actor, 1)?;
    let user_name: String =
        db.conn
            .query_row("SELECT name FROM users WHERE id=?1", [&user], |r| r.get(0))?;
    let profile: Option<(String, String, Option<String>)> = db.conn.query_row(
        "SELECT issuer,email,picture_url FROM auth_identities WHERE user_id=?1 ORDER BY CASE WHEN issuer IN ('https://accounts.google.com','accounts.google.com') THEN 0 ELSE 1 END,issuer,subject LIMIT 1", [&user],
        |r| Ok((r.get(0)?,r.get(1)?,r.get(2)?)),
    ).optional()?;
    let masked_email = profile
        .as_ref()
        .and_then(|(_, email, _)| email.trim().split_once('@'))
        .map(|(local, domain)| {
            let chars = local.chars().collect::<Vec<_>>();
            let leading = chars.iter().take(2).collect::<String>();
            let trailing = if chars.len() >= 4 {
                chars[chars.len() - 2..].iter().collect::<String>()
            } else {
                String::new()
            };
            format!("{leading}***{trailing}@{domain}")
        })
        .unwrap_or_else(|| "Local account".into());
    let avatar_url = match profile {
        Some((issuer, _, picture))
            if issuer == "https://accounts.google.com" || issuer == "accounts.google.com" =>
        {
            picture
                .filter(|url| url.starts_with("https://"))
                .unwrap_or_default()
        }
        Some((_, email, _)) if !email.trim().is_empty() => format!(
            "https://www.gravatar.com/avatar/{:x}?s=80&d=404",
            Sha256::digest(email.trim().to_lowercase().as_bytes())
        ),
        _ => String::new(),
    };
    let slugs = db.entity_slugs(actor)?;

    let mut query=db.conn.prepare("SELECT w.id,w.title,a.rank,p.short_id FROM workspaces w LEFT JOIN workspace_public_ids p ON p.workspace_id=w.id JOIN actor_workspace_access a ON a.workspace_id=w.id AND a.actor_id=?1
        LEFT JOIN workspace_lifecycle l ON l.workspace_id=w.id WHERE coalesce(l.archived,0)=0 AND l.deleted_at IS NULL ORDER BY lower(w.title),w.id")?;
    let mut spaces=query.query_map([actor],|r|{
        let id=r.get::<_,String>(0)?;
        Ok(json!({"id":id,"title":r.get::<_,String>(1)?,"slug":slugs.workspaces.get(&id),"reference":r.get::<_,Option<String>>(3)?,"owner":r.get::<_,i64>(2)? >=3,"writable":r.get::<_,i64>(2)? >=2}))
    })?.collect::<Result<Vec<_>,_>>()?;
    let mut query=db.conn.prepare("SELECT l.id,l.title,l.emoji,coalesce(l.color_hex,l.color,'blue'),w.workspace_id,a.rank,p.short_id
        FROM lists l JOIN actor_list_access a ON a.list_id=l.id AND a.actor_id=?1
        LEFT JOIN actor_workspace_access w ON w.workspace_id=l.workspace_id AND w.actor_id=?1
        LEFT JOIN workspace_lifecycle x ON x.workspace_id=l.workspace_id
        LEFT JOIN list_public_ids p ON p.list_id=l.id
        WHERE l.archived=0 AND coalesce(x.archived,0)=0 AND x.deleted_at IS NULL ORDER BY l.position,l.id")?;
    let mut lists=query.query_map([actor],|r|{
        let id=r.get::<_,String>(0)?;
        Ok(json!({"id":id,"title":r.get::<_,String>(1)?,"slug":slugs.lists.get(&id),"emoji":r.get::<_,String>(2)?,"color":r.get::<_,String>(3)?,"workspace_id":r.get::<_,Option<String>>(4)?,"writable":r.get::<_,i64>(5)? >=2,"reference":r.get::<_,Option<String>>(6)?}))
    })?.collect::<Result<Vec<_>,_>>()?;
    // Older accounts can have lists that predate compact references. Fill only
    // missing rows; the normal session path reads all references in the joins.
    for (kind, items) in [("workspace", &mut spaces), ("list", &mut lists)] {
        for item in items.iter_mut().filter(|v| v["reference"].is_null()) {
            let id = item["id"].as_str().ok_or(Error::NotFound)?;
            item["reference"] = json!(crate::defaults::public_id(&db.conn, kind, id)?);
        }
    }
    let visible = spaces
        .iter()
        .chain(&lists)
        .filter_map(|v| v["id"].as_str())
        .collect::<std::collections::HashSet<_>>();
    let favorites = db
        .favorites(actor)?
        .into_iter()
        .filter(|f| visible.contains(f.id.as_str()))
        .collect::<Vec<_>>();
    let admin = !actor.starts_with("credential:")
        && crate::account_security::is_admin(&db.conn, &user).map_err(|_| Error::Forbidden)?;
    Ok(
        json!({"account_id":user,"user_name":user_name,"avatar_url":avatar_url,"account_label":masked_email,
        "prefs":db.notification_preferences(actor)?,"spaces":spaces,"lists":lists,"favorites":favorites,
        "is_platform_admin":admin,"inbox_id":db.personal_inbox(actor)?,"cursor":super::spa::cursor(db,actor)?}),
    )
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn archived_lists_are_absent_from_navigation_and_favorites() {
        let mut db = Store::memory().unwrap();
        db.seed_dev().unwrap();
        db.conn
            .execute(
                "INSERT INTO favorites(user_id,target_kind,target_id) VALUES('dev','list','inbox')",
                [],
            )
            .unwrap();
        assert!(
            session(&db, "dev").unwrap()["favorites"]
                .as_array()
                .unwrap()
                .iter()
                .any(|l| l["id"] == "inbox")
        );
        db.conn
            .execute("UPDATE lists SET archived=1 WHERE id='inbox'", [])
            .unwrap();
        let sidebar = session(&db, "dev").unwrap();
        assert!(
            sidebar["lists"]
                .as_array()
                .unwrap()
                .iter()
                .all(|l| l["id"] != "inbox")
        );
        assert!(sidebar["favorites"] == json!([]));
    }
    #[test]
    fn platform_admin_menu_follows_the_live_account_role() {
        let mut db = Store::memory().unwrap();
        db.seed_dev().unwrap();
        assert!(
            !session(&db, "dev").unwrap()["is_platform_admin"]
                .as_bool()
                .unwrap()
        );
        db.conn
            .execute("INSERT INTO auth_admins(user_id) VALUES('dev')", [])
            .unwrap();
        assert!(
            session(&db, "dev").unwrap()["is_platform_admin"]
                .as_bool()
                .unwrap()
        );
        db.conn
            .execute("DELETE FROM auth_admins WHERE user_id='dev'", [])
            .unwrap();
        assert!(
            !session(&db, "dev").unwrap()["is_platform_admin"]
                .as_bool()
                .unwrap()
        );
    }
    #[test]
    fn gravatar_uses_normalized_verified_identity_and_real_workspace_slug() {
        let mut db = Store::memory().unwrap();
        db.seed_dev().unwrap();
        db.conn.execute("INSERT INTO auth_identities(issuer,subject,user_id,email) VALUES('https://example.test','synthetic-subject','dev',' USER@EXAMPLE.INVALID ')",[]).unwrap();
        let workspace = db
            .create_workspace(
                "dev",
                crate::workspace::WorkspaceInput {
                    title: "Personal Work".into(),
                    description: String::new(),
                },
            )
            .unwrap();
        let list = db
            .create_list(
                "dev",
                crate::workspace::CreateList {
                    workspace_id: workspace.id,
                    title: "Reading".into(),
                    description: String::new(),
                    restricted: false,
                },
            )
            .unwrap();
        let sidebar = session(&db, "dev").unwrap();
        assert_eq!(sidebar["spaces"][0]["slug"], "personal-work");
        assert!(
            sidebar["lists"]
                .as_array()
                .unwrap()
                .iter()
                .any(|l| l["id"] == list.id)
        );
        let global = session(&db, "dev").unwrap();
        assert_eq!(global["account_label"], "US***ER@EXAMPLE.INVALID");

        assert_eq!(
            sidebar["avatar_url"].as_str().unwrap(),
            "https://www.gravatar.com/avatar/34657fd697457c69244beb91db2c5bc3ae65ac924fd3f7843b9816057ab9f988?s=80&d=404"
        );
        assert!(!sidebar["avatar_url"].as_str().unwrap().contains("user@"));
    }
    #[test]
    fn google_profile_uses_provider_picture_and_never_gravatar() {
        let mut db = Store::memory().unwrap();
        db.seed_dev().unwrap();
        db.conn.execute("INSERT INTO auth_identities(issuer,subject,user_id,email,picture_url) VALUES('https://accounts.google.com','subject','dev','user@example.test','https://lh3.googleusercontent.com/synthetic-photo')",[]).unwrap();
        assert_eq!(
            session(&db, "dev").unwrap()["avatar_url"].as_str().unwrap(),
            "https://lh3.googleusercontent.com/synthetic-photo"
        );
        db.conn
            .execute("UPDATE auth_identities SET picture_url=NULL", [])
            .unwrap();
        assert!(
            session(&db, "dev").unwrap()["avatar_url"]
                .as_str()
                .unwrap()
                .is_empty()
        );
    }
    #[test]
    fn direct_list_guest_never_receives_private_workspace_label_or_owner_avatar() {
        let mut db = Store::memory().unwrap();
        db.seed_dev().unwrap();
        let workspace = db
            .create_workspace(
                "dev",
                crate::workspace::WorkspaceInput {
                    title: "Private workspace name".into(),
                    description: String::new(),
                },
            )
            .unwrap();
        let list = db
            .create_list(
                "dev",
                crate::workspace::CreateList {
                    workspace_id: workspace.id,
                    title: "Shared reading".into(),
                    description: String::new(),
                    restricted: false,
                },
            )
            .unwrap();
        db.conn
            .execute(
                "INSERT INTO memberships(list_id,user_id) VALUES(?1,'other')",
                [&list.id],
            )
            .unwrap();
        let sidebar = session(&db, "other").unwrap();
        assert!(sidebar["spaces"] == json!([]));
        assert!(!sidebar.to_string().contains("Private workspace name"));
        assert!(sidebar["avatar_url"].as_str().unwrap().is_empty());
    }
}
