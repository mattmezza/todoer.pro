# Browser settings requests

The settings screens use the existing account, onboarding, notification, AI, billing,
credential and push APIs. These additional routes accept browser sessions and exclude
bearer credentials.

| Method and path | JSON contract |
| --- | --- |
| `GET /api/v1/account/settings` | Returns `session_until_sign_out` (boolean or null), `account_security`, `credential_management`, and `push_available`. |
| `PUT /api/v1/account/session-duration` | Accepts `{"duration":"thirty_days"}` or `{"duration":"until_sign_out"}`. Returns 204 and renews the current browser's cookies. |
| `PATCH /api/v1/notification-preferences` | Accepts supplied fields of the notification preference document, except `collapsed_sections`, and returns the resulting document. Pass null for both quiet-hour fields to clear the setting. |
| `GET /api/admin/email` | Returns SMTP `status`, `sender`, verified `recipient`, and whether test email is `enabled`. Requires platform administrator access. |
