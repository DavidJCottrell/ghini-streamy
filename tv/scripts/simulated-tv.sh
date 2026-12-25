#!/usr/bin/env bash
# Installs the app on a running simulated TV, uses it with RemoteControlTest, and fetches the pictures it took. Then
# gives the server update.apk, a newer version, to see the app update itself.
# The demo server must be running, or starting, on this computer. Usage: simulated-tv.sh <folder with the APKs>
set -euo pipefail

apks=$1
test=com.ghinistreamy.tv.remotetest.test

curl --silent --show-error --fail --output /dev/null --retry 60 --retry-delay 5 --retry-all-errors \
  http://localhost:8787/api/v1/server

adb install -r "$apks/app-release.apk"
adb install -r "$apks/remote-test-debug-androidTest.apk"
# Typing comes from this script, so the on-screen keyboard only gets in the way.
adb shell settings put secure show_ime_with_hard_keyboard 0
adb logcat -c

run() {
  adb shell am instrument -w -e class "com.ghinistreamy.tv.remotetest.RemoteControlTest#$1" \
    "$test/androidx.test.runner.AndroidJUnitRunner" | tee -a instrument.log
}
rm -f instrument.log
run fromFirstLaunchToWatching
installed=$(adb shell dumpsys package com.ghinistreamy.tv | sed -n 's/.*versionCode=\([0-9]*\).*/\1/p' | head -n 1)
offered=server/demo-data/data/tv-app
mkdir -p "$offered"
cp "$apks/update.apk" "$offered/$((installed + 1)).apk"
run updatesItself

mkdir -p pictures
adb pull "/sdcard/Android/data/$test/files/pictures/." pictures/ || true
cp instrument.log pictures/
adb logcat -d -v time > pictures/logcat.txt
# `am instrument` succeeds even when a test fails, so read what it says.
if [ "$(grep -c '^OK (' instrument.log)" != 2 ]; then
  grep -E 'Updater|PackageInstaller|Exo|MediaCodec|CCodec|AudioTrack|AudioFlinger|AndroidRuntime|audio_hw' pictures/logcat.txt |
    tail -n 150
  exit 1
fi
