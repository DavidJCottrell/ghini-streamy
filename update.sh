#!/usr/bin/env bash
# Updates the server when a new version is out and nobody is using it. If the new version does not work, it puts the
# old one back, with the database as it was. setup.sh installs this and runs it every few minutes.
#
# It runs as root, so it never changes itself, setup.sh or compose.yaml. A version that needs new ones of those says so
# in its label, and waits for a person to run setup.sh.
#
# To see what it did: journalctl -u ghini-streamy-update
set -euo pipefail

IMAGE=${GHINI_IMAGE:-ghcr.io/davidjcottrell/ghini-streamy:latest}
APP=${GHINI_APP:-/opt/ghini-streamy}
UPDATES=${GHINI_UPDATES:-/var/lib/ghini-streamy/updates}
LOCK=${GHINI_LOCK:-/run/ghini-streamy-update.lock}
SETTLE_SECONDS=${GHINI_SETTLE_SECONDS:-15}
ADDRESS=http://localhost:8787

setting() { sed -n "s/^$1=//p" "$APP/.env"; }
DATA=$(setting DATA_FOLDER)
SERVER_UID=$(setting PUID)
SERVER_GID=$(setting PGID)

compose() { docker compose --project-directory "$APP" "$@"; }
# The server can write to its data folder, so root never follows anything in there. This uses the server's own account.
as_server() { setpriv --reuid "$SERVER_UID" --regid "$SERVER_GID" --clear-groups "$@"; }
label() { docker image inspect --format "{{index .Config.Labels \"com.ghinistreamy.$2\"}}" "$1"; }
container() { docker inspect --format "$1" "$(compose ps --all --quiet ghini-streamy)"; }
answers() { curl --fail --silent --max-time 5 --output /dev/null "$ADDRESS$1"; }

# For the server to show in its settings.
report() {
  local state=$1 version=$2
  [[ $version =~ ^[0-9.]*$ ]] || version=''
  printf '{"state":"%s","newVersion":"%s","checkedAt":"%s"}\n' \
    "$state" "$version" "$(date --utc +%FT%TZ)" >"$UPDATES/status.json.part"
  mv "$UPDATES/status.json.part" "$UPDATES/status.json"
}

# The server leaves a note every ten seconds. Without a recent one there is no telling, so the update waits.
is_quiet() {
  local note=$1 at
  at=$(sed -n 's/.*"at":\([0-9]\{1,12\}\)[,}].*/\1/p' <<<"$note")
  [[ $note == *'"busy":false'* ]] && [ -n "$at" ] && [ $(($(date +%s) - at)) -lt 60 ]
}

# It stopped by itself and keeps being started again.
is_broken() { [ "$(container '{{.State.Restarting}} {{.RestartCount}}')" != 'false 0' ] && ! answers /api/v1/server; }

works() {
  local attempt
  # Upgrading the database of a big library can take a while.
  for ((attempt = 0; attempt < 180; attempt++)); do
    if answers /api/v1/server; then break; fi
    if is_broken; then return 1; fi
    sleep 1
  done
  # Some problems only show once it has been running for a moment.
  sleep "$SETTLE_SECONDS"
  answers /api/v1/server && answers / && [ "$(container '{{.RestartCount}}')" = 0 ]
}

# Only while the server is stopped, when these files are complete. The -wal file is there if it stopped badly.
copy_database() {
  local from=$1 to=$2
  as_server rm -f "$to/ghini-streamy.db"{,-wal,-shm} || return
  as_server cp "$from/ghini-streamy.db" "$to/" || return
  if as_server test -e "$from/ghini-streamy.db-wal"; then as_server cp "$from/ghini-streamy.db-wal" "$to/" || return; fi
}

go_back() {
  compose stop --timeout 30
  # Without a finished copy, the new version never started, so the database is still as it was.
  if as_server test -e "$DATA/updates/before/complete"; then copy_database "$DATA/updates/before" "$DATA"; fi
  docker tag ghini-streamy:previous ghini-streamy:current
  compose up --detach
  rm "$UPDATES/updating"
}

try_version() {
  local image=$1
  compose stop --timeout 30 || return
  copy_database "$DATA" "$DATA/updates/before" || return
  # Written to the disk before the new version can change anything.
  sync || return
  as_server touch "$DATA/updates/before/complete" || return
  docker tag "$image" ghini-streamy:current || return
  compose up --detach || return
  works
}

main() {
  local note running newest version needs
  exec 9>"$LOCK"
  flock --nonblock 9 || exit 0

  if [ -e "$UPDATES/updating" ]; then
    echo 'The last update was interrupted, so the version before it is being put back.'
    go_back
    exit 0
  fi

  # Leave it alone if somebody stopped it on purpose.
  if [ -z "$(compose ps --all --quiet ghini-streamy)" ]; then exit 0; fi
  case $(container '{{.State.Status}}') in running | restarting) ;; *) exit 0 ;; esac

  note=$(as_server timeout 5 head --bytes 500 "$DATA/updates/server.json" 2>/dev/null) || note=''
  if [[ $note == *'"automatic":false'* ]]; then exit 0; fi

  if ! docker pull --quiet "$IMAGE" >/dev/null; then
    echo 'Could not look for a new version. Trying again later.'
    exit 0
  fi
  running=$(container '{{.Image}}')
  newest=$(docker image inspect --format '{{.Id}}' "$IMAGE")
  version=$(label "$newest" version)
  needs=$(label "$newest" setup)
  if [ "$newest" = "$running" ]; then
    report current "$version"
    exit 0
  fi
  if [ -e "$UPDATES/failed" ] && [ "$newest" = "$(cat "$UPDATES/failed")" ]; then
    report failed "$version"
    exit 0
  fi
  if ! [[ $needs =~ ^[0-9]+$ ]] || [ "$needs" -gt "$(cat "$APP/setup-number")" ]; then
    report needs-setup "$version"
    exit 0
  fi
  if ! is_quiet "$note" && ! is_broken; then
    report waiting "$version"
    exit 0
  fi

  echo "Updating to version ${version:-with no number}."
  as_server mkdir -p "$DATA/updates/before"
  as_server rm -f "$DATA/updates/before/complete"
  docker tag "$running" ghini-streamy:previous
  # From here until this file is gone, an interruption such as a power cut means going back.
  touch "$UPDATES/updating"
  if try_version "$newest"; then
    rm "$UPDATES/updating"
    report current "$version"
    echo 'The new version works.'
    # Keeps the version before, and removes older ones.
    docker image prune --force --filter label=com.ghinistreamy.setup >/dev/null
  else
    echo 'The new version does not work. This is what it said:'
    compose logs --tail 30 || true
    # First, so that it is not tried again even if this is interrupted.
    echo "$newest" >"$UPDATES/failed"
    go_back
    report failed "$version"
    echo 'The version before it is back.'
  fi
}

main
