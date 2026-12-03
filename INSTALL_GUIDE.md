# Install Guide - Calfinity Frontend

Commands below use Bash (Git Bash on Windows, or a Linux/macOS terminal). Java and
Docker are needed for the full stack, not for viewing the frontend welcome page.

## Prerequisites

- Git, Node.js **22**, npm, and a modern web browser.
- For the full app: Java **21**, Docker with a running daemon, Bash, curl, Python 3,
  and the backend checkout. The backend includes its Maven wrapper.
- For the Selenium system suite: Python **3.12**, Chrome, and the dependencies in
  `tests/system/requirements.txt`.
- For deployment: Google Cloud CLI and access to the team's GCP project.
- Hardware: a 64-bit machine capable of running these tools. There is no measured
  minimum hardware specification. For the Docker-based full stack, allow roughly
  8 GB RAM and 10 GB free disk for images, build output, and dependency caches.
  Keep local ports 5173, 8080, 8084, and 5432 available.

## Dependencies

`npm ci` installs the locked React, React DOM, Fluent UI, React Big Calendar,
date-fns, icon, Vite, TypeScript, test, lint, and formatting dependencies. No global
Vite installation is required. Login and calendar actions require the Spring Boot
backend, PostgreSQL, and Keycloak. Cloud hosting uses Cloud Run; the backend uses
Cloud SQL for PostgreSQL. Optional mobile clients are Apple Calendar and DAVx5.

## Download

```bash
git clone https://github.com/bp4k/calfinity-frontend.git
git clone https://github.com/bp4k/calfinity-backend.git
cd calfinity-frontend
npm ci
```

Keep the checkouts next to each other. The frontend repo is private, so cloning
requires a GitHub account with access; authenticate with GitHub CLI or SSH without
putting a token in the clone URL.

## Build

```bash
npm run build
```

This type-checks the app and generates `dist/`. It is generated output and should
not be committed. To build against a different backend, set its **public** API
base before building:

```bash
VITE_API_BASE_URL=https://YOUR-BACKEND.run.app/api/v1 npm run build
```

The tracked `.env.production` defaults to the team's live backend. Vite settings
are embedded at build time; changing a runtime variable cannot rewrite an existing
bundle.

## Installation and configuration

For local development:

```bash
cp .env.example .env.local
```

| Variable            | Local value / purpose                                                                                        |
| ------------------- | ------------------------------------------------------------------------------------------------------------ |
| `VITE_API_BASE_URL` | `/api/v1`; the dev server proxies API calls. For production, use the backend's absolute HTTPS `/api/v1` URL. |
| `API_PROXY_TARGET`  | `http://localhost:8080`; development proxy target only.                                                      |
| `VITE_KEYCLOAK_*`   | Legacy example settings; unused. Authentication is configured by the backend.                                |

