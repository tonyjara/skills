# The weekly Apps run

One unattended run, Sunday afternoon, after the Machines run (`machines.md`). It is the
coordinator of `SKILL.md` ("Who does what") for every project in the inventory, with three
differences: the hosts and the Mac were the morning's run, deploys go end to end, and no
GitHub Actions minute is spent.

## The coordinator

1. **Wait for the morning.** `~/Documents/Kururu/reports/weekly-machines/<today>.md` exists.
   Not yet: look every ten minutes for up to two hours, then go on and say so. A run kururu
   restarts late (the Mac was offline: both automations ended on "Can't reach the API server")
   may start beside the Machines run: the same wait holds.
   A 404 or `DEPLOYMENT_NOT_FOUND` on a project is read against its board and
   `docs/shutdown-inventory.md` first: a retired project goes to `skip` in the inventory.
2. **The brief:** this morning's, `~/Documents/Kururu/reports/security-briefs/<date>.md`,
   written by the Machines run. Missing: write it there, by `SKILL.md` "Writing the brief",
   with the IOC lists.
3. **The projects:** every inventory entry whose `push_policy` is not `skip`. Its workspace is
   the one whose root is the project's `path` (`scripts/kururu-board.mjs ids`).
4. **Trust first:** `kururu-board.mjs trusted <path>`. An untrusted folder stops its agent at
   Claude Code's trust question, which only the owner answers: skip the project and list it
   under "Needs the user" ("open Claude Code in <path> once and trust it").
   **Since kururu's KUR-602 (2026-12-07)** `kururu-board.mjs` talks to `/mcp/run`, which
   answers this run's own terminal by its key: cards are filed and run, and agents started,
   with no press of the owner's (his yes of 2026-12-07). It works only from the automation's
   own run, not from the agents it starts. A shell with a command and words into an agent this
   run did not start are refused: those go to the owner's Needs. (The 2026-12-06 run, before
   this, used Claude Code subagents instead.)
5. **One agent per project, at most three at a time** (installs and builds share the Mac):
   - with a workspace: `kururu-board.mjs card --workspace <path> --title "Weekly apps <date>:
     <project>" --body-file <body> --run --launcher claude:claude-opus-5-6`;
   - without one: `kururu-board.mjs agent --workspace Configs --cwd <path> --prompt-file
     <body> --launcher claude:claude-opus-5-6 --name "Weekly apps <date>: <project>"`. Its
     cards (majors, blocked updates) go on the Configs board, the project's name in the title.

   The body: *"Run the security-sunday skill for <project> (SKILL.md, "Updating one
   project"), with the weekly run's rules in apps.md. The brief is briefs/<date>.md. Nobody is
   watching: never ask, decide by those rules or stop and say why. Your final message is the
   project's report (report-template.md)."* Add the brief's real path, the IOC lists, the
   owner's allowances and limits from the automation's text, and: *"Do not file cards: list
   each under 'Cards to file' (title and a two-line body), leaving out one already open on the
   board."* The board script answers only this run, so the coordinator files them (step 7).
