# Hosts: keeping a server patched

One host per run. The hosts are in `inventory.yaml` under `hosts:`. A host's own ops folder
(for `nytojara-vps`: `~/Desktop/Nyto/hostinger_nytojara/CLAUDE.md`) wins over this file: read
it first, and record every change where it says (its `docs/runbook.md`).

Only from the Mac with Tailscale on. Check: `ssh -o BatchMode=yes -o ConnectTimeout=10 <host> true`.
If it fails, ask the user to turn Tailscale on; never work around it.

## 1. Inventory, read-only

Run it, paste the numbers into the report, and compare with the host's entry in the inventory.

```bash
ssh <host> '
  lsb_release -ds; uname -r; uptime; ls /boot/vmlinuz-*; cat /var/run/reboot-required.pkgs 2>/dev/null
  apt list --upgradable 2>/dev/null; apt-mark showhold
  systemctl is-active unattended-upgrades; tail -20 /var/log/unattended-upgrades/unattended-upgrades.log
  docker version --format "{{.Server.Version}} {{range .Server.Components}}{{.Name}}={{.Version}} {{end}}"
  docker service ls --format "{{.Name}} {{.Image}} {{.Replicas}}"; docker ps --format "{{.Names}} {{.Image}} {{.Status}}"
  ssh -V; openssl version; tailscale version | head -1; fail2ban-client version
  sshd -T | grep -E "^(port|passwordauthentication|permitrootlogin|kbdinteractiveauthentication) "
  ss -tlnp | awk "{print \$4}" | sort -u
  systemctl --failed --no-legend'
```

Per database container: `docker exec <c> postgres --version`. Per app container:
`docker exec <c> node -v` and its Debian release. Dokploy: the image tag of service `dokploy`;
Traefik: `docker exec dokploy-traefik traefik version`.

Compare with the brief: which installed versions are below a fixed version.

## 2. What you may do without asking

- Read anything above; read logs.
- Let unattended-upgrades work (Ubuntu security origins only). Check it ran in the last day.
- `apt-get install --only-upgrade <pkg>` for Ubuntu packages that restart nothing we run
  (libraries, tmux, glib, ubuntu-pro-client), under `systemd-run` so a dropped ssh cannot cut
  dpkg. Never `cloud-init` (held on purpose on the Hostinger image) and never `snapd` ahead
  of Ubuntu's phasing.
- Rebuild nothing, restart nothing.

## 3. What you must ask first

Write the plan (what, expected downtime, rollback) and wait for the user's OK. The weekly
Machines run (`machines.md`) has the owner's standing yes for these, except reboots, done by
section 4's procedures:

- **Reboots** (new kernel, `reboot-required`). Pick a quiet window: no backups (06:00–07:10 UTC
  on `nytojara-vps`), no scheduled jobs in the next 30 minutes.
- **Docker, containerd, runc** (`docker-ce*`, `containerd.io`): restarts dockerd and every
  container, Postgres included, about 20 s.
- **Tailscale** upgrade (can drop the ssh session you are on: run it under `systemd-run`).
- **Dokploy** upgrades, Traefik changes, the Postgres image or minor version, PgBouncer.
- **sshd, fail2ban, firewall, ports.**
- Redeploying any app.

