---
name: security-sunday
description: Weekly security and update run ("security sunday") for every project, host and the Mac. Writes or reads a dated CVE brief, then for one project per agent detects the stack, audits (pnpm/npm/bun audit, osv-scanner, lockfile checks for compromised npm packages), applies every patch and minor update and only the majors a CVE needs, bumps the Node runtime in .nvmrc, engines, Dockerfiles, CI, Vercel or Dokploy when a fix needs it, runs install, typecheck, lint, tests and build, commits once, pushes by the project's own rules, checks the production deploy came up healthy and appends to docs/security/log.md. Also has the procedure for the VPS and other hosts (hosts.md), the Mac (mac.md), the inventory of projects, repos, gh accounts and deploy targets (inventory.yaml) and the Sunday report template. Load it whenever someone says security sunday, patch, update all packages, dependency updates, CVE, vulnerability, npm audit, outdated, supply chain, compromised package, upgrade Node, or keep the server or the Mac up to date.
---

# Security Sunday

Every Sunday: find out what was disclosed, then bring every project, host and the Mac up to
date, and end with one report. The skill grows each week: whatever was missing or wrong this
time goes back into these files (see "Improving the skill").

The source lives in `~/Desktop/Nyto/skills/plugins/security-sunday/skills/security-sunday/`
(repo `tonyjara/skills`). The installed plugin is a read-only copy: read from either, edit
only the checkout.

| File | What it is |
|---|---|
| the inventory | Every project and host: path, repo, gh account, push rules, stack, Node pins, deploy target, health URL, checks. **Not in this repository**: see "The inventory" below. `inventory.example.yaml` here is its shape |
| `briefs/<date>.md` | That Sunday's advisories and what they mean for us. Read the newest one first |
| `hosts.md` | The VPS and any future server: inventory, OS and Docker updates, what needs the user's OK |
| `machines.md` | The weekly Machines run (an unattended kururu automation): every host and the Mac, what it may do alone, the cards it leaves |
| `apps.md` | The weekly Apps run: the coordinator, one agent per project, deploys end to end, no GitHub Actions minutes |
| `mac.md` | Homebrew, global npm tools, Node, the CLIs |
| `crawlers.md` | Googlebot and Bingbot reach every site: Cloudflare settings and logs, Vercel firewalls, and the fix |
| `report-template.md` | The per-project report and the Sunday summary |
| `briefs/<date>-iocs.txt` | That Sunday's known-bad npm packages, one `name@version` (or bare `name`) per line |
| `scripts/ioc-check.mjs` | Finds IOC entries in every lockfile of a repo (pnpm, npm, bun, yarn), installs nothing |
| `scripts/newest.mjs` | Newest version of each package in its own major, and the newest one past the 48-hour release age |
| `scripts/ioc-fetch.sh` | Builds an IOC list from GitHub's npm malware advisories since a date, plus named GHSAs |
| `scripts/drizzle-snapshots.mjs` | Counts the tracked Drizzle snapshots per migrations folder of each repo given, read-only (`apps.md`, "Drizzle snapshots") |
| `scripts/drizzle-generate.mjs` | Copied into a project: `drizzle-kit generate` that keeps only the newest snapshot |
| `scripts/kururu-board.mjs` | Cards, agents and waits through kururu's loopback MCP, for a run kururu started |

## The inventory

The inventory names your projects, repositories, accounts, hosts and deploy targets, so it is
yours and private. It lives outside this repository, as `inventory.yaml`:

- with kururu, in the `facts/` folder of your personal layer (your rules file says where that
  folder is);
- otherwise in `~/.config/security-sunday/`.

No file yet: copy `inventory.example.yaml` there and fill it in from the repositories and
hosts themselves, asking the user for what cannot be read. Wherever these files say
`inventory.yaml`, that private file is meant. Never commit it, and never copy a host's name or
address from it into this repository.

## The weekly automations

