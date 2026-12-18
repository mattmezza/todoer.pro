use super::*;
use crate::onboarding::{Finish, Setup};
fn actor(s: &AppState, h: &HeaderMap, write: bool) -> Result<String, ApiError> {
    if h.contains_key(header::AUTHORIZATION) {
        return Err(Error::Forbidden.into());
    }
    s.auth(h, write)
}
async fn state(State(s): State<AppState>, h: HeaderMap) -> Result<Response, ApiError> {
    let a = actor(&s, &h, false)?;
    Ok(Json(s.run(move |db| db.welcome(&a)).await?).into_response())
}
async fn setup(
    State(s): State<AppState>,
    h: HeaderMap,
    Json(input): Json<Setup>,
) -> Result<Response, ApiError> {
    let a = actor(&s, &h, true)?;
    Ok(Json(s.run(move |db| db.welcome_setup(&a, input)).await?).into_response())
}
async fn finish(
    State(s): State<AppState>,
    h: HeaderMap,
    Json(input): Json<Finish>,
) -> Result<Response, ApiError> {
    let a = actor(&s, &h, true)?;
    Ok(
        Json(json!({"redirect":s.run(move|db|db.welcome_finish(&a,input,false)).await?}))
            .into_response(),
    )
}
async fn skip(
    State(s): State<AppState>,
    h: HeaderMap,
    Json(input): Json<Finish>,
) -> Result<Response, ApiError> {
    let a = actor(&s, &h, true)?;
    Ok(
        Json(json!({"redirect":s.run(move|db|db.welcome_finish(&a,input,true)).await?}))
            .into_response(),
    )
}
pub(super) fn routes() -> Router<AppState> {
    Router::new()
        .route("/welcome", get(super::settings_api::shell))
        .route("/api/v1/onboarding", get(state))
        .route("/api/v1/onboarding/setup", post(setup))
        .route("/api/v1/onboarding/finish", post(finish))
        .route("/api/v1/onboarding/skip", post(skip))
}
