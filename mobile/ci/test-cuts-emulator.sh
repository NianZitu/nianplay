#!/usr/bin/env bash
# Runs CutsTest.kt on the CI emulator (.github/workflows/android.yml, job "cuts").
set -uo pipefail
cd mobile/android
adb logcat -c || true
./gradlew --no-daemon -q :nian-native-player:connectedDebugAndroidTest
CODE=$?
adb logcat -d -s NianCuts:V TestRunner:V AndroidRuntime:E | tail -60
exit $CODE
