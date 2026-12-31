#!/bin/sh
set -eu
work=$1
shift
gpu=
[ -n "${MODEL_SOCKET:-}" ] && gpu="-v $MODEL_SOCKET:/run/model -v $HOME/aswindev/kerala-loop/agents/pi:/opt/pi:ro"
for device in /dev/nvidia0 /dev/nvidiactl /dev/nvidia-modeset /dev/nvidia-uvm /dev/dri; do
  [ -e "$device" ] && gpu="$gpu --device $device"
done
for group in render video; do gpu="$gpu --group-add $(getent group "$group" | cut -d: -f3)"; done
for folder in /etc/vulkan /etc/glvnd; do
  [ -d "$folder" ] && gpu="$gpu -v $folder:$folder:ro"
done
exec docker run --rm --network none --read-only --cap-drop ALL --security-opt no-new-privileges \
  --user "$(id -u):$(id -g)" --memory 12g --cpuset-cpus 0-4,10-14 --pids-limit 1024 --shm-size 1g \
  --tmpfs /tmp:exec,size=2g,mode=1777 --name "${KERALA_CONTAINER:-kerala-agent}" \
  -v /usr:/usr:ro -v /etc/alternatives:/etc/alternatives:ro -v /etc/fonts:/etc/fonts:ro -v /etc/ld.so.cache:/etc/ld.so.cache:ro \
  -v "$HOME/.npm-global:/opt/npm:ro" -v "$HOME/.cache/ms-playwright:/opt/browsers:ro" \
  -v "$HOME/aswindev/kerala-loop/node_modules:/opt/tools/node_modules:ro" -v "$HOME/aswindev/kerala-loop/agents/kit:/opt/tools/kit:ro" \
  -v "$HOME/aswindev/kerala-loop/map/node_modules:/work/node_modules:ro" \
  -v "$work:/work" -w /work \
  $gpu -e HOME=/tmp -e PATH=/opt/npm/bin:/usr/local/bin:/usr/bin:/bin -e PI_OFFLINE=1 -e PI_TELEMETRY=0 \
  kerala-sandbox "$@"
