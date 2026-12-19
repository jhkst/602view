#!/bin/bash
# Print a document with T602 version 1.00 (its driver path C:\TEXT\EPSON_NG.DST is fixed in the EXE: the directory must be called TEXT).
#   print_v1.sh <dir named TEXT with the 1.00 files> <DOC.602> <out-dir> [seconds to wait]
# Menu of 1.00 differs from 3.1: F10 starts on "Text602", Soubor > Tisk opens a dialog whose first item starts the print.
set -e
HERE=$(dirname "$(readlink -f "$0")")
[ "$(basename "$(readlink -f "$1")")" = TEXT ] || { echo "the directory must be named TEXT" >&2; exit 1; }
export T602_STATE=$(mktemp -d /tmp/t602-v1.XXXXXX) T602_PRINT_DIR=$(readlink -f "$3") T602_EXE=T602.EXE
mkdir -p "$T602_PRINT_DIR"; rm -f "$T602_PRINT_DIR"/page*.png
S="$HERE/session.sh"
$S start "$1" "$2" ""
sleep 3
$S key F10; sleep 1; $S key Down Return; sleep 1; $S key Down Down Down Return; sleep 1; $S key Return
last=-1; stable=0; t=0
while [ $t -lt ${4:-60} ]; do
  sleep 4; t=$((t+4)); n=$(ls "$T602_PRINT_DIR"/page*.png 2>/dev/null | wc -l)
  if [ "$n" = "$last" ] && [ "$n" != 0 ]; then stable=$((stable+1)); else stable=0; fi
  last=$n; [ $stable -ge 4 ] && break
done
$S shot "$T602_PRINT_DIR/screen.png"; $S stop; sleep 1; pkill -9 -f "$T602_STATE/dbx.conf" || true; rm -rf "$T602_STATE"
ls "$T602_PRINT_DIR" | sort -V | tr '\n' ' '; echo
