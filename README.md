# Calfinity Frontend

React and TypeScript frontend for Calfinity, a calendar application for personal and shared calendars, recurring events, and non-Gregorian calendar support.

Backend: https://github.com/bp4k/calfinity-backend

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
Pass an access token per request; the client does not store tokens, perform login,
refresh tokens, or retry requests. The Keycloak example variables are unused: authentication is owned by the backend.

### Event API client

`createEventApi(api, getAccessToken)` adds typed `getEvents(calendarId)`,
`createEvent(request)`, `updateEvent(eventId, request)`, and `deleteEvent(eventId)`
methods. Supply the authentication context's asynchronous token getter; it is
called for every request so refreshed tokens are used without storing them here.
The client uses `VITE_API_BASE_URL` through the shared `api` instance.

Event paths are relative to that base: `calendars/{calendarId}/events` for event
definitions, and `events` / `events/{eventId}` for mutations. The event endpoints
will be added in subsequent backend PRs; this client does not make the placeholder
page interactive. Updates include the event's `version` for concurrency checks.
Source dates remain calendar-system fields, including date-only all-day values;
the client does not convert them to JavaScript dates or expand recurrence.

Every method accepts an optional `{ signal }` for cancellation. HTTP failures
preserve the shared `ApiError.status` and `body`, including validation field errors
when returned by the backend. Authentication, network, and cancellation failures
propagate without retrying mutations. DTO types describe the task-sheet contract;
they do not validate responses at runtime.

For production, either configure hosting to forward `/api/*` to the backend, or
set `VITE_API_BASE_URL=https://your-backend.example.com/api/v1` **at build time**.
An absolute backend URL requires backend CORS to allow the frontend origin.
`npm start` serves static files only; the Vite development proxy does not run on
Cloud Run or with `npm run preview`. Production proxying must also preserve backend
login and OAuth callback routes.

Variables prefixed with `VITE_` are visible in the browser. Never put secrets in them.

## Source structure

- `src/App.tsx`: Login and profile loading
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

Before adding deployment, confirm the hosting provider, target cloud project,
deployment credentials, production API URL and routing, and authentication settings
with the team. Location Lens uses Google App Engine, but Calfinity's hosting has
not been confirmed. No deployment workflow is configured yet.

## Next work

Login/callback handling and profile loading are implemented. The calendar UI,
event management, sharing, recurrence, calendar conversion, and synchronization will
be implemented in subsequent PRs.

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

The current backend returns `access_token`, `token_type`, and `expires_in` in the
callback query. Before rendering, the app removes that URL from history and accepts
a callback only after login was initiated in the same tab. A no-referrer policy
reduces URL disclosure. Credentials still reach the hosting server in the initial
callback URL; configure request logs accordingly. A future backend code-exchange
flow would avoid putting bearer tokens in callback URLs.

The access token stays in memory for the current page only; reloading requires
sign-in again. Only the pending-login marker is stored in sessionStorage. Profile
loading uses `/api/v1/me` and shows loading and failure states. Session persistence,
expiry handling, refresh, retry controls, sign-out, and an authenticated workspace
shell are deferred to later PRs.
