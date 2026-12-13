#!/bin/bash
# Dry run: the live Traefik image and a new one, each on a copy of /etc/dokploy/traefik
# (empty acme.json, API on in the copy only, --network none), then compare their routers,
# middlewares and services. Run as root. usage: traefik-dryrun.sh <new version> <workdir>
set -euo pipefail
NEW="$1"; D="$2"; mkdir -p "$D"
OLDIMG=$(docker inspect dokploy-traefik --format '{{.Config.Image}}')
docker image inspect "traefik:v$NEW" >/dev/null 2>&1 || docker pull -q "traefik:v$NEW"
run(){ # $1 image $2 tag
  local C=$D/copy-$2; rm -rf "$C"; mkdir -p "$C"
  cp -a /etc/dokploy/traefik/traefik.yml "$C/"; cp -a /etc/dokploy/traefik/dynamic "$C/dynamic"
  find "$C/dynamic" -name 'acme*.json' -exec sh -c ': > "$1"; chmod 600 "$1"' _ {} \;
  yq_api='api:\n  insecure: true\n  dashboard: false'
  if grep -q '^api:' "$C/traefik.yml"; then sed -i '/^api:/,/^[^ ]/{s/^  insecure: .*/  insecure: true/}' "$C/traefik.yml"; else printf "$yq_api\n" >> "$C/traefik.yml"; fi
  grep -q 'insecure: true' "$C/traefik.yml" || { echo "could not turn the API on in the copy"; exit 3; }
  docker rm -f ss-dry-$2 >/dev/null 2>&1 || true
  docker run -d --name ss-dry-$2 --network none -v "$C/traefik.yml:/etc/traefik/traefik.yml:ro" -v "$C/dynamic:/etc/dokploy/traefik/dynamic" -v /var/run/docker.sock:/var/run/docker.sock:ro "$1" >/dev/null
  sleep 12
  for p in http/routers http/middlewares http/services tcp/routers tcp/services udp/routers; do
    docker exec ss-dry-$2 wget -qO- "http://127.0.0.1:8080/api/$p?per_page=1000" | jq -c '[.[] | {name, status, rule: (.rule // null), ep: (.entryPoints // null), mw: (.middlewares // null)}] | sort_by(.name)' > "$D/$2-$(echo $p|tr / -).json"
  done
  docker logs ss-dry-$2 2>&1 | sed 's/\x1b\[[0-9;]*m//g' | grep -E 'ERR|WRN' | sed -E 's/^[0-9TZ:.+-]+ //' | grep -v -i -E 'acme|dial tcp|lookup|no such host|network is unreachable' | cut -c1-220 | sort | uniq -c > "$D/$2-errors.txt" || true
  docker rm -f ss-dry-$2 >/dev/null
}
run "$OLDIMG" old; run "traefik:v$NEW" new
echo "old=$OLDIMG new=traefik:v$NEW"
for f in "$D"/old-*.json; do b=${f##*/old-}; printf '%s old=%s new=%s ' "${b%.json}" "$(jq length "$f")" "$(jq length "$D/new-$b")"
  cmp -s "$f" "$D/new-$b" && echo same || { echo DIFF; diff <(jq . "$f") <(jq . "$D/new-$b") | head -20; }; done
echo "--- old errors (not ACME/network):"; cat "$D/old-errors.txt"; echo "--- new errors:"; cat "$D/new-errors.txt"
