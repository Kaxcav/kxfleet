#!/usr/bin/env sh
set -eu

case "${1:-}" in
  on)
    adb shell settings put global airplane_mode_on 1
    adb shell am broadcast -a android.intent.action.AIRPLANE_MODE --ez state true
    adb shell svc wifi disable
    adb shell svc data disable
    ;;
  off)
    adb shell settings put global airplane_mode_on 0
    adb shell am broadcast -a android.intent.action.AIRPLANE_MODE --ez state false
    adb shell svc wifi enable
    adb shell svc data enable
    ;;
  *)
    echo "Uso: sh maestro/scripts/airplane.sh on|off" >&2
    exit 2
    ;;
esac
