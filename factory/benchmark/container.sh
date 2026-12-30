#!/bin/bash
set -eu
work=$1
shift
here=$(cd "$(dirname "$0")" && pwd)
exec docker run --rm --name kerala-comparison --network none --read-only --cap-drop ALL --security-opt no-new-privileges \
  --user "$(id -u):$(id -g)" --memory 5g --cpus 6 --pids-limit 256 --tmpfs /tmp:exec,size=1g,mode=1777 \
  -v /usr:/usr:ro -v /etc/alternatives:/etc/alternatives:ro -v /etc/ld.so.cache:/etc/ld.so.cache:ro \
  -v "$HOME/.npm-global:/opt/npm:ro" -v "$HOME/.hermes/hermes-agent:$HOME/.hermes/hermes-agent:ro" \
  -v "$HOME/aswindev/kerala-loop/map/node_modules:/work/node_modules:ro" -v "$here/config:/config:ro" \
  -v "$here/socket:/run/model:ro" -v "$work:/work" -w /work \
  -e HOME=/tmp -e PATH=/opt/npm/bin:/usr/local/bin:/usr/bin:/bin -e PI_OFFLINE=1 -e PI_TELEMETRY=0 \
  -e HERMES_HOME=/tmp/hermes -e HERMES_CODE="$HOME/.hermes/hermes-agent" -e PI_CODING_AGENT_DIR=/tmp/pi \
  -e PYTHONDONTWRITEBYTECODE=1 kerala-sandbox /bin/bash -ec '
  mkdir -p /tmp/hermes /tmp/pi
  cp /config/config.yaml /tmp/hermes/
  cp /config/{models,settings}.json /tmp/pi/
  echo CUSTOM_API_KEY=ollama >/tmp/hermes/.env
  socat TCP-LISTEN:11439,bind=127.0.0.1,fork UNIX-CONNECT:/run/model/ollama.sock &
  if [ "$1" = hermes ]; then shift; exec "$HERMES_CODE/venv/bin/python" "$HERMES_CODE/hermes" "$@"; fi
  exec "$@"' bench "$@"