6. **Wait** with `kururu-board.mjs wait <ids>`, again and again. A `blocked` agent is asking:
   read its screen (`read <id> --screen`) and answer from these rules (`send`), or tell it to
   decide by them or stop and report. One still working after two hours: note what its screen
   shows, leave it running, start the next. An agent that ended its turn to wait on its own
   background job ("STATUS: working") makes `wait` return at once: leave it out of the list and
   read its screen every ten minutes. Words that cannot wait for its turn to end (another
   session's "hold deploys to the VPS until …") go with `send <id> --text … --now`. A Claude
   Code permission prompt ("Do you want to proceed?") is the owner's: kururu holds a `send` while
   it shows, and Claude Code declines it by itself after two minutes, so wait that out.
7. **Read each report** (`read <id>`). Kuru moves its card (`move` to Done is refused): one that
   says done and lists nothing for the owner goes to Done; otherwise it stays in Review, which
   is the owner's Needs. File its
   "Cards to file" with `kururu-board.mjs card --workspace <path>` (it skips a live card of the
   same title); something only the owner can do (a leaked secret to rotate) goes to `--needs`.
8. **Summary** to `~/Documents/Kururu/reports/weekly-apps/<YYYY-MM-DD>.md` (the Sunday summary
   of `report-template.md`). Inventory changes into the inventory file. kururu holds each edit of
   the inventory and of `SKILL.md` for the owner's yes and refuses a fourth while three wait: put
   all of the inventory's in one Write of the whole file (Read it whole first), `SKILL.md`'s in
   one Edit, and list in the summary what is still held. Skill changes into these
   files, the plugin version bumped, and only those files and the IOC list committed (never
   the brief: it names our projects), pushed, then `git pull --ff-only`. The push hook refuses
   our names: write the skill generically and reword when it refuses. A file that already held someone's uncommitted edits
   before the run is left uncommitted, and the summary says so.
9. **The final message:** a few lines and the `RESULT:` line.

## Each project, in this run

On top of `SKILL.md` "Updating one project". The project's own rules still win.

- **What to update:** every patch and minor, past the project's release age; a major only when
  a CVE is fixed only there.
- **A major not done** is a card on the project's workspace, title `Major: <pkg> <from> →
  <to>` with no date, made by `kururu-board.mjs card --workspace <path>` (it skips one already
  open). Next, Expo SDK, React Native, Flutter, Electron, Node and Postgres are always cards.
- **An update that breaks a check** and has no small fix: revert that one update, keep the
  rest, and make a card `Update blocked: <pkg> <from> → <to>` with the failing lines.
- **Checks run on the Mac:** install, typecheck, lint, build, and tests where the project has
  them. Never `gh workflow run`, never wait on an Actions run, never let CI do a check.
- **No Actions minutes.** A workflow costs minutes when it runs on GitHub's runners in a
  private repo. Those commits carry `[skip actions]` in their message, which keeps GitHub from
  starting push and pull_request workflows. A self-hosted runner and a public repo cost
  nothing, but the automation's own text (2026-12-06: "every pushed commit carries [skip
  actions]; no gh workflow run") wins: every pushed commit carries it, whatever the runner. A
  `deploy.local` that dispatches a workflow (`gh workflow run`, or a script that waits for a
  workflow's image and starts one when there is none) is Actions too: read the script before
  running it. A project whose image only a workflow builds therefore pushes, leaves
  production as it is, and makes the card `Deploy waits: <project> deploys only through
  Actions`, with the one command that ships it. Before calling last week's deploy still
  waiting, look at `gh api repos/<o>/<r>/actions/runs`: the owner may have shipped it since.
  Before a fallback builder (a build on the VPS),
  check it has the memory the toolchain needs now (TypeScript 7's `tsc` inside `next build`
  wants more than 4 GiB) and watch it early.
- **Nothing to update:** no commit just for the log (a log-only commit on a branch with the
  owner's unpushed work makes his checkout diverge).
- **Only this run's commits.** A default branch ahead of origin before the run (someone's
  unpushed work) is never pushed: work from `origin/<branch>` in a worktree. Before a deploy
  that is not the push itself (`deploy.local`, a Dokploy deploy, a CLI upload), compare what is
  live with `origin/<branch>`: when it would also ship other undeployed commits or their
  migrations, do not deploy; make the card `Deploy waits: <project> has undeployed commits
  besides the weekly update`.
- **Production the owner promotes** (a `dev` branch that reaches `main` only on the owner's
  word): push the working branch; the summary says the update waits for the promotion.
- **Push and deploy** by `push_policy`: `direct` pushes and deploys; `pr-only` opens the PR
  (its required checks will not have run: say so in the PR) and never merges; `ask` commits
  and does not push.
- **Before a deploy:** the project's own windows from its `push_notes` (no deploy inside them,
  and nothing due on its queue where it has one). A deploy that migrates a schema: `pg_dump -Fc` of that
  database first, by the project's deploy doc, or inside the database's container on its host
  into `/root/pre-migrate/<db>-<date>.dump`. The dump never leaves that host.
- **After every deploy:** the deployment is Ready or the service runs the new image, and the
  `health` URL answers 200. No `health`: the home page answers 200. Loopback only: the `docker
  exec` check its `health` key gives. A failed deploy: the project's rollback,
  then a card.
- **Piled-up Drizzle snapshots** (the owner's yes, 2026-12-22): "Drizzle snapshots" below.
- **Electron apps:** the run commits and pushes; a new Mac
  release is a card only when an Electron or Chromium CVE is fixed, never built here.
- **Mobile app store builds are never made.** Say whether the update needs one.

## Drizzle snapshots

`drizzle-kit generate` writes a full copy of the schema per migration, compares only with the
newest and never removes the rest. After the updates and before the commit, in the checkout or
worktree you are working in:

1. `node <skill>/scripts/drizzle-snapshots.mjs <repo>` (read-only) prints one line per
   migrations folder. `clean` or `no snapshots`: nothing to do. `OTHER LAYOUT` or `NEWEST
   MISSING`: change nothing there, put it in the report. `PILED UP`: go on, folder by folder.
2. **Baseline:** the folder's generate command as it is, with `</dev/null` (it can ask about a
   rename). It must say "No schema changes". If it writes a migration or asks, the schema had
   already drifted: remove only what it wrote, leave that folder alone and report it.
3. **Keep only the newest, from now on:** copy `scripts/drizzle-generate.mjs` into the project
   (one copy serves several apps) and point every script that runs `drizzle-kit generate` at it:
   `node <path to it>/drizzle-generate.mjs <migrations folder> <the options it had>`, the folder
   relative to the package, any `env-cmd` or `--env-file` in front kept. A scaffold folder
   (`templates/`) that new apps are copied from gets the same script line.
   A project that already has such a wrapper keeps its own.
4. **Clear:** run the new generate command. It removes the old snapshots, and must again say
   "No schema changes". Then `drizzle-snapshots.mjs` says `clean`.
5. **Fresh database:** `createdb <name>_snap_<date>` on the local Postgres, point every database
   variable the project reads at it (`SKILL.md` section 6), run the project's local migrate command
   (never a `:prod` one), and check that `drizzle.__drizzle_migrations` (or the table the config
   names) has as many rows as the journal has entries. Drop that database.
6. `git status`: besides the run's updates, only `*_snapshot.json` deleted, the script added and
   the generate line changed. No `.sql` file and no `_journal.json` differs.

Step 4, 5 or 6 fails: `git restore` the meta folder, put the generate line back by hand (a
`git restore` of `package.json` would drop the run's updates), remove the copied script and any
migration it wrote, and report it with the output. Never touch a production database or rewrite history.

**It never causes a deploy.** It goes in the run's update commit, with a body line, and ships with
that. No update this Sunday: commit and push it only where a push deploys nothing (`[skip actions]`
does not stop Vercel or a Dokploy webhook), and run no `deploy.local` for it. Where a push deploys,
leave the project as it was and report "waits for the next update".

The report gets one line per project: `Snapshots: <folder> <n> → 1`, or why not.

## A dry run

When the automation's text says "dry run": change nothing. No install that rewrites a lockfile
outside a scratch copy, no commit, push, PR, deploy or card. Audit, list what would be updated
and what would be a card, and write the report under `weekly-apps/<date>-dry-run.md`.
