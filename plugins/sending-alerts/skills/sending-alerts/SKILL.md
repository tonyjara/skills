---
name: sending-alerts
description: The one standard for how a program sends an alert, a warning, a status or a heartbeat to the owner's kururu business box (its "door", POST /hooks/in/<source>), the router that wakes the employee who handles it. The signal shape, one source per stream, the key from the vault, retries with a durable local queue that holds alerts while the box is unreachable and sends them when it is back, de-duplication by key and clears, beats, what Discord is for, the dead man's switch, and testing with a TEST event. Read it before adding, changing, moving or reviewing anything that reports a failure or a health state: a monitor, a cron or timer script, a worker's error path, a webhook to the box, "send an alert", "notify on failure", "post a signal", "add a source", "Discord alert", "healthchecks", "outbox", "the box was down and we lost alerts", or a new project that needs alerting.
---

# Sending alerts

Every program that tells the owner something went wrong (or went right, or is
still alive) does it the same way. The receiving side is kururu's box door
(kururu `docs/boxes.md`, "The door" and "Events"); this skill is the sending
side. The owner's own values (the box's address, its sources, which vault item
holds which key, which senders exist and where they run) are his facts, never
in this skill: in kururu, `facts/alerts.md` in the owner's personal folder.
Read it first.

## The shape of the system

- **The box is the one router.** A sender posts to the box; the box keeps the
  event, opens or closes a problem, and wakes the employee who watches that
  source. A sender never decides who reads it, and never posts to an agent,
  the planner or a person directly.
- **"Needs you" is the owner's pager.** Employees escalate there. A sender
  does not page the owner.
- **A dead man's switch watches the box.** The box pings an outside check
  every few minutes; when the pings stop (box, power, internet or tunnel
  down) the outside check alerts on its own. So a sender does not need its
  own fallback for "the box is down": it needs a queue (below).
- **Discord hears one thing**: that the box is down, from the dead man's
  switch. Senders never post to it (below).

## The signal

`POST https://<box door>/hooks/in/<source>`, `Content-Type: application/json`:

```json
{"signals": [{
  "id": "vps-monitor:disk:/:2026-12-03T14:05:00Z",
  "kind": "problem",
  "severity": "critical",
  "key": "disk:/",
  "title": "Disk / at 96%",
  "detail": "18 GB free of 400 GB; grew 9 GB in the last hour",
  "at": "2026-12-03T14:05:00Z",
  "numbers": {"used_pct": 96}
}]}
```

| Field | Rule |
|---|---|
| `id` | Required, ≤ 200. **Stable for the happening**: the same alert sent twice (a retry, a resend after a restart) has the same id, and the box keeps it once. A different happening has a different id. `<source>:<key>:<at>` is the house pattern |
| `kind` | `problem`, `clear`, `event`, `summary` or `beat` |
| `severity` | `critical` (someone should act now; wakes by default), `warning` (look at the next round), `info` (a record). Defaults to `info` except on a `problem`, where it is required |
| `key` | Required on `problem` and `clear`, ≤ 200. Names the **condition**, not the occurrence: `disk:/`, `service:web`, `backup:pg-globals`. The same condition always gets the same key |
| `title` | Required except on a `beat`, ≤ 300. Says what is wrong in the owner's language |
| `detail` | ≤ 4,000. What an employee needs to start: numbers, the service, since when. No customer data, no secrets (the box masks e-mails, IPs and token-shaped text anyway) |
| `at` | ISO time **of the happening**, not of the send: a queued alert sent two days late still says when it happened |
| `numbers` | Up to 20 named finite numbers |

Limits per request: 20 signals and 64 KB (batch to ~48 KB for room). Per
source: 60 requests a minute, 2,000 events a day. One bad signal refuses the
whole request (400, naming `signals[i]`).

### Problems, clears and de-duplication

- Send a `problem` when a condition starts, when it gets worse, and as a
  reminder at most hourly while it lasts. The box adds each to the open
  problem of that `key` (count, newest title, worst severity); a reminder no
  worse than before does not wake anyone again.
- Send **one `clear`** with the same `key` when it is gone. Every `problem`
  has a way to be cleared; a sender that cannot tell when a problem ends uses
  `event` instead.
- `event` is something that happened and needs no clearing (a run ended, a
  deploy finished). `summary` is a periodic digest.
- **Beats.** A source the owner gave a rhythm (hour, day, week) must hear
  from its sender at least once per rhythm. With nothing to say, send a
  `beat` (`{"id": "<source>:beat:<at>", "kind": "beat"}`): the box then
  knows silence means the sender is dead, and raises `kururu:silent` itself.

## One source per stream