The backend needs database and identity-provider settings; follow its
[Install Guide](https://github.com/bp4k/calfinity-backend/blob/main/INSTALL_GUIDE.md).
For local login, its `VALID_REDIRECTS` must include exactly
`http://localhost:5173/auth/callback`. Keycloak must also allow the backend's OAuth
callback, normally `http://localhost:8080/login/oauth2/code/common-idp` (the local
proxy callback may use port 5173).

`node_modules/` and `dist/` are generated. `LOCAL_RUN.sh` creates the ignored
`.local-run/` directory for configuration, generated backend credentials, PIDs,
and logs. Docker stores local database/Keycloak data in named volumes. No manual
creation of these directories is required.

### Secrets

Never commit API keys, passwords, refresh tokens, app passwords, service-account
JSON, or credential-bearing links. Keep local values in ignored `.env.local` or
`.local-run/` files, and use environment variables or Google Secret Manager for
backend production credentials. **Every `VITE_` value is public in the browser**;
only public URLs and identifiers belong there. The frontend does not need a GCP
service-account key. Use `gcloud auth login` or workload identity for deployment,
and keep generated configuration and logs out of commits and screenshots.

## Run locally

Frontend only (backend actions will fail until the backend is available):

```bash
npm run dev -- --port 5173 --strictPort
```

Open http://localhost:5173. For the full local stack, use the existing helper:

```bash
./LOCAL_RUN.sh run
./LOCAL_RUN.sh status
```

The helper starts PostgreSQL and Keycloak in Docker and starts the backend and
frontend. See [LOCALDEV.md](LOCALDEV.md) for manual setup and local-only test
accounts. Use `./LOCAL_RUN.sh stop` to stop services while retaining data. The
helper's `clean` command deletes local data; it is not a routine troubleshooting
step.

For a standalone production-build preview, `npm run preview -- --port 5173`
serves `dist/`. For the local full stack, build with `VITE_API_BASE_URL=/api/v1`
and use the helper's preview mode described in LOCALDEV.md. Vite preview inherits
the configured proxy; the production static server (`npm start`) does not.

## Tests

```bash
npm test
npm run lint
npm run typecheck
npm run format:check
```

For the real-stack browser cases, follow
[Project 2 browser tests](LOCALDEV.md#project-2-browser-tests). Use an isolated local
database: the suite prepares test users/calendars and is not intended for production.
iPhone two-way CalDAV sync is confirmed by a teammate. **Android/DAVx5 and the
remaining device checks are pending**; record detailed results in the
[Release Notes](RELEASE_NOTES.md#pending-device-verification---fill-in-before-final-release).

## GCP deployment

Live app: https://calfinity-frontend-760370691478.us-east1.run.app

The repo's GitHub Actions workflows validate the app and run tests. They do not
perform a Cloud Run deployment. An authorized maintainer can deploy source using
Google Cloud Build/buildpacks, which run `gcp-build` and serve `dist/` with `npm start`:

```bash
gcloud auth login
export GCP_PROJECT_ID=YOUR_PROJECT_ID
gcloud run deploy calfinity-frontend \
  --source . --project "$GCP_PROJECT_ID" --region us-east1 \
  --set-build-env-vars=VITE_API_BASE_URL=https://YOUR-BACKEND.run.app/api/v1 \
  --allow-unauthenticated
```

Use the team's actual backend URL. Cloud Run supplies `PORT`; the Linux runtime
start script serves the SPA with fallback routing, including `/auth/callback`.
The backend, database, Keycloak, allowed redirect URLs, and HTTPS routing must be
ready first. The frontend makes direct calls to the backend's public URL; no
production Vite proxy exists. Verify sign-in, event CRUD, sharing, and sign-out
after deployment. The GCP project must have Cloud Run, Cloud Build, and Artifact
Registry configured with appropriate build/deploy permissions.

Reference: [Google Cloud source deployment flags](https://docs.cloud.google.com/sdk/gcloud/reference/run/deploy).

## Troubleshooting

| Problem                                  | What to check                                                                                                                                             |
| ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Clone fails                              | Confirm GitHub access to the private frontend repo; authenticate without embedding a token in a URL.                                                      |
| `npm ci` or build fails                  | Use Node 22 and the committed lockfile. Retry a temporary registry/network failure. Do not regenerate the lockfile just to bypass CI.                     |
| Blank API results / HTML instead of JSON | Confirm the backend is running. Check the dev proxy locally or the build-time absolute API URL in production. Rebuild after changing `VITE_API_BASE_URL`. |
| Login rejects `redirect_uri`             | Match the Keycloak OAuth callback and backend `VALID_REDIRECTS` exactly; keep the dev server on port 5173.                                                |
| Session expires or refresh fails         | Check Keycloak availability and the backend client secret; sign in again if the refresh grant was revoked. Do not publish tokens while diagnosing it.     |
| Port already in use                      | Stop the other local service or choose matching proxy/callback settings.                                                                                  |
| Invited person sees no calendar          | They must first sign in once to be known by email, then accept the pending invitation.                                                                    |
| Phone cannot connect                     | Use the backend HTTPS CalDAV URL and generated app credentials, not the frontend URL or Keycloak password. See the pending device checklist.              |
| Report link is 404                       | Merge the backend documentation PR and enable Pages from `main` / `docs`, then wait for the Pages build.                                                  |
