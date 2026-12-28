#!/usr/bin/env bash
# Sets GhiniStreamy up on a laptop running Ubuntu Server. Running it again is safe, and updates it.
#
#   sudo bash setup.sh           set up or update, only ever reading the film drive
#   sudo bash setup.sh --inbox   also allow writing to the film drive, so the Inbox can file new films
#   sudo bash setup.sh --away    also allow watching away from home. This stays on until --no-away.
#
# It never formats, erases or repairs a drive.
set -euo pipefail

REPOSITORY=https://raw.githubusercontent.com/DavidJCottrell/ghini-streamy/main
IMAGE=ghcr.io/davidjcottrell/ghini-streamy:latest
APP=/opt/ghini-streamy
DATA=/srv/ghini-streamy
MEDIA=/mnt/media
MARK='# GhiniStreamy films'

say() { printf '\n\033[1m%s\033[0m\n' "$*"; }
fail() {
  printf '\nStopped: %s\n' "$*" >&2
  exit 1
}

install_docker() {
  if docker compose version >/dev/null 2>&1; then return; fi
  say 'Installing Docker, which runs the server'
  # These are the steps from https://docs.docker.com/engine/install/ubuntu
  local codename
  codename=$(sed -n 's/^VERSION_CODENAME=//p' /etc/os-release)
  export DEBIAN_FRONTEND=noninteractive
  apt-get update -q
  apt-get install -y -q ca-certificates curl
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
  chmod a+r /etc/apt/keyrings/docker.asc
  cat >/etc/apt/sources.list.d/docker.sources <<EOF
Types: deb
URIs: https://download.docker.com/linux/ubuntu
Suites: $codename
Components: stable
Architectures: $(dpkg --print-architecture)
Signed-By: /etc/apt/keyrings/docker.asc
EOF
  apt-get update -q
  apt-get install -y -q docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
}

home_address() { ip -4 route get 1.1.1.1 | sed -n 's/.* src \([0-9.]*\).*/\1/p'; }

set_level() { { echo "$2" >"$1"; } 2>/dev/null; }

stay_awake() {
  say 'Keeping the laptop awake with its lid closed'
  mkdir -p /etc/systemd/logind.conf.d
  cat >/etc/systemd/logind.conf.d/ghini-streamy.conf <<'EOF'
[Login]
HandleLidSwitch=ignore
HandleLidSwitchExternalPower=ignore
HandleLidSwitchDocked=ignore
EOF
  systemctl mask sleep.target suspend.target hibernate.target hybrid-sleep.target >/dev/null 2>&1
  systemctl kill --signal=HUP systemd-logind

  # A battery kept completely full all the time wears out sooner. Not every laptop can do this.
  # The levels are set now, and again each time the laptop starts.
  local battery limits=''
  for battery in /sys/class/power_supply/BAT*; do
    if [ ! -w "$battery/charge_control_end_threshold" ]; then continue; fi
    # A ThinkPad refuses to stop charging at a level below the one where it starts.
    if [ -w "$battery/charge_control_start_threshold" ] && set_level "$battery/charge_control_start_threshold" 75; then
      limits+="w $battery/charge_control_start_threshold - - - - 75"$'\n'
    fi
    if set_level "$battery/charge_control_end_threshold" 80; then
      limits+="w $battery/charge_control_end_threshold - - - - 80"$'\n'
    else
      echo 'This laptop would not limit its battery to 80%. That is fine, and everything else still works.'
    fi
  done
  printf '%s' "$limits" >/etc/tmpfiles.d/ghini-streamy.conf
}

