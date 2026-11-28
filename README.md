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
| `npm run lint`         | Run ESLint                        |
| `npm run typecheck`    | Check TypeScript                  |
| `npm run format`       | Format files with Prettier        |
| `npm run format:check` | Check formatting                  |

## Environment

`.env.example` documents the proposed API base path. When API integration is added,
copy it to `.env.local` and read `VITE_API_BASE_URL` through Vite's environment API.
The starter page does not make API requests, and no development proxy is configured yet.
Agree on the backend port, API prefix, and authentication flow before connecting it.
Production hosting will also need API routing configuration.

Variables prefixed with `VITE_` are visible in the browser. Never put secrets in them.

## Source structure

- `src/App.tsx`: Starter page
- `src/main.tsx`: React entry point
- `src/index.css`: Global styles
- `src/app/`: Future app configuration and routing
- `src/components/`: Shared UI
- `src/pages/`: Page components
- `src/lib/`: Shared utilities and future API client
- `src/styles/`: Shared styles

Reserved folders contain `.gitkeep` files so Git preserves them.

## Before opening a pull request

```bash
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
