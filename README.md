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

Open the URL printed in the terminal. The starter page runs without the backend.
Use npm and commit `package-lock.json` when dependencies change.

## Commands

| Command                | Purpose                           |
| ---------------------- | --------------------------------- |
| `npm run dev`          | Start the development server      |
| `npm run build`        | Type-check and build into `dist/` |
| `npm run preview`      | Preview the production build      |
| `npm test`             | Run API client tests              |
| `npm run lint`         | Run ESLint                        |
| `npm run typecheck`    | Check TypeScript                  |
| `npm run format`       | Format files with Prettier        |
| `npm run format:check` | Check formatting                  |

## Environment

Copy `.env.example` to `.env.local` for local configuration. The API client defaults
to `/api/v1`, matching the backend's versioned endpoints. During `npm run dev`,
Vite forwards `/api` requests to `API_PROXY_TARGET` (default `http://localhost:8080`)
without rewriting the path. The backend must be running for API calls to succeed.
The placeholder page still makes no API requests.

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
refresh tokens, or retry requests. The Keycloak example variables are reserved for
future authentication integration and are currently unused.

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
login and OAuth callback routes when authentication integration is added.

Variables prefixed with `VITE_` are visible in the browser. Never put secrets in them.

## Source structure

- `src/App.tsx`: Starter page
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

The initial scaffold contains a calendar placeholder. Authentication, the calendar UI,
event management, sharing, recurrence, calendar conversion, and synchronization will
be implemented in subsequent PRs.