# "blkid -c /dev/null" looks at the drives themselves, not at a list remembered from last time.
# Lists "device|size|type|label" for each partition that is not on the drive Ubuntu runs from.
other_partitions() {
  local system name type size filesystem label
  system=$(lsblk -nrso NAME,TYPE "$(findmnt -no SOURCE / | sed 's/\[.*//')" | awk '$2 == "disk" { print $1 }')
  lsblk -bnro NAME,TYPE,SIZE | while read -r name type size; do
    case $type in part | disk | loop) ;; *) continue ;; esac
    if [ "$size" -lt 2000000000 ]; then continue; fi
    if lsblk -nrso NAME "/dev/$name" | grep -qxF "$system"; then continue; fi
    filesystem=$(blkid -c /dev/null -s TYPE -o value "/dev/$name") || continue
    # A whole disk that is split into partitions has no type of its own.
    if [ -z "$filesystem" ]; then continue; fi
    label=$(blkid -c /dev/null -s LABEL -o value "/dev/$name") || label=''
    printf '%s|%s|%s|%s\n' "/dev/$name" "$(numfmt --to=si "$size")" "$filesystem" "${label:-no name}"
  done
}

# How to connect each kind of drive. Drives for Windows have no Linux owners, so one is given here.
mount_options() {
  local filesystem=$1 uid=$2 gid=$3 access=$4
  case $filesystem in
    # Without "noload" and "norecovery", even a read-only connection can write a small repair.
    ext4 | ext3) [ "$access" = ro ] && echo "$filesystem noload" || echo "$filesystem defaults" ;;
    xfs) [ "$access" = ro ] && echo 'xfs norecovery' || echo 'xfs defaults' ;;
    btrfs) echo 'btrfs defaults' ;;
    ntfs) echo "ntfs-3g uid=$uid,gid=$gid,umask=022" ;;
    exfat | vfat) echo "$filesystem uid=$uid,gid=$gid,umask=022" ;;
    hfsplus) echo "hfsplus uid=$uid,gid=$gid" ;;
    *) return 1 ;;
  esac
}

