#!/usr/bin/env bash
# Runs on the CI emulator (.github/workflows/android.yml, job "emulator"). Usage: test-ytdlp-emulator.sh <apk>
# The test APK carries an older yt-dlp: the app has to unpack it, update it by itself and run the new one.
set -euo pipefail
APP=com.nianplay.mobile
BASE=/data/data/$APP/no_backup/youtubedl-android
PREFS=/data/data/$APP/shared_prefs/nian_youtube.xml

adb root; adb wait-for-device
adb install "$1"

# Only the lines of the app process running now (clearing the log is not reliable: old lines stay)
app_log() { adb logcat -d -s NianYoutube:V --pid="$PID"; }
start_app() {
  adb shell am start -n $APP/.MainActivity
  PID=""
  for _ in $(seq 20); do
    PID="$(adb shell pidof $APP | tr -d '\r' || true)"
    [ -n "$PID" ] && break
    sleep 1
  done
  echo "pid $PID"; [ -n "$PID" ]
}
stop_app() { adb shell am force-stop $APP; sleep 3; }

start_and_wait() {
  start_app
  for _ in $(seq 60); do
    LOG="$(app_log)"
    if grep -qE "updated to|up to date|auto update:|does not run" <<<"$LOG"; then break; fi
    sleep 2
  done
  echo "$LOG"
  grep -q "init error=null" <<<"$LOG"
  grep -q "yt-dlp runs: 20" <<<"$LOG"
  grep -q "yt-dlp updated to 20" <<<"$LOG"
}

echo "=== 1. Fresh install"
start_and_wait

echo "=== 2. App update over an old install (yt-dlp 2025.11.12, no version recorded by us)"
stop_app
curl -fsSL -o lib.aar https://repo1.maven.org/maven2/io/github/junkfood02/youtubedl-android/library/0.18.1/library-0.18.1.aar
unzip -p lib.aar res/raw/ytdlp > old-ytdlp
# A real old install has no version noted, neither by our plugin nor by the library.
# "cat >" keeps the owner and SELinux label of the files.
adb push old-ytdlp /data/local/tmp/old-ytdlp
adb shell "cat /data/local/tmp/old-ytdlp > $BASE/yt-dlp/yt-dlp; rm -f $PREFS"
adb shell "for f in \$(grep -l dlpVersion /data/data/$APP/shared_prefs/*.xml); do sed '/dlpVersion/d' \$f > /data/local/tmp/p.xml; cat /data/local/tmp/p.xml > \$f; done"
if adb shell "grep -l dlpVersion /data/data/$APP/shared_prefs/*.xml"; then echo "version still noted"; exit 1; fi
start_and_wait

echo "=== 3. Second opening: no new check, same version"
stop_app
start_app
sleep 12
LOG="$(app_log)"; echo "$LOG"
grep -q "init error=null yt-dlp=20" <<<"$LOG"
if grep -qE "updated to|runs:" <<<"$LOG"; then echo "updated again"; exit 1; fi

echo "=== 4. The new yt-dlp accepts the app's QuickJS"
LIBS="$(adb shell pm path $APP | tr -d '\r' | sed 's/^package://; s#/base.apk##' | head -1)/lib/x86_64"
PY=$BASE/packages/python/usr
OUT="$(adb shell "LD_LIBRARY_PATH=$PY/lib SSL_CERT_FILE=$PY/etc/tls/cert.pem PYTHONHOME=$PY HOME=/data/local/tmp $LIBS/libpython.so $BASE/yt-dlp/yt-dlp -v --js-runtimes quickjs:$LIBS/libqjs.so" 2>&1 || true)"
echo "$OUT" | head -20
grep -E "JS runtimes: .*quickjs-" <<<"$OUT" | grep -vq unsupported
echo "=== OK"