Since 2026-12-01 the Sunday runs as two kururu automations on the Mac, each a coordinator that
ends with one report in `~/Documents/Kururu/reports/` and a `RESULT:` line for Kuru:
**Machines** in the morning (`machines.md`) and **Apps** in the afternoon (`apps.md`). What
needs the owner (a reboot, a Postgres major, a framework major, a blocked update) becomes a
card, never a question, since nobody is watching. Run by hand, the skill is the same.

## Who does what

- **The coordinator** (the first card of the Sunday; under the automations, the Machines run
  writes the brief and the Apps run starts the project agents) writes the brief (below), runs `mac.md`,
  `hosts.md` and `crawlers.md`, starts one agent per project in `inventory.yaml`, then merges their reports
  into the Sunday summary, applies their inventory changes to the inventory file, and commits
  this repo only when the skill itself changed.
- **A project agent** runs "Updating one project" for exactly one project and reports back.
  It does not edit this skill or the inventory: it puts those changes in its report.
  Its card says: *"Security Sunday <date>: run the security-sunday skill for <project>."*

## Writing the brief

`briefs/<YYYY-MM-DD>.md`, from the previous brief forward (under the weekly automations,
`~/Documents/Kururu/reports/security-briefs/<YYYY-MM-DD>.md`: a brief names our projects, and
this repository is public with a push hook that refuses them) (never more than ~5 weeks back).
Use your own web search first; `kururu_web` only if it fails. Every finding gets a date, a
link, the severity, the fixed version and "affects us: where / no". Sources, each time:

- Node: `nodejs.org/en/blog/vulnerability`, and which lines are still supported.
- npm ecosystem: GitHub advisories for the deps in the inventory (`key_deps`), the Next.js and
  Vercel changelogs, and supply-chain news (Socket, Aikido, StepSecurity, Wiz) for compromised
  packages: put their `name@version` pairs in `briefs/<date>-iocs.txt` (curated, committed).
  Then build the full feed for this Mac's agents (large, not committed):
  `scripts/ioc-fetch.sh <last brief date> <GHSA ids of hijacked real packages> >
  ~/.cache/security-sunday/<date>-gh-malware.txt` (a few minutes).
- Servers: PostgreSQL security page, PgBouncer release notes, Ubuntu USNs for noble, Docker /
  containerd / runc (runc's own release notes: its fixes reach Docker's repo days later),
  Traefik and Dokploy GitHub advisories, OpenSSH release notes, Tailscale security bulletins.
- Mac: Apple security releases, Claude Code, Codex, gh, Stripe CLI release notes.

Check every Node pin in the inventory (`node.docker`, `ARG NODE_VERSION`, `.nvmrc`) against
the fixed Node versions, and name the projects below them under "Do this week".

Include an **"Infrastructure versions"** table: every tool in `mac.md` section 3 and
`hosts.md` section 4 (Tailscale on each machine, OpenSSH, Docker, Dokploy, Traefik, gh,
Homebrew, Stripe CLI, Claude Code, Codex…), installed → latest, and whether an advisory makes it
urgent. These get updated every Sunday like packages, not only when a CVE names them.

Open the brief with **"Do this week"**: the short list every agent must check, most urgent first.

## Updating one project

Read your entry in `inventory.yaml` and the newest brief first, then the project's own
`CLAUDE.md` / `AGENTS.md`. **The project's rules win over this skill** (push policy, "no git
commands", migration rules), and a project file newer than the inventory wins over it (a dev
stage dropped, a new push rule): follow the file and put the inventory change in your report.
Not in the inventory yet: add it to your report (see the end of `inventory.yaml`) and keep
going. Not a git repository: copy the manifests and lockfiles to the scratchpad before
updating, since there is nothing to revert to, and delete those copies once the checks pass.
A board can hold a secret someone typed into a card: if one shows while you read it, do not
copy it anywhere, and name the card (not the secret) at the top of your report.

### 1. Start clean

