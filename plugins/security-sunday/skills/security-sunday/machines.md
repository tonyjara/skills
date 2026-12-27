# The weekly Machines run

One unattended run, Sunday 08:00 Asunción (after the VPS's backup window), before the Apps run
(`apps.md`) that afternoon. It updates
every machine in the inventory's `hosts:` and the Mac: OS packages, Docker, Dokploy, Traefik,
infrastructure images, Tailscale, the CLIs, Homebrew. One host at a time, the VPS first (it
restarts the most, and the Apps run deploys to it later), the Mac last.

Each host's own page wins over this file (the inventory's `ops_folder`). Read it first.

## What the run may do, and what it never does

The owner gave this run a standing yes (2026-12-01) for the "ask first" items of `hosts.md`
section 3, **done only by the procedures and checks of section 4**, even where a host's page
says to ask: OS package upgrades, Docker / containerd / runc, Dokploy, Traefik through Dokploy,
patch and minor bumps of infrastructure images (PgBouncer, nginx, Postgres within its major),
Tailscale, the CLIs and Homebrew.

Never, in this run. Each becomes a card in the owner's Needs (below):

- a reboot, a power cycle, a VM restart, an HAOS update (it reboots the Pi);
- a Postgres major, or any database image across a major;
- a setting: sshd, firewall, fail2ban, Tailscale flags, Traefik files, `pgbouncer.ini`;
- deleting anything: a volume, a backup, a container, a database, a package cache by hand;
- touching data: `--write` SQL, a restore, a migration;
- macOS updates, firmware, BIOS, dbx (`fwupdmgr`);
- `sudo` with a password: a host without the passwordless rule is "needs a sudo window".

Secrets only through the vault (`vault run --secret ITEM=VAR -- …`). A key that is only in the
Keychain is not used: report it. The vault may wait for the owner to allow a key in the run's
workspace and refuse after five minutes (the Dokploy keys, 2026-12-13; the owner then allowed them
for the run's workspace, always): fetch what a step needs (Traefik's `readTraefikEnv`) before its
first change, so a refusal leaves nothing half done.

## Before the first host

1. Read the last `~/Documents/Kururu/reports/weekly-machines/*.md`: what was left, which cards
   are open.
2. **The week's brief**, by `SKILL.md` "Writing the brief" (the Apps run reads it this
   afternoon), at `~/Documents/Kururu/reports/security-briefs/<date>.md`: it names our
   projects and hosts, so it stays out of this public repository; only the IOC list
   (package names) is committed. Its "Infrastructure versions" table is this run's list.
3. Planned work: each host's kururu workspaces (the inventory's `kururu_workspaces`),
   `scripts/kururu-board.mjs cards --workspace <name> --column todo`. A card scheduled on a host
   today: work on that host only after its window, and leave alone what it changes. A dated card
   still in To do may be stale: the host's runbook says whether its work already ran (CON-29's
   Sunday restart was done on 2026-11-30 and its card sat in To do on 2026-12-06).
4. Reachability: `ssh -o BatchMode=yes -o ConnectTimeout=10 <host> true` for each. Never run
   `tailscale` on the Mac. Not reached: say so in the report and go on.

## Ubuntu (the VPS)

`hosts.md` sections 1, 4 and 5, in this order, each checked before the next:

1. Inventory (section 1), into the report.
2. Ubuntu packages: everything `apt list --upgradable` shows except Docker's (`docker-*`,
   `containerd.io`) and `tailscale`, which wait for their own steps: `systemd-run
   --unit=wk-apt --wait --setenv=DEBIAN_FRONTEND=noninteractive --setenv=NEEDRESTART_MODE=l
   apt-get install -y --only-upgrade <those packages>`, after an `-s` run of the same line,
   logged under `/root/weekly-machines-<date>/`. Take `apt-mark showhold` out of the list: a
   held package in it makes apt refuse the whole line. Never `full-upgrade`.
3. **Before anything that restarts containers** (Docker, Dokploy, Traefik, an image): not at
   :20, not in 06:00–07:10 UTC, nothing due in the next 30 minutes on the host's `must_stay_up`
   apps (read-only, as their inventory notes say), and no card in Doing on the workspaces of
   the projects that deploy to the host (`kururu-board.mjs cards --workspace <path> --column
   doing`): wait for it, up to 30 minutes, then go on and say so.
