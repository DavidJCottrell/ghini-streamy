#!/usr/bin/env bash
# Sets GhiniStreamy up on a laptop running Ubuntu Server. Running it again is safe, and updates it.
#
#   sudo bash setup.sh           set up or update, only ever reading the film drive
#   sudo bash setup.sh --inbox   also allow writing to the films, so the Inbox can file new ones
#
#   sudo bash setup.sh --films /srv/films   use a folder on this laptop, from now on
#   sudo bash setup.sh --films drive        go back to a film drive, from now on
#
# It never formats, erases or repairs a drive, and never copies or deletes films.
set -euo pipefail

# Raised together with the number in Dockerfile, when a new version of the server needs this to be run again.
SETUP=1

REPOSITORY=https://raw.githubusercontent.com/DavidJCottrell/ghini-streamy/main
IMAGE=ghcr.io/davidjcottrell/ghini-streamy:latest
APP=/opt/ghini-streamy
DATA=/srv/ghini-streamy
MEDIA=/mnt/media
# What update.sh found, for the server to read but not to change.
UPDATES=/var/lib/ghini-streamy/updates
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
    if grep -qxF "$system" <<<"$(lsblk -nrso NAME "/dev/$name")"; then continue; fi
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
  remember_drive "$(printf '%s\nUUID=%s %s %s %s,%s,nofail,x-systemd.device-timeout=15 0 0' \
    "$MARK" "$uuid" "$MEDIA" "$kind" "$options" "$access")"
}

# Replaces the film drive's lines in the list of drives that Ubuntu connects when it starts.
remember_drive() {
  local lines=$1 table
  table=$(mktemp)
  grep -vF "$MARK" /etc/fstab | awk -v folder="$MEDIA" '$2 != folder' >"$table"
  if [ -n "$lines" ]; then printf '%s\n' "$lines" >>"$table"; fi
  cp /etc/fstab /etc/fstab.before-ghini-streamy
  cat "$table" >/etc/fstab
  rm "$table"
  systemctl daemon-reload
}

disconnect_drive() {
  if ! grep -qF "$MARK" /etc/fstab; then return; fi
  say 'Disconnecting the film drive. Everything on it stays as it is.'
  remember_drive ''
  if mountpoint -q "$MEDIA" && ! umount "$MEDIA"; then
    echo 'Something still has the drive open. Turn the laptop off before you unplug the drive.'
  fi
}

# Lists "size/path" for every video and its subtitles, leaving out anything hidden, as the server does.
list_films() {
  (cd "$1" && find . \( -name '.?*' -o -iname '?RECYCLE.BIN' -o -iname 'System Volume Information' \
    -o -name 'lost+found' \) -prune -o -type f -regextype posix-extended \
    -iregex '.*\.(mkv|mp4|m4v|mov|avi|webm|ts|m2ts|mts|mpe?g|wmv|flv|ogv|vob|divx|srt|vtt|ass|ssa)' \
    -printf '%s/%P\n' | LC_ALL=C sort)
}

# Finds which folder of the drive was copied, by looking for the one with the most files in the copy. It
# prints nothing when that is the whole drive, and fails when no file matches.
copied_part() {
  local originals=$1 copies=$2
  LC_ALL=C awk '
    NR == FNR { copied[$0] = 1; next }
    {
      size = substr($0, 1, index($0, "/") - 1)
      rest = substr($0, index($0, "/") + 1)
      part = ""
      while (1) {
        if ((size "/" rest) in copied) score[part]++
        slash = index(rest, "/")
        if (!slash) break
        part = part substr(rest, 1, slash)
        rest = substr(rest, slash + 1)
      }
    }
    END {
      for (part in score) if (score[part] > most) { most = score[part]; best = part }
      if (!most) exit 1
      print best
    }' <(printf '%s\n' "$copies") <(printf '%s\n' "$originals")
}