- `git status`: on the default branch, clean, `git pull --ff-only`.
- Not clean, ahead of origin, or another branch checked out (someone else is working there): never stash, reset
  or commit their work. Work in a worktree instead: `git fetch && git worktree add
  <scratchpad>/<name>-security-sunday-<date> origin/<branch> -b security-sunday/<date>`, copy
  the gitignored `.env*` files the build needs into it, and `git worktree remove --force` it
  when done. (Not `../<name>.worktrees/`: the safety check will not let an agent remove that
  empty parent afterwards.)
- **A long-lived branch the inventory lists under `branches`** (work not ready for production)
  gets the same updates in its own worktree: its `package.json` takes the default branch's
  versions (keeping only its own extra entries), `pnpm-workspace.yaml` and
  `docs/security/log.md` are copied as they are, the lockfile starts from the default branch's
  and `pnpm install` adds the branch's extras. Identical files merge cleanly when the branch
  comes back. Push the branch; never merge it. In a `pr-only` repo that merges PRs with merge
  commits, merge the security branch into the long-lived branch instead (manifests take the
  PR's versions, the lockfile is the PR's plus `pnpm install`): a later commit on the PR then
  cannot conflict, and merging the default branch in after the PR lands is clean.
- gh account: never `gh auth switch` (other agents share it). Per command:
  `GH_TOKEN=$(gh auth token -u <gh_account>) gh …`, and the same prefix on `git push` for an
  `https://` remote (git's credential helper is `gh`). `git@` remotes push with the Mac's SSH key.

### 2. Detect the stack

Lockfile → manager: `pnpm-lock.yaml` pnpm, `package-lock.json` npm, `bun.lock` bun,
`yarn.lock` yarn. Two lockfiles: the one `packageManager` names (or the CI uses) is real;
report the other, do not delete it unasked. Then look for `pubspec.yaml` (Flutter, often in
`mobile/`), `go.mod`, `pyproject.toml` / `requirements*.txt`, `Package.swift`.
Use the manager the project pins (`packageManager`): pnpm's own version switch picks it
(`corepack` is not on the Mac's PATH); never rewrite a lockfile with another manager or major.
A `packageManager` hash is the hex of the npm package's sha512 integrity: `npm view pnpm@<v>
dist.integrity | sed 's/sha512-//' | base64 -d | xxd -p | tr -d '\n'`.
The Mac's global pnpm is 12: a pin it cannot start ("no @pnpm/exe.darwin-arm64 native binary")
is usually a half-fetched copy (an interrupted switch): move
`~/Library/pnpm/package-manager-store/v11/links/@pnpm/exe/<version>` aside and run `pnpm -v`
again. Until then `npx -y pnpm@<pin>` runs the pinned version. With npm 11,
`npm view <pkg> time --json` returns an array: read `[0]`. macOS has no `timeout`: `perl -e 'alarm shift; exec @ARGV' 60 <cmd>`
(exit 142 when it fires).
The shell is zsh: an unquoted `$LIST` is one word (`node newest.mjs $LIST`, `kill $PIDS` do
nothing useful): write `${=LIST}` or use an array. pnpm's `node` shim downloads the Node a
repo's `.nvmrc` names on first use and blocks on the store lock for minutes meanwhile: run the
skill's scripts from the skill folder with the repo path as an argument, and start the first
`node --version` in the repo in the background. Go: the Mac's Homebrew Go can be a minor ahead
of the project's `go` line; with no `toolchain` line in `go.mod`, run its checks with
`GOTOOLCHAIN=go<pinned>`; after `go get`, run `go mod tidy` without `GOFLAGS=-mod=mod`, or go.sum
keeps extra lines and `go mod tidy -diff` fails. `ios-q` is not on the PATH: it is
`<skills checkout>/plugins/expo-ios-agents/skills/expo-ios-agents/scripts/ios-q`.

### 3. Audit, before changing anything

```bash
pnpm audit                             # or: npm audit / bun audit
osv-scanner scan source -r .           # every lockfile kind, incl. pubspec.lock, go.sum (brew install osv-scanner)
node <skill>/scripts/ioc-check.mjs . <skill>/briefs/<date>-iocs.txt ~/.cache/security-sunday/<date>-gh-malware.txt
```

Also look for worm droppings: hooks you do not recognise in `.claude/settings*.json` or
`.vscode/tasks.json`, and files named in the brief (this month: `setup.mjs`, `Math_Symbol.js`,
`math_init.js` outside `node_modules`).

Keep the counts (critical / high / moderate) for the log. An IOC hit is an incident, not an
update: stop, tell the user, and do not run install or any script in that repo.

The audits only know GitHub's global database. An advisory published in the package's own repo
(better-auth GHSA-965c-763c-88jm, React GHSA-xqc2-xf4c-x3h3 on 2026-10-25) is missed by both:
check every brief entry that names one of your deps against the lockfile by hand
(`gh api repos/<owner>/<repo>/security-advisories/<GHSA id>` gives the affected ranges), and
read each one's condition against the code (better-auth GHSA-fvxx-76fc-893x only with
`cookieCache` on; GHSA-4wq4-2ppv-q3hg only where `expo()` is registered). The brief misses
transitive advisories only the audit finds: read the audit too. Undici's batches (Dec 4)
are also repository-only: check its ranges by hand. A release-age check needs the registry's
full document: the abbreviated one (`application/vnd.npm.install-v1+json`) has no `time`.
`ioc-check.mjs` reads npm-family lockfiles only: for `uv.lock` or `requirements*.txt`, compare
the package names with the IOC lists in a short `python3 -I` script (a zsh `for` over
`${(f)…}` stops at Claude Code's safety prompt, which nobody answers in an unattended run).
osv-scanner on an unpinned `requirements.txt` reports the lower bounds of transitive deps as if
installed: noise, not findings.

### 4. Update

- **Patch and minor: all of them.** `pnpm update -r` (within ranges), then `pnpm outdated -r`
  for pinned versions and bump each to the newest of its own major. Keep each specifier's
  style: exact stays exact, `^` stays `^`. npm: `npm update` + `npm outdated`; bun:
  `bun update` + `bun outdated` (at a bun workspace root, `bun update` moves transitive
  packages but leaves the workspaces' direct ones: set those in each `package.json` and
  `bun install`; `bun outdated` shows an exact pin with Update = Current: read Latest and age it
  with `newest.mjs`). `pnpm update -r` rewrites major-only ranges (`^4` becomes `^4.3.3`) and
  `link:./vendor/…` to `link:vendor/…`: put them back. On pnpm 12 the lockfile holds two YAML
  documents: when `pnpm install` then says "Already up to date" and `--frozen-lockfile` fails
  "specifiers don't match", edit the `specifier:` lines of the second document's `importers:`
  by hand. A patched dependency with a newer in-range version fails `pnpm update` with
  ERR_PNPM_UNUSED_PATCH: dry-run the patch on the new tarball (`patch -p1 --dry-run`), rename
  it, update `patchedDependencies` and the specifier, then update. A paused app in the
  workspace keeps its ranges: `--filter '!<app>'`. Folders outside the workspace that get copied (a `templates/`
  scaffold) are never updated: bump their pins by hand to match the apps. Where every pin is
  exact, `pnpm update` changes nothing direct: `node <skill>/scripts/newest.mjs name@current …`
  lists the version to take (`pnpm outdated --format json` mixes `[WARN]` lines into stdout).
  `pnpm outdated` reads `node_modules`: in a checkout not installed since the last pull, run
  `pnpm install --frozen-lockfile` first or it lists last week's versions.
- **Sets move together.** Packages released as a set get one version by hand: every `@trpc/*`
  (including `@trpc/react-query`, deprecated after 11.28.5 so `outdated` stops there),
  `@tiptap/*`, and `@types/react` in every workspace package (a hoisted old copy fails with
  "`Ref<X>` is not assignable to `Ref<X>`"). Expo apps take the versions in
  `expo@<v>/bundledNativeModules.json` of the installed, age-checked `expo`, not each package's
  latest. `npx expo install --check` asks Expo's API for the newest SDK patch whatever its age
  (expo 58.1.3 at 40 hours): what it wants that is under 48 hours old is "held", not work.
  A project-pinned `@expo/fingerprint` that the project leaves out of `expo install` on purpose
  keeps its pin; otherwise it follows the one `expo` depends on. Packages the SDK pins are
  "held", not "left". Any native module bump means a new dev client
  and a store build: say so. A stripe-node minor can move its pinned API version, which fails
  typecheck where the code pins `apiVersion` (`stripe@<v>/cjs/apiVersion.js`): an "Update
  blocked" card, not a fix.
- pnpm 12 prints "Packages awaiting approval: … skills" for packages that ship agent skills
  (@trpc/*, posthog-js, expo-sqlite): approve none, like build scripts.
- **Vendored copies keep their old version strings.** Next 16.4.3 bundles React as
  `19.3.0-canary-…` with the 19.3.1 fix inside: check for the fixed code, not the version.
- **Majors** only when a CVE is fixed only in the new major, or when the change is trivial
  (no breaking notes that touch our code, all checks pass). Everything else goes in the report
  under "majors left", with one line on what it would take. Read the peer ranges first
  (`npm view <pkg>@<v> peerDependencies`): a wrapper often caps the major (typescript-eslint 8.72
  allows TypeScript < 6.1, trpc-to-openapi 3.3 wants zod-openapi ^5, eslint-config-next's react, import and jsx-a11y
  plugins cap eslint at 9), and that is "blocked upstream", not work left.
- **Transitive CVE with no fixed parent:** an override (`overrides` in `pnpm-workspace.yaml` or
  `pnpm.overrides`; npm `overrides`) to the fixed version, with a comment naming the CVE. Remove
  overrides that are no longer needed. A parent that is unmaintained but never loads the
  vulnerable package can get a scoped override (`"<parent>>esbuild": ^0.25.12`). An override
  follows its parent's major: when the parent moves to a new major of the package (wrangler
  4.173 to undici 8), an override still pinned to the old major forces it back; point it at the
  new major's fixed version.
- **Read the audit's paths after updating.** `pnpm update` keeps a transitive version its
  parent's range still allows (fast-uri 3.1.7 under ajv) and a peer it once auto-installed
  (next 16.3.5 under better-auth, an optional peer). A temporary override, `pnpm install`,
  remove it, `pnpm install` again moves the first and drops the second, with no override left.
  A peer pnpm installed by itself that the override does not move: add it as a direct
  dependency for one install, then remove it (an Expo app's `@react-native/metro-config`
  pulled to 0.89 next to react-native 0.88, after `pnpm update` or `pnpm add` of an SDK set: a
  temporary override did not hold on pnpm 12.29-12.30).
  `pnpm update -r --depth Infinity <names>`
  refreshes transitive packages without touching direct versions. A new optional peer that
  pnpm resolves from another workspace member (React Native pulled into a web app) is cut with
  a `'<pkg>>peer': '-'` override.
- pnpm before 11.28.8 reads `--config.<key>=<number>` as a string (it crashes or idles), so
  put numeric settings in `pnpm-workspace.yaml`. When every agent installs at once the registry
  is slow: add `fetchTimeout: 600000` (and `fetchRetries`) there for the run and take them out before
  committing; `minimumReleaseAge` stays.
  To wait on an install, wait on your own process id: `pgrep -f "pnpm update"` also matches
  other agents' runs.
- **Two-day release age, permanent.** Every project refuses versions published less than 48
  hours ago (compromised releases are usually pulled within a day). Add it if it is missing,
  set it explicitly even where the manager has a default (pnpm 11 defaults to one day), and
  commit it with the updates:

  | Manager | File | Setting | Exempting one fresh CVE fix |
  |---|---|---|---|
  | pnpm ≥10.16 | `pnpm-workspace.yaml` (create it in a single-package repo) | `minimumReleaseAge: 2880` (minutes) | `minimumReleaseAgeExclude: ['next@16.4.3']` |
  | npm ≥11.10 | `.npmrc` | `min-release-age=2` (days) | `min-release-age-exclude=next` |
  | bun ≥1.3 | `bunfig.toml` | `[install]` `minimumReleaseAge = 172800` (seconds) | `minimumReleaseAgeExcludes = ["next"]` |
  | yarn ≥4.10 | `.yarnrc.yml` | `npmMinimalAgeGate: 2880` (minutes) | `npmPreapprovedPackages: ["next"]` |
  | uv ≥0.9 | `pyproject.toml` | `[tool.uv]` `exclude-newer = "2 days"` | — |

  Exempt only a CVE fix newer than 48 hours, pinned to that version where the manager allows it,
  with a comment naming the CVE; remove the exemption the next Sunday. Never lower the age. A
  manager or pinned version without the setting (Flutter, Go, Python, an older pnpm): say so in
  the report and apply the rule by hand: skip versions newer than 48 hours. Flutter:
  `flutter pub upgrade --dry-run`, each changed version's `published` from
  `https://pub.dev/api/packages/<name>`, then `flutter pub upgrade <all but the young ones>`.
  Python with uv: `uv lock --upgrade` also takes majors, so `uv lock -P <pkg> …` for the patch
  and minor ones only, then `uv sync --locked --python <current 3.x>`; install an
  interpreter with `uv python install --no-bin` (without it, a `python3.x` link in
  `~/.local/bin` takes over the Mac's PATH).
- **Install scripts:** pnpm 10+ blocks dependency build scripts; do not add a package to
  `onlyBuiltDependencies` / `allowBuilds` without saying why in the report.
- A pnpm pinned only in a Dockerfile (`npm install -g pnpm@…`) is bumped with the rest; no
  `packageManager` is added unasked.
- `packageManager`: newest patch/minor of the same major. Vercel installs with that pin (its
  build log: "Detected `pnpm-lock.yaml` version 9 generated by pnpm@11.x from
  package.json#packageManager"); with no pin it picks pnpm from the lockfile's version, which
  can be older than the install-time fixes (10.34.5 / 11.11.0): add the pin. Flutter: `flutter pub upgrade`
  (in constraints); Go: `go get -u=patch ./... && go mod tidy`; Python: the lock tool's upgrade.

### 5. Node runtime, when the brief says a fix needs it

Bump every place the version lives, to the patched release of the same line (or the next LTS
when the line is EOL): `.nvmrc` / `.node-version` / `.tool-versions`, `engines.node` (Vercel
reads its Node major from it, or from the project settings), each Dockerfile `FROM node:…`
(a major-only tag such as `node:24-bookworm-slim` gets the patch on a rebuild with `--pull`;
an exact tag must be edited), `node-version` in `.github/workflows/*`, and Bun's version if pinned.
An image built by `docker/build-push-action` without `pull: true` keeps a cached base, so a
floating tag never moves: add it. When the deploy cannot run here, a local `docker build --pull`
(OrbStack) and `node --version` in the image check the new pins in about a minute.

### 6. Check

`install` → `typecheck` → `lint` → `test` → `build`, using the commands in the inventory
(`checks`). A failure caused by an update: fix it if small, otherwise revert that one package
and list it. When a framework moved (Next, React, Vite, TanStack, Electron) or you are unsure,
start the dev server, load two or three pages (`curl -fsS` or a headless browser), and stop it.
Never `next start` a local build of an app with `.env.production`: it talks to production. Use
the dev script on a port nobody else uses (a site gate set to empty for gated pages), and build
in a worktree with CI's dummy env, not a copied `.env.production` (prerender reads it). Since
Next 16.5.1 the dev server writes a `nextjs-agent-upgrade` block into `AGENTS.md`, which an agent
under kururu cannot revert (AGENTS.md writes are the owner's): start the dev server in your
worktree, never the main checkout, so the block goes with the worktree. Start it with the
project's own dev script and flags (`--turbopack` where it uses it: plain `next dev` can 500
every page). Where one package has known typecheck failures, run turbo with
`--continue`, or the stop hides the other packages' results. A
monorepo whose packages typecheck against each other's built `dist` needs `build` before
`typecheck` in a fresh worktree. Run `expo lint` only where an ESLint config is tracked: in a
project without one it writes one and adds packages. A dependency-free SwiftPM project is
`swift build` and `swift test`, with the toolchain version logged. Before a better-auth bump,
compare `getAuthTables({ plugins })` from `better-auth/db` between the two versions, with the
app's own plugins: equal tables mean no migration (`@better-auth/mcp` needs `resource: "<url>"`
or it throws and its tables drop out silently; `admin({})` without the app's `adminRoles`; read
the version from `node_modules/better-auth/package.json` on disk, since its `package.json` is
not exported). A pg-boss minor: on the scratch database start the old version
(`createRequire('<main checkout>/package.json')`), create the queues and send a job, then start
the new build and check `pgboss.version` and that the job completes (`pgboss.bam` at `pending`
right after start is its background index build, not a failure).
Flutter: `flutter analyze && flutter test` (no `test/` folder: skip it and report "no tests");
say whether the change needs a new app build. An app
that pins Firebase for iOS (pasapy) also runs `fvm flutter build ios --simulator` after
`pub upgrade`: it can rewrite `ios/…/Package.resolved`, which goes in the commit. Every app with
an `ios/` folder builds once (`flutter build ios --no-codesign --release`): analyze passes while
`pod install` fails (through `ios-q run build`, like every iOS build on the Mac). "Specs … required a higher minimum deployment target", or `pod install` refusing a plugin's new pod range (posthog_flutter), right after a plugin
bump usually means `Podfile.lock` still pins the old pod (seen once: Firebase 12.19.0 against the
plugin's 12.19.3): `cd ios && pod update <Pod> --no-repo-update`, never a raised target, and
commit `Podfile.lock`. `--no-repo-update` also gets past the CDN's "Error in the HTTP2 framing
layer" (trunk redirects to `cdn.jsdelivr.net/cocoa/Specs/…`; `curl -L` fetches a missing spec).
A Flutter upgrade to 3.47 moves an iOS project to Swift Package Manager on its first build
(`Podfile.lock` shrinks to `Flutter`, `project.pbxproj` and `swiftpm/Package.resolved` change),
which drops every `post_install` setting in the Podfile (a geolocator flag, for one). Where the
Podfile sets anything, keep CocoaPods: `flutter: config: enable-swift-package-manager: false` in
`pubspec.yaml`, then `git checkout` the migrated files.

An update that migrates a database when it starts (pg-boss minors move its schema; a package's
own migrations) is checked against a scratch database (`createdb <name>_ss_<date>`, migrate,
seed, run, drop it), never the shared dev database the other branches use. Point every database
variable the app reads at it (`DIRECT_URL` and the like, not only `DATABASE_URL`) and check with
a table count on the scratch database before the first run. Say in the PR what
migrates and what the next agent runs after the merge.

Electron apps: on a slow link electron-builder's download of the Electron zip times out after
10 minutes. Fetch `electron-v<v>-darwin-arm64.zip` and `SHASUMS256.txt` from the GitHub
release yourself (parallel `curl -r` ranges help), check the sha256, and put both in
`~/Library/Caches/electron/<sha256 of "https://github.com/electron/electron/releases/download/v<v>">/`.
To confirm an installed app, launch it once with `--remote-debugging-port=<port>`, read
`navigator.userAgent` and the page text over CDP, then relaunch it plain.

### 7. Commit and push

One commit: `security sunday: YYYY-MM-DD`, body listing the bumps that matter, the CVEs closed
and anything reverted. Push the way the inventory's `push_policy` says:

- `direct`: push the default branch.
- `pr-only`: branch `security-sunday/YYYY-MM-DD`, push it, `gh pr create`, link it in the report.
- `ask`: commit (if the project allows git) and ask the user before pushing.

### 8. Check the deploy

By `deploy.target` in the inventory:

- **vercel**: the deployment for the commit reaches Ready (`gh api
  "repos/<o>/<r>/deployments?sha=<full sha>"`, a short sha matches nothing, + statuses, or
  `vercel ls`), then the production URL and `health` answer 200. `vercel inspect <url> --logs`
  shows the pnpm and Node it used. `vercel link` (needed by `vercel env ls`) pulls a
  `.env.local`: link a scratch folder, never the repo, and delete that file. In a monorepo
  with `turbo-ignore`, a docs-only push ends each project's build "Canceled": that is the
  ignore step, not a failure. A git-less CLI deploy carries no sha: match `vercel inspect`'s
  created time against the commit times to know what is live.
- **dokploy**: by `deploy.local` when the inventory gives one (the project's own script or a
  Dokploy deploy, read its doc first). Otherwise the GitHub Actions run is green (`gh run watch`), the Swarm service runs the new
  image (`ssh nytojara-vps docker service ps <service> --no-trunc | head -3`), `health` is 200.
  During the rollover `journalctl -t <tag>` mixes the old task's lines with the new one's (the old
  worker's SIGTERM reads like the new one dying): read `docker logs` of the new container.
- **none / app store / releases**: say what the user has to ship by hand.

A project that moved off Vercel may still have its old Vercel project serving the custom domain
to anyone who asks Vercel's IP, with an unpatched build: `curl --resolve
<domain>:443:76.76.21.21 https://<domain>/<health>`. If it answers, patch it too
or ask the user to delete that project (pasapy's was, on 2026-10-25).
The other way round, a retired project whose Vercel project is gone can leave DNS pointing at Vercel, which another
account can claim: ask the zone's nameserver (`dig @<ns> <name> +norec`, and a random subdomain
for a wildcard) and put any record still pointing at a shared host under "Needs the user".

A domain that moved (a cutover, a host newly proxied by Cloudflare, a new firewall or bot
setting) is checked with `crawlers.md` right after the move. The proof is Cloudflare's log of
the real Googlebot getting 200 on a page. A Googlebot user agent sent from the Mac proves
nothing: that is how Pasapy's search traffic was blocked for nine days in October 2026.

A failed deploy: report it with the log lines. Rollbacks on the VPS follow `hosts.md`.

### 9. Log and report

Append to the project's `docs/security/log.md` (create it, with a `# Security log` heading),
in the same commit as the updates when you can. A deploy made from the Mac after the push gets
a second, docs-only commit with its result (and a line in the project's own deploy log, where
it keeps one):

```markdown
## YYYY-MM-DD — security sunday
- Audit before: 0 critical, 2 high, 5 moderate. After: 0 / 0 / 1 (why it is left).
- Updated: next 16.3.4 → 16.3.7 (CVE-…), 41 others patch/minor.
- Release age: 2880 min (added today / already set). Exemptions: none.
- Node: 24.18.0 → 24.22.x in .nvmrc, Dockerfile, ci.yml.
- Majors left: tailwindcss 4 → 5 (config rewrite).
- Deploy: <url> healthy at HH:MM (commit abc1234). / PR #12.
```

Then fill the project section of `report-template.md` and return it as your final message.

## Improving the skill

Every report ends with "Skill changes": a command that was wrong, a step that was missing, a
project rule the inventory did not know. The coordinator folds them into these files, bumps the
plugin version in `plugin.json`, and commits. Keep each file short and procedural.
