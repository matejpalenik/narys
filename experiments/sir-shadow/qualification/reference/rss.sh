#!/bin/bash
# Optional observation tool. Only memory for named processes, no command lines.
set -eu
dir=$1
while test ! -f "$dir/stop"; do
  if test -f "$dir/monitor" && read -r tag node java < "$dir/monitor"; then
    if [[ "$tag" =~ ^(full|native|replay)-[0-9]+$ && "$node" =~ ^[1-9][0-9]*$ && "$java" =~ ^[0-9]+$ ]];then
      rss=$(/bin/ps -o rss= -p "$node" || :)
      j=0
      if [[ "$java" != 0 ]];then j=$(/bin/ps -o rss= -p "$java" || :);fi
      if [[ "$rss" =~ [0-9] && "$j" =~ [0-9] ]];then
        echo "$tag $rss $j" >> "$dir/samples"
      fi
    fi
  fi
  sleep 0.4
done