4. Docker group, then Tailscale, then Dokploy (only when newer; start its web-server backup
   with the API's `backup.manualBackupWebServer` and see it land in
   `backup.listBackupFilesByBackupId`; read the release notes and every linked PR on backups:
   a release that moves where backups land (v0.31.8 put custom prefixes first) waits for a
   card, since the host's monitor and restore check read those folders; take the newest release
   before it instead. Also read the Dokploy issues opened since the release for backup
   regressions: v0.31.9–v0.31.11 crash the whole Dokploy process on a failed scheduled backup
   (#6304, 2026-12, fixed in v0.31.13, which the VPS took on 2026-12-27; v0.32.0 renames backup
   files again, #6397, and gives API keys permissions, so it waits for a card). `docker service update --detach=false --image dokploy/dokploy:vX dokploy`,
   not the API's `settings.updateServer`, which takes the `latest` tag; then
   `dokploy.yml` still has `tailnet-only`), then Traefik, a minor included (section 4's dry
   run and diff), then infrastructure images (PgBouncer by its test-first recipe; Postgres
   within its major only with the day's backup present; a digest-pinned Postgres moves its
   pin by hand, `hosts.md` section 5, step 3, after checking what the new digest carries: on
   2026-12-08 `pg18-trixie` moved to pgvector 1.0.0, an extension major, which is a card). Dokploy's own Postgres follows
   Dokploy, never by hand. Images whose compose lives in a project's repo (the host's page
   says which): a bump is a card on that project's board unless a CVE needs it now.
   **Release age:** a Dokploy, Traefik, Tailscale or image release younger than 48 hours waits
   a week, unless it fixes a CVE that touches us.
5. After each: every Swarm service at its count, health URLs, every `must_stay_up` service healthy
   (`hosts.md` section 3), the monitor quiet. Anything that does not come back: the host's rollback, then a
   card.
6. `reboot-required` → card. A line in the host's runbook for what changed.

## Arch (Omarchy) hosts

The Deck has its own page; the rest follows "Arch hosts" in `hosts.md`.

1. Read-only: `checkupdates`, the running kernel against the installed one, `systemctl
   --failed`, the Arch news since the last report (`curl -s https://archlinux.org/feeds/news/`),
   and every Node on the host (`~/.local/share/mise/shims/node -v`, `/usr/bin/node -v`) against the
   brief: Arch can lag a Node security release by days (26.15.1, 2026-12), and a mise copy is a card.
   Omarchy hosts pull from Omarchy's own stable mirror (`grep Server /etc/pacman.d/mirrorlist`),
   which lags Arch itself: compare with `archlinux.org/packages/search/json/?name=<pkg>` before
   calling a fix missing (Arch had nodejs 26.15.1 on 12-17, the mirror not on 12-27).
2. `sudo -n -l | grep -qF 'OMARCHY_UPDATE_PACMAN\=1 /usr/bin/pacman -Syu'` succeeds only when the owner
   installed the passwordless rule (`hosts.md`, "The pacman rule"). Without it: "needs a sudo window", the
   pending count and the kernel in the report, nothing applied. Never use a sudo password. The
   first rule (2026-12-03) had a bare `pacman -Syu`: Omarchy 4's `00-omarchy-update-guard.hook`
   (AbortOnFail) refuses that unless `OMARCHY_UPDATE_PACMAN=1` is set, and sudo drops the
   environment, so with that rule nothing can be applied either (2026-12-06). `sudo -l` prints the
   `=` as `\=`: a grep for `PACMAN=1` misses an installed rule (2026-12-13).
3. With it, and no news item asking for a manual step (that is a card, and no upgrade):
   `sudo -n /usr/bin/pacman -Sy --needed --noconfirm archlinux-keyring`, then exactly
   `sudo -n /usr/bin/env OMARCHY_UPDATE_PACMAN=1 /usr/bin/pacman -Syu --noconfirm --overwrite
   '/usr/share/omarchy/*'` (sudo compares the arguments literally), under `systemd-run --user
   --collect --wait`, logged. Linger is off on these hosts, so the user unit dies with the last
   session: keep the ssh session open until it ends (a background job on the Mac, not a detached
   one). AUR, `omarchy-migrate`, snapshots and orphans are outside the rule: list them.
