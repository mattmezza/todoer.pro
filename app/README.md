# Todoer application

Todoer runs a Svelte 5 application backed by Rust, Axum and SQLite. The same
server provides the versioned REST API and MCP tools.
Run commands from the monorepo root; see [README](../README.md).

- `src/bin/todoer-server.rs`: web/API/MCP server.
- `src/bin/todoer.rs`: user-facing CLI.
- `src/bin/todoer-migrate.rs`: explicit administrative import/export tool.
- `migrations/`: sequential Rust schema migrations.
- `frontend/` contains Svelte screens, client state and API helpers.
- `templates/` holds the minimal application shell and installation metadata.
- `assets/` contains Tailwind v4, local fonts, icons, shared parsers and the service worker.
- `browser/`, `tests/`: synthetic browser and integration checks.

The Rust database is independent from the historical Python schema. See the
[migration runbook](../deploy/MIGRATION.md) before importing real data.

## Browser application

Run `make setup`, then `make assets` before compiling the Rust server. This
prepares the fonts, compiles Tailwind v4, compiles Svelte and minifies the ES
modules. The build checks the gzip size of the shell including every static
import. Route components are loaded on demand. Rust fingerprints the resulting
asset tree, so restart the server after rebuilding assets. Docker uses the same
steps. Only use an isolated synthetic database in development.

Axum checks access on direct visits. The SPA keeps the navigation, capture
queue and one events connection mounted. Internal links use the History API.
Add new pages in `frontend/routes.js` and register their authenticated GET
route in Rust. Explicit downloads, external links, identity redirects and
consent flows retain browser navigation. Public read-only shares keep their
server-rendered metadata and access checks.

Use `frontend/api.js` for JSON reads and mutations. Supply an AbortSignal for
reads owned by a Svelte effect. Keep writes revision checked and retain the
same idempotency key when retrying an unconfirmed capture. The server renders
Markdown and references with its existing sanitizer. Render other user text
with normal escaped Svelte expressions. Keep styles external to satisfy CSP.

## API for browser and native clients

The [OpenAPI description](openapi.json) is served at `/api/v1/openapi.json`.
All paths in the table start with `/api/v1`. Clients can use scoped REST bearer
credentials subject to the existing resource permissions. The session resource
requires account-wide read access. A client with a list-scoped credential can
open its authorized board directly. Cookie-authenticated
mutations also require the current session's `X-CSRF-Token`. Administrative
and [browser settings](frontend/settings/API.md) operations retain their
separate browser session requirements.

| Read | Returned data |
| --- | --- |
| `GET /session` | Account-wide navigation, preferences, personal inbox ID and event cursor |
| `GET /organization/spaces` | Paginated spaces and permissions |
| `GET /organization/spaces/{id}` | List summaries and planning counts |
| `GET /organization/lists/{id}` | List metadata and management permissions |
| `GET /lists/{id}/board` | Sections, tasks in parent-first order, counts, tags, schedules and a cursor |
| `GET /tasks/{id}/details` | Editable task, schedule, tags, section and write access from the same snapshot |
| `GET /tasks/{id}/discussion` | Comments, authors, files, action permissions and a continuation cursor |
| `GET /inbox?limit=40` | Personal inbox page. Send `next` as `before` for older entries |
| `GET /timeline?range=today` | Calendar range with active filters, including completed tasks |
| `GET /plan?from=2026-12-14&to=2026-12-20` | Local day and time placements for an inclusive date range |
| `GET /recurring` | Series and latest tasks |
| `GET /trash/groups?page=1` | Deleted task trees grouped for restoration |

Use the existing capture, update, move, subtree and bulk endpoints for writes.
For example, `PUT /tasks/{id}/placement` accepts a revision, date, optional
local time, IANA timezone, priority and duration in minutes. A stale revision
returns HTTP 409. Read the latest item and review the change before resubmitting.
Use `GET /events?after={cursor}` for invalidation and re-read affected data.

The service worker caches immutable resources on demand and stores recent
list snapshots in an account-specific cache. Offline captures are kept in
IndexedDB and replayed with their original idempotency keys. Sign-out clears
the local account cache and pending captures.
