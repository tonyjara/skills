#!/bin/bash
# Recreate dokploy-traefik on a new image with the live container's own settings,
# swapping like Dokploy's recreateStandaloneTraefik (next -> stop old -> rename -> start),
# old one kept as dokploy-traefik-previous until the new one is stable. Run as root.
# usage: traefik-recreate.sh <version> <workdir>
set -euo pipefail
V="$1"; D="$2"; mkdir -p "$D"
C=dokploy-traefik; NEXT=dokploy-traefik-next; PREV=dokploy-traefik-previous
IMG="traefik:v$V"
docker image inspect "$IMG" >/dev/null 2>&1 || docker pull -q "$IMG"
docker inspect "$C" > "$D/old-inspect.json"
chmod 600 "$D/old-inspect.json"

args=(--name "$NEXT")
args+=(--restart "$(jq -r '.[0].HostConfig.RestartPolicy.Name' "$D/old-inspect.json")")
while read -r b; do args+=(-v "$b"); done < <(jq -r '.[0].HostConfig.Binds[]' "$D/old-inspect.json")
while read -r p; do args+=(-p "$p"); done < <(jq -r '.[0].HostConfig.PortBindings | to_entries[] | .key as $k | .value[] | "\(if .HostIp != "" then .HostIp + ":" else "" end)\(.HostPort):\($k)"' "$D/old-inspect.json")
jq -r '.[0].Config.Env[]' "$D/old-inspect.json" > "$D/env"; chmod 600 "$D/env"
args+=(--env-file "$D/env")
mapfile -t nets < <(jq -r '.[0].NetworkSettings.Networks | keys[]' "$D/old-inspect.json")
args+=(--network "${nets[0]}")
# the image's entrypoint/cmd are used unless the old container overrode Cmd
cmd=$(jq -r '.[0].Config.Cmd // [] | @json' "$D/old-inspect.json")
imgcmd=$(docker image inspect "$(jq -r '.[0].Image' "$D/old-inspect.json")" --format '{{json .Config.Cmd}}')
[ "$cmd" = "$imgcmd" ] || { echo "old container overrides Cmd ($cmd), stopping"; exit 3; }

docker rm -f "$NEXT" >/dev/null 2>&1 || true
docker create "${args[@]}" "$IMG" >/dev/null
for n in "${nets[@]:1}"; do docker network connect "$n" "$NEXT"; done
docker rm -f "$PREV" >/dev/null 2>&1 || true
echo "swap start $(date -u +%T)"
docker stop "$C" >/dev/null
docker rename "$C" "$PREV"
docker rename "$NEXT" "$C"
if docker start "$C" >/dev/null && sleep 10 && [ "$(docker inspect -f '{{.State.Running}} {{.RestartCount}}' "$C")" = "true 0" ]; then
  echo "new up $(date -u +%T): $(docker exec "$C" traefik version | head -1 | tr -s ' ')"
else
  echo "new one failed, restoring old"; docker logs --tail 20 "$C" 2>&1 | tail -20
  docker rm -f "$C" >/dev/null 2>&1 || true
  docker rename "$PREV" "$C"; docker start "$C" >/dev/null; echo "old restored $(date -u +%T)"; exit 4
fi
# compare settings old vs new
docker inspect "$C" > "$D/new-inspect.json"; chmod 600 "$D/new-inspect.json"
for k in '.HostConfig.Binds' '.HostConfig.PortBindings' '.HostConfig.RestartPolicy.Name' '.NetworkSettings.Networks|keys' '.Config.Env|length'; do
  a=$(jq -c ".[0]|$k" "$D/old-inspect.json"); b=$(jq -c ".[0]|$k" "$D/new-inspect.json")
  [ "$a" = "$b" ] && echo "same $k" || echo "DIFF $k: $a -> $b"
done
echo "old kept as $PREV (stopped); remove after checks: docker rm $PREV"
