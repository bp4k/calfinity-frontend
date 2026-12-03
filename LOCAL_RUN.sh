#!/usr/bin/env bash
# Run the full Calfinity stack locally: PostgreSQL + Keycloak (Docker),
# the Spring Boot backend, and the Vite frontend. See LOCALDEV.md.
#
#   ./LOCAL_RUN.sh run      Start everything (idempotent)
#   ./LOCAL_RUN.sh stop     Stop backend, frontend, and containers (keeps data)
#   ./LOCAL_RUN.sh clean    Stop, then delete containers and their data volumes
#   ./LOCAL_RUN.sh status   Show what is running
set -euo pipefail

FRONTEND_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
STATE_DIR="$FRONTEND_DIR/.local-run"
CONFIG_FILE="$STATE_DIR/config"
BACKEND_ENV="$STATE_DIR/backend.env"

PG_CONTAINER=calfinity-postgres
PG_VOLUME=calfinity-pgdata
PG_IMAGE=postgres:17
PG_PORT=5432
KC_CONTAINER=calfinity-keycloak
KC_VOLUME=calfinity-kcdata
KC_IMAGE=quay.io/keycloak/keycloak:26.7.4
KC_PORT=8084
KC_URL="http://localhost:$KC_PORT"
KC_REALM=calfinity
KC_CLIENT=calfinity-backend
BACKEND_PORT=8080
FRONTEND_PORT=5173
TEST_PASSWORD=password
# username:first:last — both are created so sharing can be tested.
TEST_USERS=("alex:Alex:Lee" "sam:Sam:Rivera")

DOCKER=()

# ---------- output helpers ----------
if [[ -t 1 ]]; then
  BOLD=$'\e[1m' DIM=$'\e[2m' RED=$'\e[31m' GREEN=$'\e[32m' YELLOW=$'\e[33m' RESET=$'\e[0m'
else
  BOLD='' DIM='' RED='' GREEN='' YELLOW='' RESET=''
fi
step() { printf '%s==>%s %s\n' "$BOLD" "$RESET" "$*"; }
ok() { printf '    %s✔%s %s\n' "$GREEN" "$RESET" "$*"; }
warn() { printf '    %s!%s %s\n' "$YELLOW" "$RESET" "$*" >&2; }
die() {
  printf '%sError:%s %s\n' "$RED" "$RESET" "$*" >&2
  exit 1
}
confirm() {
  local reply
  [[ -t 0 ]] || return 1
  read -rp "$1 [y/N] " reply
  [[ "$reply" =~ ^[Yy]$ ]]
}

port_in_use() { (: <"/dev/tcp/127.0.0.1/$1") 2>/dev/null; }
http_code() { curl -s -o /dev/null -w '%{http_code}' --max-time 5 "$1" || true; }
json_get() { python3 -c 'import sys,json; d=json.load(sys.stdin); print(eval("d"+sys.argv[1]))' "$1"; }

