#!/usr/bin/env bash
# Installs the app on a running simulated TV, uses it with RemoteControlTest, and fetches the pictures it took.
# The demo server must be running, or starting, on this computer. Usage: simulated-tv.sh <folder with both APKs>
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

# `am instrument` succeeds even when a test fails, so read what it says.
adb shell am instrument -w "$test/androidx.test.runner.AndroidJUnitRunner" | tee instrument.log
mkdir -p pictures
adb pull "/sdcard/Android/data/$test/files/pictures/." pictures/ || true
if [ -f pictures/missing.xml ]; then cat pictures/missing.xml; fi
cp instrument.log pictures/
adb logcat -d -v time > pictures/logcat.txt
if ! grep -q '^OK (' instrument.log; then
  grep -E 'Exo|MediaCodec|CCodec|AudioTrack|AudioFlinger|AndroidRuntime|audio_hw' pictures/logcat.txt | tail -n 150
  exit 1
fi
