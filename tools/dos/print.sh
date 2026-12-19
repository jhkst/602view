#!/bin/bash
# Print a document with the ORIGINAL T602 (EPS9__DG.DST on LPT1 -> DOSBox-X printer emulation -> PNG).
# Usage: print.sh <dir-with-T602.EXE> <DOC.602> <outdir> [wait-seconds]   (env T602_FLAGS=/r starts T602 in Cyrillic mode)
set -e
HERE=$(dirname "$(readlink -f "$0")")
export T602_STATE=$(mktemp -d); export T602_PRINT_DIR=$(readlink -f "$3"); mkdir -p "$T602_PRINT_DIR"; rm -f "$T602_PRINT_DIR"/page*.png
"$HERE/session.sh" start "$1" "$2" "${T602_FLAGS:-}"
# T602_QUALITY=1 -> "Kvalitni" print; T602_QDRIVER=NAME.DST -> set the quality driver first
if [ -n "$T602_QDRIVER" ]; then
  "$HERE/session.sh" key F10 Return t alt+v Tab
  "$HERE/session.sh" type "$T602_QDRIVER"
  "$HERE/session.sh" key alt+o
else
  "$HERE/session.sh" key F10 Return t
fi
[ -n "$T602_QUALITY" ] && "$HERE/session.sh" key alt+k
"$HERE/session.sh" key alt+t
# wait until pages stop appearing (max ${4:-120}s)
last=-1; stable=0; t=0
while [ $t -lt ${4:-120} ]; do
  sleep 4; t=$((t+4)); n=$(ls "$T602_PRINT_DIR"/page*.png 2>/dev/null | wc -l)
  if [ "$n" = "$last" ] && [ "$n" != 0 ]; then stable=$((stable+1)); else stable=0; fi
  last=$n; [ $stable -ge 4 ] && break
done
"$HERE/session.sh" shot "$T602_PRINT_DIR/screen.png"
"$HERE/session.sh" stop
sleep 1; rm -rf "$T602_STATE"