# Checks a folder on the laptop before anything changes, so a problem leaves the server running as it was.
check_folder() {
  local folder=$1 access=$2 uid=$3 person=$4 originals copies part expected missing closed others answer
  [[ $folder =~ ^/[A-Za-z0-9/_.-]+$ ]] ||
    fail 'the folder must start with / and use only letters, numbers, dots, dashes and underscores.'
  case $folder/ in "$MEDIA"/* | /media/* | /run/media/*) fail "$folder is on a separate drive, not on this laptop." ;; esac
  [ -d "$folder" ] || fail "there is no folder called $folder."
  copies=$(list_films "$folder") || fail "some of $folder could not be read."
  [ -n "$copies" ] || fail "there are no videos in $folder. Copy your films into it first."

  closed=$(cd / && sudo -u "#$uid" find "$folder" \( ! -readable -o -type d ! -executable \) -print -quit 2>&1) || true
  [ -z "$closed" ] ||
    fail "your account cannot open everything in $folder. This fixes it: sudo chown -R $person: $folder"
  if [ "$access" = rw ] && ! sudo -u "#$uid" test -w "$folder"; then
    fail "your account cannot write to $folder. This fixes it: sudo chown -R $person: $folder"
  fi

  # Only while moving from the drive. Later on, the folder and the drive are free to differ.
  if ! grep -qF "$MARK" /etc/fstab; then return; fi
  mountpoint -q "$MEDIA" || fail 'the film drive is not connected, so the copy cannot be checked. Plug it in and restart the laptop.'
  say 'Checking that every film on the drive was copied'
  originals=$(list_films "$MEDIA") || fail 'some of the film drive could not be read.'
  part=$(copied_part "$originals" "$copies") ||
    fail "nothing in $folder matches the film drive. Nothing was changed. Check that this is the right folder."
  # Everything in that part of the drive, with its name shortened to match the copy.
  expected=$(LC_ALL=C part="$part" awk '{
      path = substr($0, index($0, "/") + 1)
      if (index(path, ENVIRON["part"]) == 1)
        print substr($0, 1, index($0, "/")) substr(path, length(ENVIRON["part"]) + 1)
    }' <<<"$originals" | LC_ALL=C sort)
  missing=$(LC_ALL=C comm -23 <(printf '%s\n' "$expected") <(printf '%s\n' "$copies"))
  if [ -n "$missing" ]; then
    echo 'These are missing from the copy, or are a different size:'
    sed -n '1,10s|^[0-9]*/|  |p' <<<"$missing"
    fail "still to copy: $(wc -l <<<"$missing"). Nothing was changed. Run the copy again, then this."
  fi
  echo "Nothing is missing. Videos and subtitles checked: $(wc -l <<<"$expected")."

  others=$(($(wc -l <<<"$originals") - $(wc -l <<<"$expected")))
  if [ "$others" -gt 0 ]; then
    echo "The drive has $others more outside its \"${part%/}\" folder, which this copy does not include:"
    part="$part" awk '{
        path = substr($0, index($0, "/") + 1)
        if (index(path, ENVIRON["part"]) != 1 && shown++ < 10) print "  " path
      }' <<<"$originals"
    read -rp 'Carry on without them? Type y or n: ' answer
    [[ $answer =~ ^[Yy] ]] || fail 'nothing was changed.'
  fi
}