4. After: the host page's checks that need no root (the Deck: `BootOrder` still starts with
   `0000`; the limine editor check reads a root-only file, so it waits for the owner's window).
   Dokploy from v0.31.5 no longer restarts Traefik at boot: a reboot card's checks include
   "Traefik answers". A new kernel, systemd, glibc or Docker → reboot card with the page's
   reboot checks in its body. An `omarchy` package bump brings migrations the rule cannot run:
   `omarchy-migrate --pending | wc -l` goes in that card (27 with Omarchy 4.6.3).
5. User-level tools: Claude Code is the `claude-code` pacman package on the Omarchy hosts since
   2026-12 (`pacman -Qo /usr/bin/claude`), so the upgrade above moves it; elsewhere `claude update`.
   A kururu child is updated
   by kururu's own flow, not here: report its version.

## Debian box VMs

Reached through the host's libvirt guest agent (`guest-exec` as root, the way `kururu box
status` asks; `virsh -c qemu:///system qemu-agent-command <domain> …`), never the interactive
console. Debian security comes by unattended-upgrades inside. Send the command base64-encoded
and decode it on the host before building the JSON (quotes in a heredoc break it); poll
`guest-exec-status` until `exited`; give `apt-get upgrade` a few minutes.

1. Read: `/etc/debian_version`, `apt-get -s upgrade`, unattended-upgrades active and its log, the box
   user's Node (`ls /box/home/.local/share/mise/installs/node`; its update is the box's own, a card),
   `/var/run/reboot-required`, `systemctl --failed`.
2. `apt-get update` then `apt-get -y upgrade` under `systemd-run --wait`, logged in the guest.
3. As the box's user: `runuser -u box -- env HOME=/box/home XDG_RUNTIME_DIR=/run/user/1001
   /box/home/.local/bin/claude update`. Nothing under the data disk is touched. A Chrome update
   does not restart the box's browser unit: say so.
4. `reboot-required` → card (a VM restart is a reboot).

## Home Assistant OS

Over ssh, with the `ha` CLI. Its automations and config are never touched.

1. Read: `ha core info`, `ha supervisor info`, `ha os info`, `ha apps` (update_available).
2. Core: first the release's "Backward-incompatible changes" (the blog post's `<summary>` list)
   against the integrations in use (`/api/config` components, token in the vault), named in the
   report; then `ha core update --backup`, then `ha core check` and `ha core info` until it runs
   (a minute or two of restart), and no config entry left unloaded
   (`/api/config/config_entries/entry`). When the vault does not allow the token in the run's
   workspace (2026-12-27), read the same over ssh: the domains in
   `/config/.storage/core.config_entries` (jq `.data.entries[].domain`), and after the update
   `ha core logs` for "Setup failed" / "Error setting up" and the UI answering on the tailnet.
3. Apps with an update: `ha apps update <slug> --backup` (it takes only the newest release: when that
   one is younger than 48 hours the app waits, even if an older update would qualify), the ones that carry this ssh path
   (Tailscale, Terminal & SSH) last; reconnect for up to five minutes after each.
4. Supervisor updates itself. An HAOS update → card (it reboots the Pi).

## The Mac

`mac.md`, all of it. Apps that are open, macOS and Tailscale.app's own updater: listed for
the owner, not done.

## Cards

`scripts/kururu-board.mjs card --needs --title "<stable title>" --body-file <file>`: one per
reboot, Postgres major, Arch manual step, failed change it could not undo, host not reached two
weeks running, a unit failed two weeks running, and missing access (a key not in the vault). Titles carry no date ("Reboot <host>:
kernel 6.8.0-151 and libc6"), so a card still open is not made twice. The body: what, why,
the exact steps and checks from the host's page, the expected downtime.

## Report

`~/Documents/Kururu/reports/weekly-machines/<YYYY-MM-DD>.md`:

```markdown
# Weekly machines <YYYY-MM-DD>

| Host | Result | Updated | Left | Needs you |
|---|---|---|---|---|

## Versions (installed → latest)
## Cards made
## Skill changes
```

Inventory versions go into the inventory file, with the Edit tool and no `#` comments (kururu
refuses them): a note goes in a quoted value, and a value holding `: ` must be quoted; check that
it still parses (`cat <file> | ruby -ryaml -e 'YAML.load(STDIN.read)'`). Fixes to these files: edit, bump the plugin
version, commit only those files, push, `git pull --ff-only`. The repository is public and its
push hook refuses our project, host and people's names: write them generically (the private
names live in the inventory), and reword when it refuses. The final message is a few
lines and the `RESULT:` line.
