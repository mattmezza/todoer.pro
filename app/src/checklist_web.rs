use super::{ApiError, AppState, Input, idempotency_key};
use crate::checklists::{Checklist, ChecklistFields};
use crate::core::Task;
use axum::{
    Json, Router,
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
    routing::{get, post, put},
};
use serde::Deserialize;

pub(super) fn routes() -> Router<AppState> {
    Router::new()
        .route("/api/v1/organization/checklists", get(index).post(create))
        .route(
            "/api/v1/organization/checklists/{id}",
            put(update).delete(remove),
        )
        .route("/api/v1/organization/checklists/{id}/apply", post(apply))
}

async fn index(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<Vec<Checklist>>, ApiError> {
    let actor = state.auth(&headers, false)?;
    Ok(Json(state.run(move |db| db.checklists(&actor)).await?))
}

async fn create(
    State(state): State<AppState>,
    headers: HeaderMap,
    Input(fields): Input<ChecklistFields>,
) -> Result<(StatusCode, Json<Checklist>), ApiError> {
    let actor = state.auth(&headers, true)?;
    let key = idempotency_key(&headers)?;
    let created = state
        .run(move |db| db.create_checklist(&actor, &key, fields))
        .await?;
    Ok((StatusCode::CREATED, Json(created)))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct ChecklistUpdate {
    revision: i64,
    checklist: ChecklistFields,
}

async fn update(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<String>,
    Input(input): Input<ChecklistUpdate>,
) -> Result<Json<Checklist>, ApiError> {
    let actor = state.auth(&headers, true)?;
    Ok(Json(
        state
            .run(move |db| db.update_checklist(&actor, &id, input.revision, input.checklist))
            .await?,
    ))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct ChecklistRevision {
    revision: i64,
}

async fn remove(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<String>,
    Input(input): Input<ChecklistRevision>,
) -> Result<StatusCode, ApiError> {
    let actor = state.auth(&headers, true)?;
    state
        .run(move |db| db.delete_checklist(&actor, &id, input.revision))
        .await?;
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct ChecklistApplication {
    revision: i64,
    list_id: String,
}

async fn apply(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<String>,
    Input(input): Input<ChecklistApplication>,
) -> Result<Json<Vec<Task>>, ApiError> {
    let actor = state.auth(&headers, true)?;
    let key = idempotency_key(&headers)?;
    Ok(Json(
        state
            .run(move |db| db.apply_checklist(&actor, &id, input.revision, &input.list_id, &key))
            .await?,
    ))
}
