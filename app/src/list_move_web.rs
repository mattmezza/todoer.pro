//! Cross-workspace list moves, backed by one common operation.
use super::*;
use crate::workspace::{ListWorkspaceMoveInput, ListWorkspaceMovePreview};
pub(super) fn routes() -> Router<AppState> {
    Router::new()
        .route("/api/v1/lists/{id}/workspace-move/preview", post(preview))
        .route("/api/v1/lists/{id}/workspace-move", post(apply))
        .route("/lists/{id}/move", get(super::spa::shell).post(apply_form))
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Destination {
    destination_workspace_id: String,
}
async fn preview(
    State(s): State<AppState>,
    h: HeaderMap,
    Path(id): Path<String>,
    Input(input): Input<Destination>,
) -> Result<Json<ListWorkspaceMovePreview>, ApiError> {
    let actor = s.auth(&h, true)?;
    Ok(Json(
        s.run(move |db| {
            db.list_workspace_move_preview(&actor, &id, &input.destination_workspace_id)
        })
        .await?,
    ))
}
async fn apply(
    State(s): State<AppState>,
    h: HeaderMap,
    Path(id): Path<String>,
    Input(input): Input<ListWorkspaceMoveInput>,
) -> Result<Json<List>, ApiError> {
    let actor = s.auth(&h, true)?;
    Ok(Json(
        s.run(move |db| db.move_list_workspace(&actor, &id, input))
            .await?,
    ))
}
#[derive(Deserialize)]
struct MoveForm {
    csrf: String,
    destination_workspace_id: String,
}
async fn apply_form(
    State(s): State<AppState>,
    mut h: HeaderMap,
    Path(id): Path<String>,
    Form(f): Form<MoveForm>,
) -> Result<Response, ApiError> {
    if !s.origin_ok(&h) {
        return Err(Error::Forbidden.into());
    }
    h.insert(
        "x-csrf-token",
        f.csrf.parse().map_err(|_| Error::Forbidden)?,
    );
    let actor = s.auth(&h, true)?;
    let list_id = id.clone();
    let result = s
        .run(move |db| {
            let preview =
                db.list_workspace_move_preview(&actor, &list_id, &f.destination_workspace_id)?;
            db.move_list_workspace(
                &actor,
                &list_id,
                ListWorkspaceMoveInput {
                    destination_workspace_id: f.destination_workspace_id,
                    list_revision: preview.list_revision,
                    source_workspace_revision: preview.source_workspace_revision,
                    destination_workspace_revision: preview.destination_workspace_revision,
                    policy_hash: preview.policy_hash,
                    acknowledge_access_change: true,
                },
            )
        })
        .await;
    result?;
    Ok(Redirect::to(&format!("/lists/{id}/move")).into_response())
}