# Lets GhiniStreamy see the home folder and plugged-in drives, so its settings can offer folders from them.
share_places() {
  local home=$1 person=$2 films=$3 names volumes private also=''
  # The films can be inside the home folder too. This stops them from being added a second time.
  case $films/ in "$home"/*) also=/places/home${films#"$home"} ;; esac
  names='Home=/places/home,'
  volumes="      - {type: bind, source: \"$home\", target: /places/home, read_only: true}"$'\n'
  # Nobody keeps films where programs keep keys and saved passwords, so GhiniStreamy sees those as empty.
  for private in .ssh .gnupg .config .local snap; do
    if [ -d "$home/$private" ]; then volumes+="      - {type: tmpfs, target: /places/home/$private}"$'\n'; fi
  done
  # Where Ubuntu Desktop opens drives. It is made again at every start, because the server needs it to exist.
  echo 'd /run/media 0755 root root' >/etc/tmpfiles.d/ghini-streamy-drives.conf
  mkdir -p /run/media
  names+="Plugged-in drives=/places/drives/$person"
  volumes+='      - {type: bind, source: /run/media, target: /places/drives, read_only: true, bind: {propagation: rslave}}'
  cat >"$APP/compose.override.yaml" <<EOF
# Written by setup.sh each time it runs.
services:
  ghini-streamy:
    # The version that was last installed, which update.sh changes once it has downloaded a newer one.
    image: ghini-streamy:current
    pull_policy: never
    environment:
      UPDATES_DIR: /updates
      MEDIA_PLACES: "$names"
      MEDIA_ALSO_AT: "$also"
    volumes:
      - {type: bind, source: $UPDATES, target: /updates, read_only: true}
$volumes
EOF
}

# Fetches the newest version before anything is stopped, so a problem leaves the server running as it was.
fetch_server() {
  local needs
  say 'Downloading the newest version of GhiniStreamy'
  docker pull --quiet "$IMAGE" >/dev/null ||
    fail 'it could not be downloaded. Check the internet connection and run this again.'
  needs=$(docker image inspect --format '{{index .Config.Labels "com.ghinistreamy.setup"}}' "$IMAGE")
  if [ "${needs:-0}" -lt "$SETUP" ]; then
    fail 'the newest version is still being built. Nothing was changed. Run this again in ten minutes.'
  elif [ "$needs" -gt "$SETUP" ]; then
    fail 'this copy of setup.sh is old. Nothing was changed. Download it again, then run it.'
  fi
}

# Looks for a new version every few minutes. Turning it off is a setting in the app.
update_by_itself() {
  cat >/etc/systemd/system/ghini-streamy-update.service <<EOF
[Unit]
Description=Update GhiniStreamy when nobody is watching
After=docker.service network-online.target
Wants=network-online.target

[Service]
Type=oneshot
Environment=HOME=/root
ExecStart=/bin/bash $APP/update.sh
EOF
  cat >/etc/systemd/system/ghini-streamy-update.timer <<'EOF'
[Unit]
Description=Look for a new version of GhiniStreamy

[Timer]
OnBootSec=1min
OnUnitInactiveSec=5min

[Install]
WantedBy=timers.target
EOF
  systemctl daemon-reload
  systemctl enable --quiet ghini-streamy-update.timer
  systemctl restart ghini-streamy-update.timer
  # The timer counts from the last look, so there has to be a first one.
  systemctl start --no-block ghini-streamy-update.service
}

start_server() {
  local films=$1 access=$2 uid=$3 gid=$4 home=$5 inbox=''
  if [ "$access" = rw ]; then inbox=/media/Inbox; fi
  say 'Starting GhiniStreamy'
  mkdir -p "$APP" "$DATA" "$UPDATES"
  chown "$uid:$gid" "$DATA"
  curl -fsSL "$REPOSITORY/compose.yaml" -o "$APP/compose.yaml"
  curl -fsSL "$REPOSITORY/update.sh" -o "$APP/update.sh"
  echo "$SETUP" >"$APP/setup-number"
  cat >"$APP/.env" <<EOF
MEDIA_FOLDER=$films
DATA_FOLDER=$DATA
INBOX_DIR=$inbox
PUID=$uid
PGID=$gid
RENDER_GID=$(getent group render | cut -d: -f3)
TZ=$(timedatectl show --property=Timezone --value)
EOF
  share_places "$home" "$(id -nu "$uid")" "$films"
  # This replaces anything an automatic update was in the middle of, or had given up on.
  rm -f "$UPDATES"/{updating,failed,status.json}
  docker tag "$IMAGE" ghini-streamy:current
  docker compose --project-directory "$APP" up --detach --remove-orphans

  for _ in $(seq 60); do
    if curl -fs http://localhost:8787/api/v1/server >/dev/null; then return; fi
    sleep 1
  done
  docker compose --project-directory "$APP" logs --tail 30
  fail 'GhiniStreamy did not start. The lines above say why.'
}

check_formats() {
  local films=$1 uid=$2 gid=$3 home=$4
  say 'Reading the formats of your films. A big collection can take a few minutes.'
  docker run --rm --user "$uid:$gid" --volume "$films:/media:ro" --volume "$home:/report" \
    --workdir /report "$IMAGE" node /app/server/dist/cli/format-report.js /media
}

main() {
  local access=ro films='' person uid gid home
  while [ $# -gt 0 ]; do
    case $1 in
      --inbox) access=rw ;;
      --films)
        films=${2:-}
        [ -n "$films" ] || fail 'say which folder, for example: --films /srv/films'
        shift
        ;;
      *) fail "\"$1\" is not an option. Use --inbox, --films or nothing." ;;
    esac
    shift
  done
  [ "$(id -u)" = 0 ] || fail 'start this with sudo: sudo bash setup.sh'
  person=${SUDO_USER:-}
  { [ -n "$person" ] && [ "$person" != root ]; } || fail 'run this from your own account, with sudo.'
  uid=$(id -u "$person") gid=$(id -g "$person") home=$(getent passwd "$person" | cut -d: -f6)
  if [ ! -d /dev/dri ] || ! getent group render >/dev/null; then
    fail 'the graphics chip was not found. Please ask for help.'
  fi

  # Without --films, carry on with whatever was used last time.
  if [ -z "$films" ] && [ -f "$APP/.env" ]; then films=$(sed -n 's/^MEDIA_FOLDER=//p' "$APP/.env"); fi
  if [ -z "$films" ] || [ "$films" = drive ]; then films=$MEDIA; fi
  if [ "$films" != / ]; then films=${films%/}; fi
  if [ "$films" != "$MEDIA" ]; then check_folder "$films" "$access" "$uid" "$person"; fi

  install_docker
  fetch_server
  stay_awake
  # An automatic update holds this until it has finished.
  exec 9>/run/ghini-streamy-update.lock
  flock 9
  # Stopped first, so nothing is using the drive while it is connected again.
  if [ -f "$APP/compose.yaml" ]; then docker compose --project-directory "$APP" down; fi
  if [ "$films" = "$MEDIA" ]; then connect_drive "$access" "$uid" "$gid"; else disconnect_drive; fi
  start_server "$films" "$access" "$uid" "$gid" "$home"
  flock --unlock 9
  update_by_itself
  if [ ! -f "$home/format-report.json" ]; then check_formats "$films" "$uid" "$gid" "$home"; fi

  say 'All done. On a phone or computer at home, open:'
  echo "  http://$(ip -4 route get 1.1.1.1 | sed -n 's/.* src \([0-9.]*\).*/\1/p'):8787"
}

# Sourcing this file, as the test does, only defines the functions.
if [ "${BASH_SOURCE[0]}" = "$0" ]; then main "$@"; fi
