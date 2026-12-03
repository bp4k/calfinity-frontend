# Local development

This guide runs the whole Calfinity stack on your machine so you can use the
frontend against a real backend:

| Service               | Runs in              | Address               |
| --------------------- | -------------------- | --------------------- |
| Frontend (Vite)       | Node                 | http://localhost:5173 |
| Backend (Spring Boot) | Java (Maven wrapper) | http://localhost:8080 |
| Keycloak (login)      | Docker               | http://localhost:8084 |
| PostgreSQL            | Docker               | `localhost:5432`      |

Open the app at **http://localhost:5173**. The Vite dev server forwards `/api`,
`/oauth2/`, and `/login/oauth2/` to the backend, so the browser only talks to
port 5173.

Docker publishes Keycloak and PostgreSQL on `127.0.0.1` only. All credentials
below are for local development only.

## Prerequisites

- **Docker** with a running daemon. If `docker info` says _permission denied_,
  either use `sudo docker …` or add yourself to the `docker` group
  (`sudo usermod -aG docker $USER`, then log out and back in). Membership in
  that group is equivalent to root access.
- **Java 21** or newer as `java`; the backend uses its own Maven wrapper.
- **Node.js 22** (see `.nvmrc`) and npm.
- `curl` and `python3`, which the script uses to configure Keycloak.
- A clone of [calfinity-backend](https://github.com/bp4k/calfinity-backend).
  Cloning it next to this repo (`../calfinity-backend`) makes it the default.

## Quick start: `LOCAL_RUN.sh`

```sh
./LOCAL_RUN.sh run      # start everything
./LOCAL_RUN.sh status   # what is running
./LOCAL_RUN.sh stop     # stop backend, frontend, and containers (data is kept)
./LOCAL_RUN.sh clean    # stop, then delete the containers and their data
```

`run` is safe to repeat. It skips anything that is already running. It:

1. Checks for Java 21+, Node, and Docker access. If Docker needs sudo, it asks
   before using `sudo docker`.
2. Asks for the backend repo location and remembers your answer. Set
   `CALFINITY_BACKEND=/path/to/calfinity-backend` to skip the prompt.
3. Creates or starts the `calfinity-postgres` and `calfinity-keycloak`
   containers and waits until they are ready.
4. Creates the Keycloak realm, backend client, and test users if they are
   missing.
5. Writes the backend's environment to `.local-run/backend.env`. It does not
   modify the backend repo.
6. Starts the backend, then the frontend (running `npm ci` first if needed),
   and waits for each to respond.

The first backend start downloads Maven dependencies and can take a few
minutes. Logs are in `.local-run/backend.log` and `.local-run/frontend.log`.

`clean` asks for confirmation because it deletes all local calendars, events,
and Keycloak users. Use `./LOCAL_RUN.sh clean --yes` to skip the prompt. The
next `run` recreates everything from scratch.

### Test accounts

| Username | Email            | Password   |
| -------- | ---------------- | ---------- |
| `alex`   | alex@example.com | `password` |
| `sam`    | sam@example.com  | `password` |

The Keycloak admin console is at http://localhost:8084/admin (`admin` / `admin`).

A person can be invited to a calendar only after they have signed in to
Calfinity once. Sign in as Sam before inviting `sam@example.com`.

## Manual setup

These are the steps the script automates, if you prefer to run them yourself.

### 1. Start PostgreSQL and Keycloak

```sh
docker run -d --name calfinity-postgres \
  -p 127.0.0.1:5432:5432 \
  -e POSTGRES_DB=calfinity -e POSTGRES_USER=calfinity -e POSTGRES_PASSWORD=calfinity \
  -v calfinity-pgdata:/var/lib/postgresql/data \
  postgres:17

docker run -d --name calfinity-keycloak \
  -p 127.0.0.1:8084:8080 \
  -e KC_BOOTSTRAP_ADMIN_USERNAME=admin -e KC_BOOTSTRAP_ADMIN_PASSWORD=admin \
  -v calfinity-kcdata:/opt/keycloak/data \
  quay.io/keycloak/keycloak:26.7.4 start-dev
```

After a reboot, run `docker start calfinity-postgres calfinity-keycloak`.

### 2. Configure Keycloak

In the admin console (http://localhost:8084/admin, `admin` / `admin`):

1. **Create realm** named `calfinity`.
2. Keep normal realm token lifetimes. The frontend can refresh access tokens and
   restore the saved session after reload; the backend client must be allowed to
   use refresh tokens. Longer access-token lifetimes are not required.
3. **Clients → Create client**: client ID `calfinity-backend`, type OpenID
   Connect. Turn on _Client authentication_ and keep _Standard flow_ on.
   - Valid redirect URIs: `http://localhost:8080/login/oauth2/code/*` and
     `http://localhost:5173/login/oauth2/code/*`
   - Web origins: `http://localhost:5173`
4. Copy the secret from the client's **Credentials** tab.
5. **Users → Add user**: set a username, email (mark it verified), and first
   and last names. On the **Credentials** tab, set a password with _Temporary_
   off.

### 3. Run the backend

Create `.env` in the backend repo (it is gitignored there):

```sh
DATABASE_URL=jdbc:postgresql://localhost:5432/calfinity
DATABASE_USERNAME=calfinity
DATABASE_PASSWORD=calfinity
IDP_URI=http://localhost:8084/realms/calfinity
IDP_CLIENT_ID=calfinity-backend
IDP_CLIENT_SECRET='REPLACE_WITH_YOUR_LOCAL_CLIENT_SECRET'
VALID_REDIRECTS=http://localhost:5173/auth/callback
```

Then start it:

```sh
cd ../calfinity-backend
set -a && . ./.env && set +a
./mvnw spring-boot:run
```

Flyway creates the database schema on the first start.

### 4. Run the frontend

```sh
npm ci
npm run dev -- --port 5173 --strictPort
```

The port must stay 5173 because the backend only redirects to the exact URL in
`VALID_REDIRECTS`. No frontend `.env.local` is needed: the API base defaults
to `/api/v1`, and the dev proxy targets `http://localhost:8080`.

## Project 2 browser tests

The Selenium suite runs BB-01 through BB-06 and BB-18 in headless Chrome
against PostgreSQL and the local Keycloak realm. Use a dedicated local test
stack. The tests create and remove their own calendars for the script's
`alex` fixture account. GitHub Actions runs the same suite on a fresh stack.

```sh
python3 -m pip install -r tests/system/requirements.txt
npm ci
VITE_API_BASE_URL=/api/v1 npm run build
CALFINITY_FRONTEND_MODE=preview ./LOCAL_RUN.sh run
set -a
source .local-run/backend.env
set +a
python3 -m unittest discover -s tests/system -v
```

## Troubleshooting

- **`permission denied` on the Docker socket**: use `sudo docker`, or join the
  `docker` group (see Prerequisites).
- **`Port 8080/5173 is already in use`**: another backend or dev server is
  running. Stop it, or run `./LOCAL_RUN.sh stop`.
- **Keycloak shows _Invalid parameter: redirect_uri_**: the client's redirect
  URIs are missing `http://localhost:8080/login/oauth2/code/*`.
- **"Login could not be completed" after signing in**: sign-in must start from
  the app's button in the same tab, and `VALID_REDIRECTS` must be exactly
  `http://localhost:5173/auth/callback`.
- **"Your session has expired" every few minutes**: check the refresh grant and
  backend client secret, then sign in again. Do not extend token lifetimes just to
  hide a refresh failure.
- **Backend fails with `401` from Keycloak or `invalid_client`**: the client
  secret changed, for example after a Keycloak reset. Update
  `IDP_CLIENT_SECRET`. The script refreshes it on every `run`.
- **Backend fails with a Flyway or schema validation error**: the database is
  from an older backend version. Run `./LOCAL_RUN.sh clean` to start fresh.
- **An invited user cannot see the calendar**: invitations start as _pending_
  and grant no access until accepted.