**Platypost must always stay up.** It runs on `nytojara-vps` (`platypost-server-*`, host-mode
port, update order stop-first, so any restart is downtime). Before any of the above, check
nothing is about to post (Platypost's queue: the `list_queue` MCP tool), say how long it will be
down, and right after, check `platypost-server` is healthy and holds its scheduler lock again:
`/api/health` answers only on loopback, so `docker exec <its container> node -e
'fetch("http://127.0.0.1:7727/api/health").then(r=>r.text()).then(console.log)'` (`connected`);
the lock is the granted `advisory` row of `pg_locks` joined to `pg_stat_activity` in
`platypost-db` (`psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"` in its container, SQL on stdin),
application `platypost-leader (MV)`.

Also before a Docker or Traefik restart: tell the agent sessions that deploy to the host
(`ListAgents`, the busy ones) to hold their deploys, and avoid :20 (Pasapy's hourly `catch-up`)
and the backup window.

## 4. Infrastructure tools

The tools that guard the host get updated every Sunday too, not left to drift. Put each one's
installed version next to the latest one in the brief (the brief's "Infrastructure versions"
table), and in the report write current → target and whether it was done. Each needs the
user's OK (section 3) unless it says otherwise.

**Before anything that can cut access** (Tailscale, sshd, Docker, a reboot), set up a second
way in and test it:

1. The fallback that is always there: the **hPanel browser terminal** (Hostinger hPanel → VPS →
   Browser terminal). Ask the user to open it and run `tailscale status` there before you start.
2. A public SSH path, only if the user wants it for this change: they add an hPanel firewall
   rule for port 22 **from the Mac's public IP only** (`curl -s https://ifconfig.me`), you test
   `ssh -o HostName=<public ip> <host> true` (same key; `nytojara-vps` already pins the public
   IP as its `HostKeyAlias`), and the rule is
   removed as soon as the change is checked. Never open 22 to everyone (the host's rules).
3. Run the change under `systemd-run` so it finishes even if your session drops, and set a
   deadline: if `ssh <host> true` does not work again within 3 minutes, switch to the fallback.

| Tool | How to update safely | Check after |
|---|---|---|
| **Tailscale** | `systemd-run --unit=ss-tailscale apt-get install -y --only-upgrade tailscale`. tailscaled restarts and the tailnet path drops for a few seconds; the unit finishes anyway. Reconnect with `ssh -o ConnectTimeout=10 <host> true` in a loop for up to 3 min (2026-10-25: back at +8 s) | `tailscale version`, `tailscale status` (the Mac `direct`, not relayed), `tailscale debug prefs` unchanged, `iptables -t nat -S ts-postrouting` has no MASQUERADE, the Postgres direct port, the panel and Platypost's 7727 answer over the tailnet |
| **OpenSSH** | Comes with Ubuntu security updates (unattended-upgrades). A manual upgrade restarts `ssh.service`; open sessions stay up. Keep one session open, test a **new** login before closing it | `ssh -V`, `sshd -T` still shows key-only, `systemctl is-active ssh` |
| **Docker / containerd / runc** | `apt-get -s` first (only upgrades, nothing new). Then `systemd-run --unit=ss-docker --setenv=DEBIAN_FRONTEND=noninteractive apt-get install -y --only-upgrade -o Dpkg::Options::=--force-confold docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin docker-ce-rootless-extras`, logged to a file. dockerd restarts, every container with it; Swarm brings services back (2026-10-25: about 33 s from outside, all at count after 60 s). The monitor then posts one "task failed" per service: the tasks the stop ended, harmless | `docker version`, every service at its count and the same containers per service as before, `daemon.json` unchanged, every health URL, Platypost healthy and holding its lock |
| **Dokploy** | Back up first (its web-server backup to B2 has to be newer than an hour). Upgrade with the panel's update button (Web Server settings) or its installer's update; read the release notes for breaking changes. Re-check `dokploy.yml` still has the `tailnet-only` middleware: an update can rewrite it From v0.31.5 Dokploy no longer restarts Traefik at boot and an upgrade does not install its new `dokploy-traefik.service`: a host without its own boot guard checks Traefik after every reboot | panel loads over the tailnet and is 403 from outside, the image tag of service `dokploy`, schedules and backups still listed |
| **Traefik** | Through Dokploy, never `docker pull` by hand. Dokploy uses `traefik:v${TRAEFIK_VERSION}`, defaulting to the version in its `traefik-setup` (a Dokploy upgrade does not recreate Traefik). For a newer one: back up `/etc/dokploy/traefik/`; dry-run the new image on a copy of it with `--network none` (no ACME, not the real `acme.json`) and diff its `/api/{http,tcp}/{routers,middlewares,services}` with the live container's (`api.insecure` is on, port 8080 inside, not published); `docker service update --env-add TRAEFIK_VERSION=<v> dokploy` (panel back in ~40 s); then API `settings.writeTraefikEnv` with what `settings.readTraefikEnv` returns (a JSON string: pass it with `printf '%s'` and `jq -c '{env: .}'`, never `echo`, which turns its `\n` into newlines) (the panel's Traefik → Environment → Save): Dokploy pulls, removes and recreates the container with the same env and extra ports, about 10 s without HTTPS or :6543. The recreate drops any `docker update` memory limit. Remove the env pin once Dokploy's default is newer. `scripts/traefik-dryrun.sh <v> <dir>` does the dry run (the live image and the new one on copies, API on in the copy only). **Traefik not on 80/443** (Omarchy, the Deck): `writeTraefikEnv` answers 500 "Cannot read properties of null (reading '0')" (Dokploy v0.31.7–v0.31.11 `readPorts` trips on the unpublished 80/tcp; fix PR #5620 open), and the panel's Save with it. There, with the owner's yes (SKI-11, 2026-12-13), set the pin and run `scripts/traefik-recreate.sh <v> <dir>` as root: it copies the live container's ports, mounts, env, networks and restart policy and swaps like Dokploy, rolling back if the new one does not stay up | `traefik version`, the API diff unchanged, every public site 200 with its certificate, the public pooled port (6543) answers, panel and :5432 still tailnet-only |
| **fail2ban** | Ubuntu package, unattended | `fail2ban-client status sshd` |
| **PgBouncer** | Test the new image first: a throwaway container (never named `pgbouncer`) on `dokploy-network` with the live File Mounts read-only, and a login to every pooled database through it (passwords on stdin from the Mac, `psql` in the pg18 container). Then only the `image:` line of the compose in Dokploy (`compose.update` with just `composeId` and `composeFile`) and `compose.deploy`: start-first, no failed login on 2026-10-25. Where the app passwords are not in the vault (the weekly run uses no other store), log in through the test container as the `stats_users` role from the vault instead: the admin console shows the new version, and a pooled database answering "permission denied for database" proves `auth_query` and the server login worked; then after the deploy read the app roles coming from the new task in `pg_stat_activity` and the health URLs of the apps behind that pooler (2026-12-20) | a pooled login per database through the public address, `pg_stat_activity` on pg18 shows every app role coming from the new task |
| **Postgres** | Image in Dokploy, same major only (section 5). A host that pins it by digest (`<tag>@sha256:…`) moves the pin by hand: a bare tag makes every new task, so every reboot, pull first and can apply a minor nobody planned | `postgres --version`, a query through each endpoint |
| **holapy-nav** (nginx, Valhalla, VROOM, pmtiles) | In the holapy repo, `ops/holapy-nav/docker-compose.yml`, applied with its `dokploy-sync.sh --deploy` (replaces only changed services), commit and push there. nginx: `nginx -t` with the new image on the live template first | `bin/smoke-test.sh` on the host (18 checks) |

## 5. Doing an approved change

1. Back up any file first: `cp -p f f.bak-$(date +%Y%m%d-%H%M)`.
2. Packages: `systemd-run --unit=ss-apt --wait apt-get -y upgrade <pkgs>` (or `full-upgrade`
   for a kernel), log to a file under `/root/security-sunday-<date>/`.
3. Postgres minor: change the tag only within the same major and only to the image the host's
   rules allow (`pgvector/pgvector:pg18-trixie` on `nytojara-vps`; pull it to get the new
   minor), check `postgres --version` and a query through each endpoint. Where the host's page
   says the image is pinned by digest, pulling changes nothing that runs: read
   the new digest (`docker image inspect <tag> --format '{{json .RepoDigests}}'`) and what it
   carries (`docker run --rm --network none --entrypoint sh <tag>@sha256:<new> -c 'postgres
   --version; dpkg -l | grep -i pgvector'`): an extension major (pgvector 1.0.0 on 2026-12-08)
   needs `ALTER EXTENSION … UPDATE` and its notes, so it is a card, not a weekly bump. Then set
   `<tag>@sha256:<new>` in Dokploy (`postgres.update`, which only saves), then change only the
   service's image (`docker service update --detach=false --image <tag>@sha256:<new> <service>`),
   every pinned Postgres on the host, one at a time. The host's runbook has the steps
   ("Moving the pin"). Never put it back on the bare tag.
4. After: every Swarm service at its count, no failed units, every `health` URL in the
   inventory answers 200, the host's monitor is quiet.
5. Record it in the host's runbook, update the host's entry in the inventory.

## Arch hosts (Omarchy)

Everything above is written for Ubuntu and the VPS. A host's own page (its `ops_folder` in the
inventory) wins; read it first. The bullets below are the Steam Deck's; a desktop Omarchy host
shares the first four. What differs:

- **Read-only, no sudo:** `omarchy-version; uname -r; uptime; checkupdates; tailscale version; ssh -V;
  systemctl --failed --no-legend; efibootmgr | grep BootOrder`. Docker needs root, so read the services
  from its Dokploy API, key in the Keychain (`dokploy-steamdeck-api`), and check the gate's `/healthz`.
- **Nothing is automatic.** Arch has no security-only channel, so every update is a full upgrade, weekly.
- **Applying needs the user.** No agent has sudo there: ask the user to open the temporary window the
  page gives, and close it after. If they do not, report what is pending and move on.
- **Never `omarchy-update -y` under that window:** it stalls on `sudo -v`. Run its steps; the page lists them.
- **May reboot without asking** (nothing must stay up), but only with the checks on the page: the
  boot order first, then back within a minute and no `TPM policy does not match` in the journal.
- **Never `fwupdmgr update`, a BIOS update or a dbx update** without the user there: they change PCR 7,
  the box then stops at a passphrase prompt on its screen until the TPM is sealed again.
- Tailscale upgrades are safe here: its netfilter is off on purpose, so leave it off.

### The pacman rule (prepared, installed only by the owner)

So the weekly run can upgrade an Arch host without a sudo window. Exact arguments: sudo refuses
any other pacman command line. `\*` is a literal asterisk (pacman's `--overwrite` glob), not a
sudoers wildcard, so nothing can be appended. It is still root running signed packages' hooks;
it cannot install a package of the caller's choosing. AUR builds, snapshots and
`omarchy-migrate` stay outside it.

```
# /etc/sudoers.d/91-weekly-pacman
Cmnd_Alias WEEKLY_PACMAN = /usr/bin/pacman -Sy --needed --noconfirm archlinux-keyring, \
                           /usr/bin/env OMARCHY_UPDATE_PACMAN=1 /usr/bin/pacman -Syu --noconfirm --overwrite /usr/share/omarchy/\*
<user> ALL=(root) NOPASSWD: WEEKLY_PACMAN
```

The variable is the one Omarchy's own `omarchy-update-system-pkgs` sets: Omarchy 4's
`00-omarchy-update-guard.hook` aborts any `pacman -Syu` without it, and sudo drops the caller's
environment, so a rule with a bare `pacman -Syu` upgrades nothing on an Omarchy host.

The owner, on the host, from a copy of that file with `<user>` filled in:
`sudo visudo -cf ./91-weekly-pacman && sudo install -m 0440 -o root -g root ./91-weekly-pacman
/etc/sudoers.d/`. Taken back with `sudo rm /etc/sudoers.d/91-weekly-pacman`. A later file
wins over the distribution's `wheel` line, so the number stays above it. Installed when
`sudo -n -l | grep -qF 'OMARCHY_UPDATE_PACMAN\=1 /usr/bin/pacman -Syu'` succeeds (`sudo -l` escapes the `=`).

## Home Assistant OS and Debian box VMs

Their weekly steps are in `machines.md`. Neither is ever rebooted by an agent: an HAOS update
reboots the Pi, and a box VM's restart is the owner's.

## Adding a host

Add it under `hosts:` in `inventory.yaml`: name, ssh alias, how to reach it, ops folder, what
runs there, who must stay up, its own ask-first rules. Run step 1 once and record the baseline.
