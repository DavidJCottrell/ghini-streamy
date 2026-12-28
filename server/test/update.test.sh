#!/usr/bin/env bash
# Tries update.sh with real containers: updating, waiting, going back, and recovering from an interruption.
# Needs root and Docker, and port 8787 free. Usage: update.test.sh <an image of the server>
set -euo pipefail

base=$1
root=$(cd "$(dirname "$0")/../.." && pwd)
work=$(mktemp -d)
registry=ghini-update-registry
export GHINI_APP=$work/app GHINI_UPDATES=$work/updates GHINI_LOCK=$work/lock GHINI_SETTLE_SECONDS=3
export GHINI_IMAGE=localhost:5055/ghini-streamy:latest COMPOSE_PROJECT_NAME=ghini-update-test

compose() { docker compose --project-directory "$GHINI_APP" "$@"; }
clean_up() {
  compose down --timeout 1 >/dev/null 2>&1 || true
  docker rm --force "$registry" >/dev/null 2>&1 || true
  rm -rf "$work"
}
trap clean_up EXIT

# Publishes the image under test as a new version, with any extra lines for its Dockerfile.
publish() {
  printf 'FROM %s\nENV SERVER_VERSION=0.1.%s\nLABEL com.ghinistreamy.version=0.1.%s\n%s\n' "$base" "$1" "$1" "${2:-}" |
    docker build --quiet --tag "$GHINI_IMAGE" - >/dev/null
  docker push --quiet "$GHINI_IMAGE" >/dev/null
  # The updater has to download it, like the server at home does.
  docker image rm "$GHINI_IMAGE" >/dev/null
}
update() { bash "$root/update.sh" 2>&1 | tee -a "$work/log"; }
version() { curl --fail --silent http://localhost:8787/api/v1/server | sed 's/.*"version":"\([^"]*\)".*/\1/'; }
state() { sed 's/.*"state":"\([^"]*\)".*/\1/' "$GHINI_UPDATES/status.json"; }
expect() {
  local what=$1 wanted=$2 found=$3
  if [ "$wanted" != "$found" ]; then
    echo "FAILED: $what should be \"$wanted\" but is \"$found\"" >&2
    cat "$work/log" >&2
    compose logs --tail 40 >&2 || true
    exit 1
  fi
  echo "ok: $what is \"$wanted\""
}
# Stands in for the server's own note, which says it is busy for a while after somebody used it.
note() { printf '{"busy":%s,"automatic":%s,"at":%s}' "$1" "$2" "$(date +%s)" >"$work/data/updates/server.json"; }
wait_for_server() {
  for _ in $(seq 60); do
    if version >/dev/null; then return; fi
    sleep 0.5
  done
  echo 'FAILED: the server does not answer' >&2
  return 1
}

docker run --detach --name "$registry" --publish 5055:5000 registry:2 >/dev/null
mkdir -p "$GHINI_APP" "$GHINI_UPDATES" "$work/data" "$work/films"
chmod 755 "$work"
chown 1234:1234 "$work/data"
printf '%s\n' "DATA_FOLDER=$work/data" PUID=1234 PGID=1234 >"$GHINI_APP/.env"
echo 1 >"$GHINI_APP/setup-number"
cat >"$GHINI_APP/compose.yaml" <<END
services:
  ghini-streamy:
    image: ghini-streamy:current
    pull_policy: never
    restart: unless-stopped
    user: "1234:1234"
    network_mode: host
    environment: {UPDATES_DIR: /updates, TV_APP_RELEASE_URL: "off", INBOX_DIR: ""}
    volumes:
      - {type: bind, source: $GHINI_UPDATES, target: /updates, read_only: true}
      - $work/films:/media:ro
      - $work/data:/data
END
for _ in $(seq 30); do
  if curl --fail --silent http://localhost:5055/v2/ >/dev/null; then break; fi
  sleep 0.5
done

publish 1
docker pull --quiet "$GHINI_IMAGE" >/dev/null
docker tag "$GHINI_IMAGE" ghini-streamy:current
compose up --detach
wait_for_server
update
expect 'the state with nothing new' current "$(state)"

publish 2
note true true
update
expect 'the version while somebody is watching' 0.1.1 "$(version)"
expect 'the state while somebody is watching' waiting "$(state)"
note false false
update
expect 'the version with updates turned off' 0.1.1 "$(version)"
# The server's own note this time, which it leaves because nobody has used it.
rm "$work/data/updates/server.json"
sleep 11
update
expect 'the version once it is quiet' 0.1.2 "$(version)"
expect 'the state once it is quiet' current "$(state)"

# This one changes the database and then breaks.
publish 3 "CMD [\"node\", \"-e\", \"new (require('node:sqlite').DatabaseSync)('/data/ghini-streamy.db').exec('PRAGMA user_version = 999'); process.exit(1)\"]"
note false true
update
wait_for_server
expect 'the version after one that breaks' 0.1.2 "$(version)"
expect 'the state after one that breaks' failed "$(state)"
note false true
expect 'what a second look does about it' '' "$(update)"

publish 4 'LABEL com.ghinistreamy.setup=2'
note false true
update
expect 'the version when setup.sh is needed' 0.1.2 "$(version)"
expect 'the state when setup.sh is needed' needs-setup "$(state)"

# As if the power went out after a new version had started changing the database.
docker tag ghini-streamy:current ghini-streamy:previous
compose stop
before=$work/data/updates/before
cp "$work/data/ghini-streamy.db" "$before/"
chown 1234:1234 "$before/ghini-streamy.db"
touch "$before/complete" "$GHINI_UPDATES/updating"
echo broken >"$work/data/ghini-streamy.db"
update
wait_for_server
expect 'the version after an interruption' 0.1.2 "$(version)"

compose stop
publish 5
update
expect 'the server after somebody stopped it' '' "$(compose ps --quiet)"
echo 'Everything works.'