connect_drive() {
  local access=$1 uid=$2 gid=$3 choices choice device filesystem uuid options kind
  mkdir -p "$MEDIA"

  if grep -qF "$MARK" /etc/fstab; then
    device=$(awk -v folder="$MEDIA" '$2 == folder { print $1 }' /etc/fstab)
    uuid=${device#UUID=}
    device=$(blkid -c /dev/null -U "$uuid") || fail 'the film drive is not plugged in. Plug it in and run this again.'
  else
    mapfile -t choices < <(other_partitions)
    [ ${#choices[@]} -gt 0 ] || fail 'no film drive was found. Plug it in, wait ten seconds and run this again.'
    say 'Which of these holds your films?'
    local index=1 entry size label
    for entry in "${choices[@]}"; do
      IFS='|' read -r device size filesystem label <<<"$entry"
      printf '  %s) %s, %s (%s, %s)\n' "$index" "$label" "$size" "$filesystem" "$device"
      index=$((index + 1))
    done
    read -rp 'Type its number and press Enter: ' choice
    [[ $choice =~ ^[0-9]+$ ]] && [ "$choice" -ge 1 ] && [ "$choice" -le ${#choices[@]} ] ||
      fail 'that is not one of the numbers. Run this again to retry.'
    IFS='|' read -r device _ <<<"${choices[$((choice - 1))]}"
    uuid=$(blkid -c /dev/null -s UUID -o value "$device") || fail 'this drive has no identifier.'
  fi

  filesystem=$(blkid -c /dev/null -s TYPE -o value "$device") ||
    fail 'the film drive could not be read. Check its cable and run this again.'
  options=$(mount_options "$filesystem" "$uid" "$gid" "$access") ||
    fail "Ubuntu cannot open this kind of drive ($filesystem). Nothing was changed on it. Please ask for help."
  read -r kind options <<<"$options"
  if [ "$filesystem" = ntfs ] && ! command -v ntfs-3g >/dev/null; then
    DEBIAN_FRONTEND=noninteractive apt-get install -y -q ntfs-3g
  fi

  say "Connecting the film drive, $([ "$access" = ro ] && echo 'for reading only' || echo 'for reading and writing')"
  if mountpoint -q "$MEDIA"; then umount "$MEDIA"; fi
  # Ubuntu Desktop opens a drive by itself when it is plugged in. It can only be open in one way at a time.
  local place
  while read -r place; do
    umount "$place" ||
      fail 'something else is using the film drive. Close any windows and films open from it, then run this again.'
  done < <(findmnt -no TARGET --list --source "$device")
  mount -t "$kind" -o "$options,$access" "$device" "$MEDIA" ||
    fail 'the drive could not be opened. Nothing was changed on it. Please ask for help.'
  if [ "$access" = rw ] && ! sudo -u "#$uid" test -w "$MEDIA"; then
    fail 'the drive opened, but your account cannot write to it. Run this again without --inbox, then ask for help.'
  fi

  # "nofail" lets the laptop start even when the drive is unplugged.
  local table
  table=$(mktemp)
  grep -vF "$MARK" /etc/fstab | awk -v folder="$MEDIA" '$2 != folder' >"$table"
  printf '%s\nUUID=%s %s %s %s,%s,nofail,x-systemd.device-timeout=15 0 0\n' \
    "$MARK" "$uuid" "$MEDIA" "$kind" "$options" "$access" >>"$table"
  cp /etc/fstab /etc/fstab.before-ghini-streamy
  cat "$table" >/etc/fstab
  rm "$table"
  systemctl daemon-reload
}

start_server() {
  local access=$1 uid=$2 gid=$3 away=$4 inbox=''
  if [ "$access" = rw ]; then inbox=/media/Inbox; fi
  say 'Starting GhiniStreamy'
  mkdir -p "$APP" "$DATA"
  chown "$uid:$gid" "$DATA"
  curl -fsSL "$REPOSITORY/compose.yaml" -o "$APP/compose.yaml"
  cat >"$APP/.env" <<EOF
MEDIA_FOLDER=$MEDIA
DATA_FOLDER=$DATA
INBOX_DIR=$inbox
PUID=$uid
PGID=$gid
RENDER_GID=$(getent group render | cut -d: -f3)
TZ=$(timedatectl show --property=Timezone --value)
EOF
  if [ "$away" = yes ]; then
    printf 'COMPOSE_PROFILES=away\nAWAY_DIR=/data/away\nTRUST_PROXY=true\n' >>"$APP/.env"
    install -d -o "$uid" -g "$gid" "$DATA/away"
  fi
  docker compose --project-directory "$APP" pull --quiet
  docker compose --project-directory "$APP" up --detach --remove-orphans ghini-streamy

  for _ in $(seq 60); do
    if curl -fs http://localhost:8787/api/v1/server >/dev/null; then return; fi
    sleep 1
  done
  docker compose --project-directory "$APP" logs --tail 30
  fail 'GhiniStreamy did not start. The lines above say why.'
}

# Lets the internet in through Caddy. A certificate is only given out after Let's Encrypt has reached this
# laptop from outside, so getting the first one also proves that the router is set up.
open_door() {
  local url='' first=yes
  if [ -d "$DATA/caddy/caddy/certificates" ]; then first=no; fi
  for _ in $(seq 30); do
    url=$(sed -n 's/^\(https:[^ ]*\) {$/\1/p' "$DATA/away/Caddyfile" 2>/dev/null) || url=''
    if [ -n "$url" ]; then break; fi
    sleep 1
  done
  if [ -z "$url" ]; then
    echo 'Your internet address could not be found, so watching away from home is not ready. Run this again later.'
    return
  fi

  if [ "$first" = yes ]; then
    say 'Now your router needs two changes'
    echo "  1. Always give this laptop the address $(home_address)"
    echo "  2. Forward port 443 (TCP, sometimes called HTTPS) to $(home_address), port 443"
    read -rp 'Press Enter when both are done. ' _ || true
  fi

  say 'Checking that the internet can reach this laptop. This can take two minutes.'
  docker compose --project-directory "$APP" up --detach caddy
  for _ in $(seq 40); do
    if curl -fs --max-time 5 --connect-to '::127.0.0.1:443' "$url/api/v1/server" >/dev/null; then
      update_caddy_weekly
      say 'Away from home, open this, including the https part:'
      echo "  $url"
      echo '  First, at home, open Settings in GhiniStreamy and set up the code from your phone.'
      return
    fi
    sleep 3
  done
  docker compose --project-directory "$APP" logs --tail 10 caddy
  # Trying again and again would use up the few attempts that Let's Encrypt allows.
  if [ "$first" = yes ]; then docker compose --project-directory "$APP" stop caddy; fi
  say 'The internet could not reach this laptop. Everything still works at home.'
  echo '  - Check both router changes, then run this again.'
  echo "  - Find the internet address on your router's own page. If it is not ${url#https://}, your broadband"
  echo '    provider shares addresses between homes, and this cannot work without asking them.'
}

# Caddy is the part that strangers can reach, so it gets its security fixes without anyone asking.
update_caddy_weekly() {
  cat >/etc/systemd/system/ghini-streamy-caddy.service <<EOF
[Unit]
Description=Update Caddy for GhiniStreamy
After=docker.service network-online.target
Wants=network-online.target

[Service]
Type=oneshot
ExecStart=/usr/bin/docker compose --project-directory $APP pull --quiet caddy
ExecStart=/usr/bin/docker compose --project-directory $APP up --detach caddy
EOF
  cat >/etc/systemd/system/ghini-streamy-caddy.timer <<'EOF'
[Unit]
Description=Update Caddy for GhiniStreamy every week

[Timer]
OnCalendar=Mon 05:00
Persistent=true

[Install]
WantedBy=timers.target
EOF
  systemctl daemon-reload
  systemctl enable --now --quiet ghini-streamy-caddy.timer
}

close_door() {
  if [ ! -f /etc/systemd/system/ghini-streamy-caddy.timer ]; then return; fi
  systemctl disable --now --quiet ghini-streamy-caddy.timer
  rm /etc/systemd/system/ghini-streamy-caddy.timer /etc/systemd/system/ghini-streamy-caddy.service
  systemctl daemon-reload
}

check_formats() {
  local uid=$1 gid=$2 home=$3
  say 'Reading the formats of your films. A big collection can take a few minutes.'
  docker run --rm --user "$uid:$gid" --volume "$MEDIA:/media:ro" --volume "$home:/report" \
    --workdir /report "$IMAGE" node /app/server/dist/cli/format-report.js /media
}

main() {
  local access=ro away=no person uid gid home option
  if grep -qsx 'COMPOSE_PROFILES=away' "$APP/.env"; then away=yes; fi
  for option in "$@"; do
    case $option in
      --inbox) access=rw ;;
      --away) away=yes ;;
      --no-away) away=no ;;
      *) fail "\"$option\" is not an option. Use --inbox, --away, --no-away or nothing." ;;
    esac
  done
  [ "$(id -u)" = 0 ] || fail 'start this with sudo: sudo bash setup.sh'
  person=${SUDO_USER:-}
  { [ -n "$person" ] && [ "$person" != root ]; } || fail 'run this from your own account, with sudo.'
  uid=$(id -u "$person") gid=$(id -g "$person") home=$(getent passwd "$person" | cut -d: -f6)
  if [ ! -d /dev/dri ] || ! getent group render >/dev/null; then
    fail 'the graphics chip was not found. Please ask for help.'
  fi

  install_docker
  stay_awake
  # Stopped first, so nothing is using the drive while it is connected again.
  if [ -f "$APP/compose.yaml" ]; then docker compose --project-directory "$APP" down; fi
  connect_drive "$access" "$uid" "$gid"
  start_server "$access" "$uid" "$gid" "$away"
  if [ "$away" = yes ]; then open_door; else close_door; fi
  if [ ! -f "$home/format-report.json" ]; then check_formats "$uid" "$gid" "$home"; fi

  say 'All done. On a phone or computer at home, open:'
  echo "  http://$(home_address):8787"
}

# Sourcing this file, as the test does, only defines the functions.
if [ "${BASH_SOURCE[0]}" = "$0" ]; then main "$@"; fi
