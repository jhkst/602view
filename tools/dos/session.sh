#!/bin/bash
# Interactive control of original T602 inside DOSBox-X on a private Xvfb display.
#   session.sh start <dir> <DOC> [flags]   start (dir contains T602.EXE; LPT1 -> printer emu, output in $T602_PRINT_DIR)
#   session.sh key <xdotool keys...>       send keys (1 s apart)
#   session.sh type <text>                 type text
#   session.sh shot <out.png>              screenshot whole screen
#   session.sh stop
set -e
D=${T602_DISPLAY:-:97}; ST=${T602_STATE:-/tmp/t602-session}; mkdir -p $ST
case "$1" in
start)
  DIR=$(readlink -f "$2"); PARENT=$(dirname "$DIR"); NAME=$(basename "$DIR")
  PR=${T602_PRINT_DIR:-$ST/print}; mkdir -p $PR
  pgrep -f "Xvfb $D " >/dev/null || { Xvfb $D -screen 0 1024x768x24 >/dev/null 2>&1 & sleep 1; }
  cat > $ST/dbx.conf <<EOC
[sdl]
output=surface
[dosbox]
memsize=${T602_MEM:-16}
[cpu]
cycles=max
[parallel]
parallel1 = printer
[printer]
printer = true
dpi = 150
width = 85
height = 160
printoutput = png
multipage = false
docpath = $PR
timeout = 3000
[autoexec]
mount c $PARENT
c:
cd $NAME
${T602_EXE:-T602.EXE} $4 $3
exit
EOC
  DISPLAY=$D dosbox-x -conf $ST/dbx.conf -nogui -nomenu >$ST/dbx.log 2>&1 &
  echo $! > $ST/pid; sleep ${T602_WAIT:-8};;
key) shift; for k in "$@"; do DISPLAY=$D xdotool key "$k"; sleep 1; done;;
type) shift; DISPLAY=$D xdotool type --delay 150 "$*"; sleep 1;;
shot) DISPLAY=$D import -window root "$2";;
stop) kill $(cat $ST/pid) 2>/dev/null || true;;
esac