A source is one sender talking to one audience: `vps-monitor`,
`shop-health`, `crawler`. Two programs never share a source (their
ids, beats and silences would mix), and one program with two audiences (the
platform's health and the posting results) uses two sources.

- A name is `[a-z][a-z0-9-]`, 32 at most; it is part of the address.
- **The owner makes it** (Chats → the box → Events → New source: name, what
  it sends, shape `signal`, rhythm). That press asks him for the source's key
  in the box's vault (`sources/<name>`). Never make or name a key yourself.
- Who watches it and what wakes is set on the box, not in the sender.

## The key, from the vault

- The sender authenticates with the source's key as
  `Authorization: Bearer <key>`, plus, when the box's hostname sits behind
  Cloudflare Access, the sender's service token as `CF-Access-Client-Id` and
  `CF-Access-Client-Secret`.
- The values reach the sender's config (an env file on a host, the deploy
  platform's environment) **without passing through an agent**: the owner
  pastes them through `vault ask` (with `--env` when the config is a local
  file), and an agent that must place them elsewhere does it with
  `vault run --secret ITEM=VAR -- <command>`, never reading them.
- In the facts and in code, name the vault item, never the value. Never log
  the key, the Access secret, or a full request's headers; never put either
  in a URL.
- Config unset means the box copy is off: the program runs normally and
  says once, at start, that box alerts are not configured.

## Delivery: retries and a local queue

The box lives where the power can go. An alert that cannot be delivered now
must wait and arrive later, in order, once.

1. **Queue first, send second.** An alert is written to a durable local
   queue (a file under the program's state folder, a table in its database)
   before any network call. The program's real work never waits on the box:
   enqueueing is a local write, and a send has a short timeout (≤ 10 s).
2. **Durable and bounded.** The queue survives a restart, a deploy and a
   reboot. It holds at least **7 days** (more is fine) and a bounded count;
   past either, the oldest go first, with a log line, and the next delivery
   carries one `warning` event saying how many were dropped.
3. **Oldest first, in batches** within the limits above, until the queue is
   empty or the box refuses.
4. **What counts as delivered**: a `200` whose JSON body has `kept`,
   `duplicates` or `paused`. A 200 with any other body (an Access login
   page, a captive portal) is **not** delivered. Never follow redirects
   (Access answers an unauthenticated request with a redirect).
5. **What drops a signal**: `400` (a bad signal: drop only the one it names,
   log why, send the rest) and `413` (too big: split, or drop a single
   signal that is too big alone). Nothing else drops anything.
6. **Everything else keeps the batch** for the next try: `401` (the key may
   not be pasted yet: log it loudly once), `403`, `404`, `429`, `5xx`, a
   Cloudflare error page, DNS failure, refused, timed out.
7. **When to try again**: the box's `Retry-After` (seconds or a date) when
   given, capped at one hour; otherwise within five minutes, backing off to
   at most 30 minutes while the box stays away. A new alert does not jump the
   wait unless the program restarted.
8. **One sender at a time** drains a queue (a file lock, a database lock,
   the cluster's leader), so two copies never send the same batch twice at
   once. Duplicates are harmless anyway: same id, kept once.
9. **Say how it is**: the program's status or health output shows how many
   wait, since when the box has refused, and the last delivery.

`references/sender-checklist.md` has the checklist and a minimal sketch.

## What Discord is for

Only the dead man's switch: the outside check posts "the box is down" there,
because the box cannot report its own death. **A sender never posts an
alert, a summary or a test to Discord** (the owner, 2026-12-04): the box is
the record and the router, and "Needs you" is the pager. While the box is
away, alerts wait in their senders' queues; the switch has already told the
owner why. Don't add a Discord, Slack, Telegram or e-mail copy to a sender
as a fallback. If the owner wants one somewhere, it is his decision and goes
in his facts as an exception.

## Testing with a TEST event

Every sender has a one-line way, written in its repository's docs, to queue
a TEST event through its normal queue (a `--test` flag, a script, a command
in its container):

```json
{"id": "test:<source>:<at>", "kind": "event", "severity": "info",
 "title": "TEST from <sender>", "detail": "<why: which change, by whom>", "at": "<now>"}
```

An id starting `test:` is kept and shown on the box, and never wakes anyone.
A TEST goes to the box only.

A sender is done when this passed:

1. With the door refused or blocked (the box's tunnel stopped by whoever may,
   or in a dev run the address pointed at a closed port), queue a TEST: the
   command succeeds, nothing in the program fails, the status says 1 waiting.
2. Open the door: within the retry interval the TEST arrives once (the
   box's Events tab, the source's "last heard", or Kuru's `box_events`), and
   the status says 0 waiting.
3. Restart the program while a TEST waits, then open the door: it still
   arrives.

## Senders that cannot queue

A third-party service that posts straight to the box (an uptime checker's
webhook, a payment provider) has no queue we control. Write it in the
owner's facts as an exception, with what covers it: the vendor's own
retries, its e-mail, and an employee reading the vendor's API on its
rounds. What it sends while the box is down may be lost; say so there.

## Changing or adding a sender

1. Read the owner's alert facts and this skill; find the sender's existing
   queue before writing one.
2. Ask the owner for a source (or reuse the stream's), and for the key and
   Access token in the sender's config (`vault ask`).
3. Build to the rules above; test the queue in code (a refused door, a 400
   on one signal, a 200 without `kept`, a `Retry-After`, a restart).
4. Deploy, run the TEST procedure, and record the sender in the owner's
   alert facts: source, where it runs, its config and vault items, its queue,
   its test command.
