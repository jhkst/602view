#!/bin/bash
# Run the ORIGINAL T602.EXE in DOSBox-X on a virtual X display and screenshot it.
# Usage: shot.sh <dir-with-T602.EXE-and-docs> <DOC.602> <out.png> [t602 flags e.g. /r] [keys...]
# Extra args after flags are xdotool key names sent (1s apart) after startup, e.g. "F10" "Down".
# Needs: dosbox-x, Xvfb, ImageMagick (import), xdotool. The T602 files are NOT in this repo.
set -e
DIR=$(readlink -f "$1"); DOC=$2; OUT=$3; FLAGS=$4; shift 4 || true
PARENT=$(dirname "$DIR"); NAME=$(basename "$DIR")
D=${T602_DISPLAY:-:97}
pgrep -f "Xvfb $D " >/dev/null || { Xvfb $D -screen 0 1024x768x24 >/dev/null 2>&1 & sleep 1; }
CONF=$(mktemp)
cat > $CONF <<EOC
[sdl]
output=surface
[dosbox]
memsize=16
[cpu]
cycles=max
[autoexec]
mount c $PARENT
c:
cd $NAME
T602.EXE $FLAGS $DOC
exit
EOC
DISPLAY=$D dosbox-x -conf $CONF -nogui -nomenu >/dev/null 2>&1 &
PID=$!
sleep ${T602_WAIT:-8}
for k in "$@"; do DISPLAY=$D xdotool key "$k"; sleep 1; done
DISPLAY=$D import -window root "$OUT"
kill $PID 2>/dev/null || true
rm -f $CONF
