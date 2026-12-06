# The weekly Apps run

One unattended run, Sunday afternoon, after the Machines run (`machines.md`). It is the
coordinator of `SKILL.md` ("Who does what") for every project in the inventory, with three
differences: the hosts and the Mac were the morning's run, deploys go end to end, and no
GitHub Actions minute is spent.

## The coordinator

1. **Wait for the morning.** `~/Documents/Kururu/reports/weekly-machines/<today>.md` exists.
   Not yet: look every ten minutes for up to two hours, then go on and say so.
2. **The brief:** this morning's, `~/Documents/Kururu/reports/security-briefs/<date>.md`,
   written by the Machines run. Missing: write it there, by `SKILL.md` "Writing the brief",
   with the IOC lists.
3. **The projects:** every inventory entry whose `push_policy` is not `skip`. Its workspace is
   the one whose root is the project's `path` (`scripts/kururu-board.mjs ids`).
4. **Trust first:** `kururu-board.mjs trusted <path>`. An untrusted folder stops its agent at
   Claude Code's trust question, which only the owner answers: skip the project and list it
   under "Needs the user" ("open Claude Code in <path> once and trust it").
   **Since kururu's KUR-583 (2026-12-06)** the loopback `/mcp` answers only the profile's live
   Kuru conversation with its key: from an automation every `kururu-board.mjs` verb fails with
   "that is not this profile's Kuru", and `add_card` with `run` / `start_agent` in a turn the
   owner did not start wait for his press anyway. `add_followup` works only for an agent started
   from a card. Until the owner decides how this run starts agents, the 2026-12-06 run started
   each project agent as a Claude Code subagent of the coordinator (the same body, the same
   model) and listed every card in the summary under "Cards to file". Count the agents still
   running before starting the next.
5. **One agent per project, at most three at a time** (installs and builds share the Mac):
   - with a workspace: `kururu-board.mjs card --workspace <path> --title "Weekly apps <date>:
     <project>" --body-file <body> --run --launcher claude:claude-opus-5-5`;
   - without one: `kururu-board.mjs agent --workspace Configs --cwd <path> --prompt-file
     <body> --launcher claude:claude-opus-5-5 --name "Weekly apps <date>: <project>"`. Its
     cards (majors, blocked updates) go on the Configs board, the project's name in the title.

   The body: *"Run the security-sunday skill for <project> (SKILL.md, "Updating one
   project"), with the weekly run's rules in apps.md. The brief is briefs/<date>.md. Nobody is
   watching: never ask, decide by those rules or stop and say why. Your final message is the
   project's report (report-template.md)."*
6. **Wait** with `kururu-board.mjs wait <ids>`, again and again. A `blocked` agent is asking:
   read its screen (`read <id> --screen`) and answer from these rules (`send`), or tell it to
   decide by them or stop and report. One still working after two hours: note what its screen
   shows, leave it running, start the next.
7. **Read each report** (`read <id>`). Its card goes to Done when it says done and lists
   nothing for the owner; otherwise it stays in Review, which is the owner's Needs.
8. **Summary** to `~/Documents/Kururu/reports/weekly-apps/<YYYY-MM-DD>.md` (the Sunday summary
   of `report-template.md`). Inventory changes into the inventory file. Skill changes into these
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
  Actions`, with the one command that ships it. Before a fallback builder (a build on the VPS),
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
- **Electron apps:** the run commits and pushes; a new Mac
  release is a card only when an Electron or Chromium CVE is fixed, never built here.
- **Mobile app store builds are never made.** Say whether the update needs one.

## A dry run

When the automation's text says "dry run": change nothing. No install that rewrites a lockfile
outside a scratch copy, no commit, push, PR, deploy or card. Audit, list what would be updated
and what would be a card, and write the report under `weekly-apps/<date>-dry-run.md`.