# ---------- prerequisites ----------
check_tools() {
  step "Checking prerequisites"
  local missing=()
  for tool in curl python3 node npm java docker; do
    command -v "$tool" >/dev/null 2>&1 || missing+=("$tool")
  done
  ((${#missing[@]} == 0)) || die "Missing required tools: ${missing[*]}. See LOCALDEV.md."
  local java_major
  java_major=$(java -version 2>&1 | sed -nE '1s/.*version "([0-9]+).*/\1/p')
  [[ -n "$java_major" && "$java_major" -ge 21 ]] ||
    die "The backend needs Java 21+, but 'java' is version ${java_major:-unknown}. Set JAVA_HOME / PATH to a JDK 21."
  ok "Java $java_major"
  local node_major
  node_major=$(node -v | sed -E 's/^v([0-9]+).*/\1/')
  [[ "$node_major" == "$(cat "$FRONTEND_DIR/.nvmrc" 2>/dev/null || echo 22)" ]] ||
    warn "Node $(node -v) found; the project targets Node $(cat "$FRONTEND_DIR/.nvmrc"). Continuing anyway."
  ok "Node $(node -v)"
}

check_docker() {
  step "Checking Docker access"
  command -v docker >/dev/null 2>&1 || die "Docker is not installed. See LOCALDEV.md."
  local output
  if output=$(docker info 2>&1); then
    DOCKER=(docker)
    ok "Docker is reachable as $(id -un)"
    return
  fi
  if grep -qi 'permission denied' <<<"$output"; then
    if command -v sudo >/dev/null 2>&1 && sudo -n docker info >/dev/null 2>&1; then
      DOCKER=(sudo docker)
    elif confirm "    Your user cannot use the Docker socket. Run Docker commands with sudo?"; then
      sudo docker info >/dev/null || die "sudo docker failed."
      DOCKER=(sudo docker)
    else
      die "Your user cannot access Docker. Either re-run interactively and allow sudo, or add yourself
       to the docker group (root-equivalent access):
         sudo usermod -aG docker \$USER    # then log out and back in"
    fi
    ok "Using sudo for Docker"
  elif grep -qiE 'cannot connect|is the docker daemon running' <<<"$output"; then
    die "The Docker daemon is not running. Start it (e.g. 'sudo systemctl start docker' or open Docker Desktop)."
  else
    die "docker info failed:
$output"
  fi
}

# ---------- backend location ----------
valid_backend() { [[ -f "$1/mvnw" && -f "$1/pom.xml" ]]; }

resolve_backend() {
  mkdir -p "$STATE_DIR"
  local saved='' default
  [[ -f "$CONFIG_FILE" ]] && saved=$(sed -n 's/^BACKEND_DIR=//p' "$CONFIG_FILE")
  default=${CALFINITY_BACKEND:-${saved:-$(cd "$FRONTEND_DIR/.." && pwd)/calfinity-backend}}
  BACKEND_DIR=$default
  if [[ -t 0 && -z "${CALFINITY_BACKEND:-}" ]]; then
    local answer
    read -rp "Backend repo location [$default]: " answer
    BACKEND_DIR=${answer:-$default}
  fi
  BACKEND_DIR=${BACKEND_DIR/#\~/$HOME}
  valid_backend "$BACKEND_DIR" ||
    die "'$BACKEND_DIR' does not look like the calfinity-backend repo (no mvnw/pom.xml)."
  BACKEND_DIR=$(cd "$BACKEND_DIR" && pwd)
  printf 'BACKEND_DIR=%s\n' "$BACKEND_DIR" >"$CONFIG_FILE"
  ok "Backend: $BACKEND_DIR"
}

# ---------- containers ----------
container_state() {
  local state
  if state=$("${DOCKER[@]}" container inspect -f '{{.State.Status}}' "$1" 2>/dev/null); then
    printf '%s\n' "$state"
  else
    echo missing
  fi
}

ensure_container() {
  local name=$1
  shift
  case "$(container_state "$name")" in
    running) ok "$name already running" ;;
    missing)
      "${DOCKER[@]}" run -d --name "$name" "$@" >/dev/null
      ok "$name created"
      ;;
    *)
      "${DOCKER[@]}" start "$name" >/dev/null
      ok "$name started"
      ;;
  esac
}

start_containers() {
  step "Starting PostgreSQL and Keycloak"
  ensure_container "$PG_CONTAINER" \
    -p "127.0.0.1:$PG_PORT:5432" \
    -e POSTGRES_DB=calfinity -e POSTGRES_USER=calfinity -e POSTGRES_PASSWORD=calfinity \
    -v "$PG_VOLUME:/var/lib/postgresql/data" "$PG_IMAGE"
  ensure_container "$KC_CONTAINER" \
    -p "127.0.0.1:$KC_PORT:8080" \
    -e KC_BOOTSTRAP_ADMIN_USERNAME=admin -e KC_BOOTSTRAP_ADMIN_PASSWORD=admin \
    -v "$KC_VOLUME:/opt/keycloak/data" "$KC_IMAGE" start-dev

  local i
  for ((i = 0; i < 60; i++)); do
    "${DOCKER[@]}" exec "$PG_CONTAINER" pg_isready -U calfinity -d calfinity >/dev/null 2>&1 && break
    sleep 1
  done
  ((i < 60)) || die "PostgreSQL did not become ready. Check: ${DOCKER[*]} logs $PG_CONTAINER"
  ok "PostgreSQL ready on 127.0.0.1:$PG_PORT"
  for ((i = 0; i < 120; i++)); do
    [[ "$(http_code "$KC_URL/realms/master/.well-known/openid-configuration")" == 200 ]] && break
    sleep 1
  done
  ((i < 120)) || die "Keycloak did not become ready. Check: ${DOCKER[*]} logs $KC_CONTAINER"
  ok "Keycloak ready on $KC_URL"
}

# ---------- Keycloak realm/client/users (idempotent) ----------
kc_admin_token() {
  curl -sf -d client_id=admin-cli -d username=admin -d password=admin -d grant_type=password \
    "$KC_URL/realms/master/protocol/openid-connect/token" | json_get '["access_token"]'
}

configure_keycloak() {
  step "Configuring Keycloak realm '$KC_REALM'"
  local token
  token=$(kc_admin_token) || die "Could not log in to the Keycloak admin API as admin/admin."
  local auth=(-H "Authorization: Bearer $token" -H "Content-Type: application/json")
  local admin="$KC_URL/admin/realms"

  if [[ "$(curl -s -o /dev/null -w '%{http_code}' "${auth[@]}" "$admin/$KC_REALM")" != 200 ]]; then
    curl -sf "${auth[@]}" -X POST "$admin" -d "{\"realm\":\"$KC_REALM\",\"enabled\":true}"
    ok "Realm created"
  else
    ok "Realm exists"
  fi
  # The frontend keeps tokens in memory without refresh; 8h avoids re-login every 5 minutes.
  curl -sf "${auth[@]}" -X PUT "$admin/$KC_REALM" \
    -d '{"accessTokenLifespan":28800,"ssoSessionIdleTimeout":28800,"ssoSessionMaxLifespan":86400}'

  local client_id
  client_id=$(curl -sf "${auth[@]}" "$admin/$KC_REALM/clients?clientId=$KC_CLIENT" |
    python3 -c 'import sys,json; c=json.load(sys.stdin); print(c[0]["id"] if c else "")')
  if [[ -z "$client_id" ]]; then
    curl -sf "${auth[@]}" -X POST "$admin/$KC_REALM/clients" -d "{
      \"clientId\":\"$KC_CLIENT\",\"enabled\":true,\"protocol\":\"openid-connect\",
      \"publicClient\":false,\"clientAuthenticatorType\":\"client-secret\",
      \"standardFlowEnabled\":true,\"directAccessGrantsEnabled\":true,
      \"redirectUris\":[\"http://localhost:$BACKEND_PORT/login/oauth2/code/*\",\"http://localhost:$FRONTEND_PORT/login/oauth2/code/*\"],
      \"webOrigins\":[\"http://localhost:$FRONTEND_PORT\",\"http://localhost:$BACKEND_PORT\"]}"
    client_id=$(curl -sf "${auth[@]}" "$admin/$KC_REALM/clients?clientId=$KC_CLIENT" | json_get '[0]["id"]')
    ok "Client '$KC_CLIENT' created"
  else
    ok "Client '$KC_CLIENT' exists"
  fi
  CLIENT_SECRET=$(curl -sf "${auth[@]}" "$admin/$KC_REALM/clients/$client_id/client-secret" | json_get '["value"]')

  local entry username first last
  for entry in "${TEST_USERS[@]}"; do
    IFS=: read -r username first last <<<"$entry"
    if [[ "$(curl -sf "${auth[@]}" "$admin/$KC_REALM/users?username=$username&exact=true")" == "[]" ]]; then
      curl -sf "${auth[@]}" -X POST "$admin/$KC_REALM/users" -d "{
        \"username\":\"$username\",\"email\":\"$username@example.com\",\"emailVerified\":true,
        \"firstName\":\"$first\",\"lastName\":\"$last\",\"enabled\":true,
        \"credentials\":[{\"type\":\"password\",\"value\":\"$TEST_PASSWORD\",\"temporary\":false}]}"
      ok "User $username created (password: $TEST_PASSWORD)"
    else
      ok "User $username exists"
    fi
  done
}

write_backend_env() {
  umask 077
  cat >"$BACKEND_ENV" <<EOF
DATABASE_URL=jdbc:postgresql://localhost:$PG_PORT/calfinity
DATABASE_USERNAME=calfinity
DATABASE_PASSWORD=calfinity
IDP_URI=$KC_URL/realms/$KC_REALM
IDP_CLIENT_ID=$KC_CLIENT
IDP_CLIENT_SECRET=$CLIENT_SECRET
VALID_REDIRECTS=http://localhost:$FRONTEND_PORT/auth/callback
PORT=$BACKEND_PORT
EOF
  umask 022
}

# ---------- app processes ----------
pid_file() { echo "$STATE_DIR/$1.pid"; }
log_file() { echo "$STATE_DIR/$1.log"; }
is_running() {
  local pid
  [[ -f "$(pid_file "$1")" ]] || return 1
  pid=$(cat "$(pid_file "$1")")
  kill -0 "$pid" 2>/dev/null
}

# Starts a command in its own process group so stop can terminate its child JVM/node processes too.
launch() {
  local name=$1 dir=$2
  shift 2
  set -m
  (cd "$dir" && exec nohup "$@" >"$(log_file "$name")" 2>&1) &
  echo $! >"$(pid_file "$name")"
  set +m
}

wait_for() {
  local name=$1 url=$2 expect=$3 seconds=$4 i code
  for ((i = 0; i < seconds; i++)); do
    code=$(http_code "$url")
    [[ "$code" =~ $expect ]] && return 0
    is_running "$name" || break
    sleep 1
  done
  printf '\n%s--- last lines of %s ---%s\n' "$DIM" "$(log_file "$name")" "$RESET" >&2
  tail -n 30 "$(log_file "$name")" >&2 || true
  die "$name did not start. Full log: $(log_file "$name")"
}

start_backend() {
  step "Starting backend on :$BACKEND_PORT"
  if is_running backend; then
    ok "Already running (pid $(cat "$(pid_file backend)"))"
    return
  fi
  port_in_use "$BACKEND_PORT" && die "Port $BACKEND_PORT is already in use by another process."
  launch backend "$BACKEND_DIR" bash -c "set -a; . '$BACKEND_ENV'; set +a; exec ./mvnw spring-boot:run"
  printf '    %swaiting (the first run downloads Maven dependencies)…%s\n' "$DIM" "$RESET"
  # /api/v1/me answers 401 without a token once the app is up.
  wait_for backend "http://localhost:$BACKEND_PORT/api/v1/me" '^(200|401)$' 600
  ok "Backend ready — log: $(log_file backend)"
}

start_frontend() {
  step "Starting frontend on :$FRONTEND_PORT"
  if is_running frontend; then
    ok "Already running (pid $(cat "$(pid_file frontend)"))"
    return
  fi
  port_in_use "$FRONTEND_PORT" && die "Port $FRONTEND_PORT is already in use by another process."
  if [[ ! -d "$FRONTEND_DIR/node_modules" ]]; then
    printf '    %sinstalling npm dependencies…%s\n' "$DIM" "$RESET"
    (cd "$FRONTEND_DIR" && npm ci --no-audit --no-fund >/dev/null)
  fi
  if [[ "${CALFINITY_FRONTEND_MODE:-dev}" == preview ]]; then
    launch frontend "$FRONTEND_DIR" npx vite preview --port "$FRONTEND_PORT" --strictPort
  else
    launch frontend "$FRONTEND_DIR" npx vite --port "$FRONTEND_PORT" --strictPort
  fi
  wait_for frontend "http://localhost:$FRONTEND_PORT/" '^200$' 60
  ok "Frontend ready — log: $(log_file frontend)"
}

stop_process() {
  local name=$1 pid i
  if ! is_running "$name"; then
    rm -f "$(pid_file "$name")"
    ok "$name not running"
    return
  fi
  pid=$(cat "$(pid_file "$name")")
  kill -TERM -- "-$pid" 2>/dev/null || kill -TERM "$pid" 2>/dev/null || true
  for ((i = 0; i < 20; i++)); do
    kill -0 "$pid" 2>/dev/null || break
    sleep 0.5
  done
  kill -0 "$pid" 2>/dev/null && kill -KILL -- "-$pid" 2>/dev/null || true
  rm -f "$(pid_file "$name")"
  ok "$name stopped"
}

# ---------- actions ----------
cmd_run() {
  check_tools
  check_docker
  resolve_backend
  start_containers
  configure_keycloak
  write_backend_env
  start_backend
  start_frontend
  cat <<EOF

${GREEN}${BOLD}Calfinity is running.${RESET}
  App:        http://localhost:$FRONTEND_PORT   (sign in as alex or sam, password: $TEST_PASSWORD)
  Backend:    http://localhost:$BACKEND_PORT
  Keycloak:   $KC_URL/admin   (admin / admin)
  Logs:       $STATE_DIR/{backend,frontend}.log
Stop with ./LOCAL_RUN.sh stop
EOF
}

cmd_stop() {
  step "Stopping app processes"
  stop_process frontend
  stop_process backend
  step "Stopping containers"
  check_docker
  local name
  for name in "$KC_CONTAINER" "$PG_CONTAINER"; do
    if [[ "$(container_state "$name")" == running ]]; then
      "${DOCKER[@]}" stop "$name" >/dev/null
      ok "$name stopped"
    else
      ok "$name not running"
    fi
  done
}

cmd_clean() {
  local force=${1:-}
  if [[ "$force" != --yes ]] &&
    ! confirm "This deletes the containers AND all local calendars, events, and Keycloak users. Continue?"; then
    die "Cancelled. (Use './LOCAL_RUN.sh clean --yes' to skip this prompt.)"
  fi
  cmd_stop
  step "Removing containers and volumes"
  local name
  for name in "$KC_CONTAINER" "$PG_CONTAINER"; do
    "${DOCKER[@]}" rm "$name" >/dev/null 2>&1 && ok "$name removed" || ok "$name already gone"
  done
  for name in "$KC_VOLUME" "$PG_VOLUME"; do
    "${DOCKER[@]}" volume rm "$name" >/dev/null 2>&1 && ok "volume $name removed" || ok "volume $name already gone"
  done
  rm -f "$BACKEND_ENV" "$STATE_DIR"/*.log "$STATE_DIR"/*.pid
  ok "Generated env and logs removed (backend location is remembered)"
}

cmd_status() {
  local name
  for name in backend frontend; do
    if is_running "$name"; then
      printf '%-20s %srunning%s (pid %s)\n' "$name" "$GREEN" "$RESET" "$(cat "$(pid_file "$name")")"
    else
      printf '%-20s stopped\n' "$name"
    fi
  done
  if docker info >/dev/null 2>&1; then
    DOCKER=(docker)
  elif sudo -n docker info >/dev/null 2>&1; then
    DOCKER=(sudo docker)
  else
    printf '%-20s %s\n' containers "unknown (no Docker access without sudo)"
    return
  fi
  for name in "$PG_CONTAINER" "$KC_CONTAINER"; do
    printf '%-20s %s\n' "$name" "$(container_state "$name")"
  done
}

usage() {
  sed -n '2,8p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'
}

main() {
  case "${1:-}" in
    run) cmd_run ;;
    stop) cmd_stop ;;
    clean) cmd_clean "${2:-}" ;;
    status) cmd_status ;;
    -h | --help | help | '') usage ;;
    *)
      usage
      exit 1
      ;;
  esac
}

if [[ "${BASH_SOURCE[0]}" == "$0" ]]; then
  main "$@"
fi
