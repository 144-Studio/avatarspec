#!/bin/sh
# One move for a mind that mind.mjs keeps connected: do something, wait until it is over, and print what happened.
#   sh tools/worlds/act.sh nova listen                          wait for somebody to speak, or a few seconds
#   sh tools/worlds/act.sh nova say agent:moss "Hello there"
#   sh tools/worlds/act.sh nova use obj:machine wait            hold it for up to 12 seconds, in case somebody helps
dir="$(dirname "$0")/../../.temp/minds/$1"
[ -d "$dir" ] || { echo "The world is closed."; exit 0; }
n=$$
printf '%s\n%s\n%s\n' "$2" "$3" "$4" > "$dir/$n.new"
mv "$dir/$n.new" "$dir/$n.ask"
i=0
while [ ! -e "$dir/$n.answer" ] && [ $i -lt 900 ] && [ -d "$dir" ]; do sleep 0.1; i=$((i + 1)); done
cat "$dir/$n.answer" 2>/dev/null || echo "The world has closed."
rm -f "$dir/$n.answer"
