#!/bin/bash
# Print a form (@DF) with the mail merge of a T602 build that has it (see docs/FORMAT.md, "Mail merge"):
#   print_merge.sh <dir-with-that-T602.EXE-and-the-files> <DOC> <out-dir> [seconds-to-wait]
# The build must already be initialised (it asks once for a user name and the licence number of the disk set). MailMerge is off
# when it starts, so the script switches it on in the print menu. Needs the same environment as session.sh (DOSBox-X, Xvfb, xdotool).
set -e
HERE=$(dirname "$(readlink -f "$0")")
export T602_STATE=${T602_STATE:-$(mktemp -d /tmp/t602-merge.XXXXXX)} T602_PRINT_DIR=$3 T602_EXE=T602.EXE
rm -rf "$3"; mkdir -p "$3"
"$HERE/session.sh" start "$1" "$2" ""
S="$HERE/session.sh"
$S key F10; sleep 1; $S key Return; sleep 1; $S key Down Down Down; $S key Return; sleep 2
$S key Down Down Down Down Down Down Down Down Down Down Down; $S key Return        # MailMerge on
$S key Up Up Up Up Up Up Up Up Up Up Up; $S key Return                                # Tisk !
sleep "${4:-25}"
$S shot "$3/screen.png"; $S stop; sleep 1; pkill -9 -f "$T602_STATE/dbx.conf" || true
ls "$3" | sort -V | tr '\n' ' '; echo
