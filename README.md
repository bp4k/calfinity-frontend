# Calfinity Frontend

React and TypeScript frontend for Calfinity, a calendar application for personal and shared calendars, recurring events, and non-Gregorian calendar support.

Backend: https://github.com/bp4k/calfinity-backend

## Project 2 release

- [Live application (GCP)](https://calfinity-frontend-760370691478.us-east1.run.app)
- [Project 2 Report (GitHub Pages)](https://bp4k.github.io/calfinity-backend/)
- [Release Notes](RELEASE_NOTES.md)
- [Install Guide](INSTALL_GUIDE.md)

The report is a work-in-progress placeholder shared by both repositories. It will
publish after the backend documentation PR is merged and Pages is enabled for
`main` / `docs`; the report's setup instructions are in the backend Install Guide.

## Setup

Use Node.js 22, matching `.nvmrc` and CI. If you use nvm:

```bash
nvm install
nvm use
```

Install dependencies and start the app:

```bash
npm ci
npm run dev
```

Open the URL printed in the terminal. The sign-in page renders without the backend. Signing in requires the backend and Keycloak.
To run the whole stack locally (PostgreSQL, Keycloak, backend, and frontend), use
`./LOCAL_RUN.sh run`; see [LOCALDEV.md](LOCALDEV.md).
Use npm and commit `package-lock.json` when dependencies change.

## Commands

| Command                | Purpose                           |
| ---------------------- | --------------------------------- |
| `npm run dev`          | Start the development server      |
| `npm run build`        | Type-check and build into `dist/` |
| `npm run preview`      | Preview the production build      |
| `npm test`             | Run automated tests               |
| `npm run lint`         | Run ESLint                        |
| `npm run typecheck`    | Check TypeScript                  |
| `npm run format`       | Format files with Prettier        |
| `npm run format:check` | Check formatting                  |

## Environment

Copy `.env.example` to `.env.local` for local configuration. The API client defaults
to `/api/v1`, matching the backend's versioned endpoints. During `npm run dev`,
Vite forwards `/api` requests to `API_PROXY_TARGET` (default `http://localhost:8080`)
without rewriting the path. The backend must be running for API calls to succeed.
The app loads `/me` after authentication.

Use the shared client for JSON requests:

```ts
import { api } from './lib/api'

const profile = await api.request<{
  first_name: string
  last_name: string
  email: string
}>('me', { accessToken })

// JSON bodies, request headers, and AbortSignal are supported.
await api.request('calendars', {
  method: 'POST',
  accessToken,
  json: { name: 'Personal', type: 'PERSONAL' },
  signal: abortController.signal,
})
```

`request<T>` returns parsed JSON typed as `T`, or `undefined` for an empty response.
Types describe the expected payload; they do not validate server data at runtime.
Non-2xx responses throw `ApiError` with `status` and the parsed JSON or text `body`.
Network failures and aborts propagate to the caller. Successful non-JSON responses
are rejected, which also catches a static host returning the SPA HTML for an API URL.
Pass an access token per request. During a signed-in session the shared client
resolves it through the in-memory session, refreshing shortly before expiry. A
rejected GET may be retried once after refresh; mutations are never replayed.
The Keycloak example variables are unused: authentication is owned by the backend.

### Event API client

`createEventApi(api, getAccessToken)` adds typed `getEvent(eventId)`, `getEvents(calendarId)`,
`createEvent(request)`, `updateEvent(eventId, request)`, and `deleteEvent(eventId)`
methods. Supply the authentication context's asynchronous token getter; it is
called for every request so refreshed tokens are used without storing them here.
The client uses `VITE_API_BASE_URL` through the shared `api` instance.

Event paths are relative to that base: `calendars/{calendarId}/events` for event
definitions, and `events` / `events/{eventId}` for mutations. The editor
requires the paired backend create/read/update/delete event endpoints.
Updates include the event's `version` for concurrency checks.
Source dates remain calendar-system fields, including date-only all-day values;
the client does not convert them to JavaScript dates or expand recurrence.

Every method accepts an optional `{ signal }` for cancellation. HTTP failures
preserve the shared `ApiError.status` and `body`, including validation field errors
when returned by the backend. Authentication, network, and cancellation failures
propagate without retrying mutations. DTO types describe the task-sheet contract;
they do not validate responses at runtime.

Production builds default to the Calfinity Cloud Run backend configured in
`.env.production`. For another deployment, override `VITE_API_BASE_URL` at
build time. Use a relative `/api/v1` only when your hosting forwards API and
OAuth requests to the backend.
An absolute backend URL requires backend CORS to allow the frontend origin.
`npm start` serves static files only; the Vite development proxy does not run on
Cloud Run. Vite preview inherits the configured proxy for local preview only. Production proxying must also preserve backend
login and OAuth callback routes.

Variables prefixed with `VITE_` are visible in the browser. Never put secrets in them.

## Source structure

- `src/App.tsx`: Login, profile loading, and authenticated workspace entry
- `src/pages/CalendarWorkspace.tsx`: Owned/shared calendars and calendar CRUD
- `src/lib/api/calendars.ts`: Typed calendar API client
- `src/components/SharingPanel.tsx`: Member list, invitations, role changes, and removal
- `src/lib/api/sharing.ts`: Typed backend sharing client
- `src/components/CalendarExport.tsx`: Visible-range calendar download
- `src/lib/api/calendar-export.ts`: Authenticated ICS export and temporary download handling
- `src/main.tsx`: React entry point
- `src/index.css`: Global styles
- `src/app/`: Future app configuration and routing
- `src/components/`: Shared UI
- `src/pages/`: Page components
- `src/lib/`: Shared utilities and API client
- `src/styles/`: Shared styles

Reserved folders contain `.gitkeep` files so Git preserves them.

## Before opening a pull request

```bash
npm test
npm run lint
npm run typecheck
npm run format:check
npm run build
```

GitHub Actions runs these checks on pull requests and pushes to `main`.
Include a summary, validation results, and screenshots for visible changes.

## CI and deployment

The CI workflow in `.github/workflows/frontend-ci.yml` has a 15-minute job timeout and
cancels older runs for the same pull request or branch when a new run starts.
After all checks pass, it uploads `dist/` as the `frontend-build` artifact,
available for 7 days from the workflow run's page in GitHub Actions.
The build artifact is not a deployment.

The application is hosted on Google Cloud Run. GitHub Actions validates the code;
it does not deploy the application. See the [Install Guide](INSTALL_GUIDE.md#gcp-deployment)
for source deployment, build-time API configuration, and secrets handling.

## Next work

Login/callback handling, profile loading, and calendar management are implemented.
Calendar views, event management, owner-managed membership controls, and invitation
acceptance are implemented. Non-Gregorian event inputs and recurrence are implemented with the paired backend
recurrence change. iPhone two-way CalDAV sync has been confirmed by a teammate;
Android/DAVx5 verification and the remaining device checks are still pending.

## Authentication setup

The frontend uses the backend-owned OIDC flow, not a separate browser Keycloak client.
Sign in navigates to `/api/v1/login?target=<frontend-origin>/auth/callback`.
Set backend `VALID_REDIRECTS` to the exact callback URL (for example,
`http://localhost:5173/auth/callback`, with no trailing slash). Set its `IDP_URI`,
`IDP_CLIENT_ID`, and `IDP_CLIENT_SECRET`, and register the backend OAuth redirect
URI in Keycloak as described in the backend README.

The Vite development proxy forwards `/api`, `/oauth2/`, and `/login/oauth2/` to
`API_PROXY_TARGET`. Use a stable frontend port (`npm run dev -- --port 5173 --strictPort`)
so it matches the allow-list. On production hosting, serve `/auth/callback` through
the SPA fallback. When using a same-origin backend proxy, forward all three backend
route prefixes; with an absolute API URL, the OAuth flow remains on the backend origin.
These are deployment requirements, not infrastructure configured by this PR.

The paired backend returns `access_token`, `token_type`, `expires_in`, and an
optional `refresh_token` in the callback fragment (`#`), keeping credentials out of
HTTP request URLs. The app removes the entire callback URL from history before
rendering and only accepts callbacks initiated in the same tab. Legacy access-token
query callbacks remain readable during rollout.

The active session lives in memory and is mirrored to localStorage so a reload
can restore it. Sign-out clears the saved session. If storage is blocked, the
session lasts only for the current page. The pending-login marker uses sessionStorage. Before
an authenticated API call, credentials nearing expiry are rotated through
`POST /api/v1/session/refresh`; concurrent requests share one refresh. Routine
rotation preserves open editors. Invalid refresh credentials require sign-in;
provider outages keep the draft and show the request error. GET requests may be
retried once after a 401, while mutations are never automatically replayed.

**Sign out** asks for confirmation before discarding unsaved changes, clears the
local session immediately, then calls `POST /api/v1/session/logout` with the latest
refresh token. Failed server revocation is reported without restoring credentials.
This signs out of Calfinity; existing access JWTs expire normally and the identity
provider's browser SSO session may remain active. No new API keys are needed.

Members can **Leave calendar** after confirmation; owners cannot leave their own
calendar. Invitation recipients can accept or confirm **Decline invitation**. Both
self-removal actions use `DELETE /api/v1/calendars/{id}/members/me`; failed responses
keep the current UI state and request a refresh when the outcome is uncertain.
The sharing list displays member emails returned by the backend, with "Email
unavailable" for missing directory data. IDs remain internal API identifiers.

## Calendar workspace

After profile loading succeeds, the workspace lists owned and shared calendars from
`GET /api/v1/calendars`. You can select a calendar, create a personal or group calendar,
and edit an owned calendar's name/color or delete it after confirmation. Deletion
uses the backend's soft-delete endpoint. The UI permits one owned personal calendar
and handles a server-side 409 if another request creates one first.

The typed `createCalendarApi` wraps the shared API client with list/get/create/update/
delete methods, a per-session bearer token, and optional abort signals. Names are
trimmed and must contain 1–255 characters; colors use `#RRGGBB`. Update requests send
both name and color. Mutation responses update the visible list; Refresh calendars
reloads server state and retains the current selection when it still exists.

Loading, empty, network failure, permission loss, deleted calendar, and duplicate
personal-calendar states have recovery messages. A 401 blocks further workspace
requests until sign-in. Mutations are not retried automatically. Requests are aborted
on unmount and late responses are ignored. Cancel closes the current form without
saving. Refresh discards an open form.

Settings controls are owner-only, matching the project contract. The current backend
deliberately permits editors to update settings; the frontend keeps its existing
owner-only settings controls. Hiding controls is not an authorization boundary.
Creating a group calendar does not automatically invite members. Owners and active
editors can use **New event** in the selected calendar to create timed/all-day
events using Gregorian, Hijri (Umm al-Qura), or Malayalam (Kollam) dates. Viewers have no creation controls. After a successful save, the visible
occurrence range reloads without resetting the current calendar date or view.

The event editor supports a title, description, location, timed or all-day dates,
and an explicit time zone for timed events. All-day end dates are exclusive;
clearing the end date creates a one-day event. For timed events, both end fields
can be left blank. Dates stay in their source calendar fields rather than being
converted to UTC in the browser. The backend validates daylight-saving gaps and
ambiguous times and returns field errors for display beside the relevant inputs.

Saving disables duplicate submissions. Failed saves preserve entered values;
permission errors require a calendar refresh and expired sessions require sign-in.
While the editor is open, calendar switching and settings are disabled to preserve
the draft. Cancel asks before discarding changes, and browser navigation warns
about an unsaved draft. Owners and editors can select an event and choose **Edit
event** to load its stored source fields and version into the same form. Saving
updates the existing event in its current calendar. A 409 conflict preserves the
draft and blocks another save; cancel and reopen to load the latest version.
Owners and editors can also select an event and choose **Delete event**, then
**Confirm delete event**. Successful deletion closes the details and reloads the
same occurrence range; failures do not show success. **Keep event** cancels the
confirmation. Viewers have no delete controls. The workspace tests cover test-plan
BB-06 (delete then reload), confirmation, failed requests, and permissions using
mocked HTTP responses. The editor loads and preserves the stored source calendar when editing.

For local integration, start the backend with PostgreSQL and Keycloak configured,
set `API_PROXY_TARGET` if needed, and sign in with a callback URL in `VALID_REDIRECTS`.
Verify creating a calendar, changing its name/color, refreshing, and confirming or
canceling deletion. Use a second account with a seeded active membership to verify
shared calendars and read-only settings. Component tests cover these flows with
mocked HTTP responses; they do not establish live backend connectivity.
The initial scaffold contains a calendar placeholder. Authentication, the calendar UI,
event management, sharing, recurrence, calendar conversion, and synchronization will
be implemented in subsequent PRs.

## Recurring event editor

The event editor supports daily, weekly, selected-weekday, and monthly series in all three source calendars. Set a positive interval and a count, an inclusive end date, or both (the
earlier limit wins). Selected weekdays must include the start date's weekday.
Counts include the first event; monthly rules skip dates absent from later months.
Backend validation enforces the configured series limit (500 by default).

**Preview recurrence** calls the authenticated backend preview endpoint without
saving. Timed previews show the event's time zone; all-day previews show date-only
values and exclusive ends. The first 20 results are shown with the total count.
Changing any draft field cancels and clears preview. Preview and save failures
preserve the draft. Preview does not guarantee that a subsequent save succeeds.

Editing any instance loads the parent event and updates the entire series with
its current version. Choose **Does not repeat** to make the series one-time.
Individual-instance edits are not supported. Existing conflict/permission recovery
and unsaved-change confirmation apply to recurring events too.

The preview endpoint requires an end and time zone: for a missing end the client
sends the start (backend previews one all-day day or a timed point), and all-day
previews use UTC. Saves keep their original optional-end contract. Tests cover
BB-10/BB-19 inclusive rules, BB-11 invalid limits, all four frequencies, preview/save
payload parity, whole-series editing/removal, cancellation, and failure recovery.
Component tests mock HTTP; live browser/backend verification remains necessary.

## Calendar display

The authenticated workspace displays the selected calendar with React Big Calendar
month, week, day, and agenda views. The existing sign-in flow supplies the token.
Navigation loads overlapping occurrences from GET /api/v1/calendars/{id}/occurrences.
Timed events use the browser time zone; all-day dates retain their calendar date.
Selecting an event opens its details. Requests are cancelled when selection changes.

The backend projects stored Gregorian, Hijri, and Malayalam events, including
recurring series expanded in their original source calendar.

## Calendar sharing

Select an owned calendar and choose **Manage sharing**. Owners can list members,
invite a known user by email as Editor or Viewer, change either role (including on
a pending invitation), and remove a member or revoke an invitation after confirmation.
Editors see **View members** with a read-only list. Viewers do not request member
lists, because the backend does not permit it. The owner has no role-change or
removal controls. Self-service leaving is deferred.

The sharing client calls `/api/v1/calendars/{calendarId}/members` using GET/POST
and `.../members/{userId}` using PUT/DELETE. The response is exactly
`{ userId, role, status, joinedAt }`; member IDs are user IDs, and statuses are
`ACTIVE` or `PENDING`. Names and member emails are not returned, so the list labels
user IDs explicitly rather than inventing names. Invited emails must belong to a
user who has already made an authenticated request to the backend. No email
delivery is implied by creating an invitation.

**Pending invitations do not grant access.** Choose **Invitations** in the
workspace to load your pending invitations, including when you have no calendars.
Each entry shows the calendar name and offered role. **Accept invitation** calls
`POST /api/v1/invitations/{calendarId}/accept` with a bearer token and no body;
identity and permissions come from the backend. A confirmed ACTIVE response
removes the invitation and refreshes calendars so the shared calendar appears.
`GET /api/v1/invitations` returns the inbox; **Refresh invitations** reloads it.
The UI does not send a user ID or request a different role during acceptance.

Loading/empty/error states, revoked invitations, authentication expiry, duplicate
submissions, and cancellation are handled. Failed requests never show a successful
acceptance and are not retried automatically. After an uncertain response, refresh
the inbox and calendars to check server state. Inbox actions are disabled during
calendar/event drafts and workspace mutations, so accepting cannot discard a draft.
There is no invitation decline control in this increment.

Component tests mock HTTP and cover the invitation contract and failures. Workspace
tests cover BB-12: a recipient with no calendars accepts a viewer/editor invitation,
the calendar list refreshes, and event creation controls match the accepted role.
Verify the full owner-invite/recipient-accept flow with two real accounts as well.

Member loading is lazy, with explicit reload/retry. A 401 uses workspace sign-in
recovery. Permission loss or a missing member/calendar blocks further actions until
calendar refresh. Invite 404 errors can mean either unknown email or missing calendar,
so the message explains both without pretending to distinguish them. Errors preserve
invite input, and mutations are never retried automatically. Switching calendars or
closing sharing aborts requests and ignores late responses; an already-committed
server mutation may still persist and will be visible on the next member load.

To verify with a backend, sign in with two accounts once so both are known users.
As the owner, invite the other email, verify Pending, change its role, and confirm
or cancel revocation. Pending users should not see the calendar. As the recipient, open Invitations, accept, and verify access matches the offered role.
Also verify unknown email (404), duplicate invite (409), permission loss (403), and
expired authentication (401). Automated tests mock these HTTP responses; they do
not establish live backend connectivity.

## Calendar export (publishing groundwork)

After a selected calendar loads, choose **Export .ics** below the calendar to request
a one-time calendar file for the same range used by the occurrence view. Month
views include adjacent displayed days; the range also includes the existing
all-day/time-zone padding. **What's included?** shows the actual start and exclusive
end in your browser's time zone. Empty calendars can be exported too. Import the
downloaded file into a calendar app; future changes do not synchronize automatically.

The frontend requests
`GET /api/v1/calendars/{calendarId}/calendar.ics?start=...&end=...` with a bearer
authorization header, `Accept: text/calendar`, and `cache: no-store`. It uses the
configured API base and existing shared request/path/error handling. The shared
client's new `requestText` method requires an explicit response MIME type; normal
JSON requests retain their existing content-type checks. Unexpected HTML, JSON,
empty responses, or missing calendar envelope markers do not create a download.

The backend owns ICS serialization, Gregorian/Hijri projection, permissions, and
range validation. Its current exports cover stored one-time events and reject
unsupported/invalid conversions with 422. Backend errors preserve their HTTP status
and body; export feedback covers range errors, expired authentication, permission
loss, deleted calendars, conversion failures, and unavailable storage. Users can
retry transient failures explicitly; no export request is automatically retried.

Navigating to another range, switching calendars, refreshing events, or unmounting
the view cancels an in-progress export and ignores its late response. The download
uses a temporary Blob URL and a fixed date-based filename. Tokens never appear in
export URLs or filenames, and the Blob URL is revoked after the download starts.
A download confirmation means the browser was asked to save it, not that the file
was verified on disk.

ICS download is a one-way export. Read-only subscription links and two-way
CalDAV are separate features described below. Google Calendar API integration is
outside the selected MMFs. iPhone two-way CalDAV sync is confirmed;
Android/DAVx5 verification and the remaining device checks are pending.

Manual verification: with a running backend and a signed-in account, select an owned
or shared calendar, navigate to a known range, and export. Confirm the file imports
with the expected timed/all-day events and Unicode text in another calendar app.
Repeat with an empty range, then verify revoked access, token expiry, unsupported
conversion, and offline failures. Change range during a delayed export and confirm
no obsolete file is downloaded. Automated tests mock responses and the browser
download trigger; they do not verify live backend connectivity or external apps.

## Read-only calendar subscriptions

Calendar owners can create, list, and revoke subscription links from the calendar
workspace. Add a new link to a client using its calendar-by-URL feature. The
client controls the refresh schedule. Each refresh includes the calendar's
current active events, including edits and deletions.

The API returns the feed URL once, at creation. Anyone with the link can read
the calendar, so use HTTPS and treat the URL as a credential. Only the token
hash is stored in the database. Keep the URL out of access logs when deploying
the feed route. Revocation blocks future requests. Clients may retain previously
downloaded data.

These links are read-only iCalendar feeds, including saved recurring events.
Use the separate CalDAV connection below for client write-back.

## Two-way CalDAV setup

Choose **Connect a calendar app** in the workspace, then **Generate app password**.
Copy the server, username, and password into an Other/CalDAV account in Apple
Calendar, or into DAVx5 URL/username login on Android. Select the discovered
calendars in the mobile client. Each app password covers the user's owned and
accepted shared calendars, and viewers remain read-only. Use a separate password
for each device; revoke it from this panel to stop that device's future requests.
This does not remove calendar data already cached on the device.

Passwords are returned once and stay only in component memory while displayed.
Closing the panel hides the secret; subsequent lists do not retrieve it. A lost
password must be revoked and replaced. Browser bearer tokens never appear in
setup URLs or serve as CalDAV passwords. Loading, empty/error, expired-session,
duplicate-click, and cancellation states use the existing shared API client.

The backend CalDAV PR #28 and V8 migration must deploy first (after conversion PR #27's V7 migration). Calls use
`/api/v1/caldav-credentials`; the CalDAV server is `/caldav/` on the configured
backend origin. The backend or reverse proxy must serve `/caldav/**` and
`/.well-known/caldav` and preserve Authorization and WebDAV methods. Vite proxies
these routes locally, but phones require a reachable HTTPS server. The existing
ICS subscription links remain a separate read-only option.

Create/edit/delete synchronize in both directions when the mobile app refreshes.
Use the web UI for calendar creation and sharing. Recurrence follows Calfinity's
bounded rules; whole-series editing is supported, with individual-instance changes
and unbounded rules rejected. No Google provider setup is involved.

The testing document excludes external synchronization. Automated component tests
cover credential creation/revocation, one-time display, loading/authentication
failures, cancellation and duplicate submissions. Backend tests cover protocol
behavior. A teammate confirmed that iPhone changes sync to Calfinity and Calfinity
changes sync to the iPhone. Android/DAVx5 is still unverified. The remaining
device checklist covers detailed create/edit/delete results, recurring series,
viewer restrictions, and app-password revocation. Guides: https://support.apple.com/en-ie/guide/iphone/ipha0d932e96/26/ios/26
and https://manual.davx5.com/accounts_collections.html.

## Hijri and Malayalam event dates

The event editor's **Calendar system** selects Gregorian, Hijri (Umm al-Qura), or
Malayalam (Kollam). Non-Gregorian dates use explicit year/month/day inputs rather
than the browser's Gregorian date picker. Hijri month numbers start at Muharram;
Malayalam uses the current Kollam year with Chingam as month 1 and Karkidakam as
month 12. Malayalam inputs allow day 32. The backend validates actual month lengths,
supported years, and the configured variant; it does not approximate invalid dates.
Time4J's Malayali variant can differ from a printed Kerala almanac.

Start, optional exclusive end, and inclusive recurrence-until dates all use the
selected calendar. Changing calendar system clears those dates and selected
weekdays; it does not reinterpret them as equivalent dates. Clock times remain
local to the chosen IANA time zone. Editing loads the original source fields and
version, including non-Gregorian series. Switching an event's system explicitly
replaces its source dates after new dates are entered.

Daily and weekly intervals advance actual days/weeks. Selected weekdays use the
converted date's actual weekday (checked by the backend). Monthly rules advance
source months and keep the original day; months without that day are skipped,
not clamped. For example, a Hijri day-30 series does not drift to day 29 after a
short month. Counts include the first occurrence; until is inclusive; when both
are provided the earlier limit wins. Backend series limits and supported-calendar
ranges apply to the whole saved series. Whole-series editing/removal is supported;
individual-instance exceptions are not.

Preview sends exactly the same source calendar/dates/rule as saving, with the
existing optional-end adapter. It displays source occurrence dates next to their
Gregorian projection. Changing any draft field cancels and clears preview. Save
and preview errors preserve the draft and show backend field/rule validation.
Deploy [backend PR #29](https://github.com/bp4k/calfinity-backend/pull/29) before enabling these
recurrence controls in production; no new database migration is needed.

Tests cover non-Gregorian creation/editing, source-date payloads including Malayalam
day 32, source recurrence end dates, preview/save parity, source-system changes,
validation, and cancellation. Backend tests compare preview with persisted range
reads and cover month/year boundaries, short months, DST, limits, and exports.
Live PostgreSQL/Keycloak and specific non-Gregorian phone checks remain separate
from the confirmed general iPhone sync test. Non-Gregorian
recurring CalDAV resources expose explicit projected dates; date/metadata edits
from a phone are rejected. Edit these whole series through the web editor. Device
deletion still removes the whole series under the existing permissions.
