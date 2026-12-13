#!/usr/bin/env node
// Board verbs for an automation's run inside kururu, over the server's loopback MCP for runs
// (POST http://127.0.0.1:7717/mcp/run, kururu KUR-602). An agent kururu starts has no Kuru tools
// of its own; this is how the weekly runs make cards, hand them to agents and wait for them.
// kururu answers only the terminal of an automation run that is going, by the key it opened
// that terminal with (the file named by KURURU_AGENT_KEY_FILE), and only for kururu_status,
// cards, add_card, move_card, run_card, start_agent, wait_agent, read_agent and send_agent (to
// agents this run started). Cards and agents need no press of the owner's: the automation is
// his standing yes (2026-12-07). From any other terminal every verb is refused.
// Node built-ins only. The key is read from its file for each request and sent only to kururu
// on loopback; nothing prints it.
//
//   kururu-board.mjs ids                                   workspaces: id, name, root
//   kururu-board.mjs cards [--workspace NAME] [--column C] [--card ID]
//   kururu-board.mjs card (--needs | --workspace NAME) --title T [--body-file F] [--column C]
//                         [--run [--launcher L]]          skips (prints "exists <id>") when a live
//                                                          card with the same title is on that board
//   kururu-board.mjs agent --workspace NAME --cwd DIR --prompt-file F [--launcher L] [--name N]
//   kururu-board.mjs wait AGENT... [--timeout S]           done | blocked | exited | nothing (S: any length)
//   kururu-board.mjs read AGENT [--screen]
//   kururu-board.mjs send AGENT --text T [--now]          --now types it in between the agent's tool
//                                                          calls (urgent); otherwise when its turn ends
//   kururu-board.mjs move (--needs | --workspace NAME) CARD COLUMN
//   kururu-board.mjs trusted DIR                         whether Claude Code trusts DIR (an agent
//                                                          started in an untrusted folder stops at the
//                                                          trust question, which only the owner answers)
//
// Workspaces are named by name or by root folder (an absolute path), never by their session id,
// which changes when the server restarts.
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { homedir } from "node:os";

const BASE = process.env.KURURU_URL || "http://127.0.0.1:7717";

function die(msg) {
  console.error(msg);
  process.exit(2);
}

function parse(argv) {
  const flags = {};
  const rest = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) {
      rest.push(a);
      continue;
    }
    const key = a.slice(2);
    const next = argv[i + 1];
    if (next === undefined || next.startsWith("--")) flags[key] = true;
    else {
      flags[key] = next;
      i++;
    }
  }
  return { flags, rest };
}

/** This terminal's key, from the file kururu named for it (KURURU_AGENT_KEY in older terminals). */
function agentKey() {
  const file = process.env.KURURU_AGENT_KEY_FILE;
  if (file) {
    try {
      const key = readFileSync(file, "utf8").trim();
      if (key) return key;
    } catch {
      // Gone with its terminal, or not this sandbox's to read.
    }
  }
  return process.env.KURURU_AGENT_KEY || die("no kururu agent key here: run this from the terminal of an automation's run");
}

async function call(name, args, timeoutMs = 60_000) {
  const r = await fetch(`${BASE}/mcp/run`, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream", "x-kururu-agent-key": agentKey() },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const raw = await r.text();
  let msg;
  try {
    msg = JSON.parse(raw);
  } catch {
    const line = raw.split("\n").find((l) => l.startsWith("data:"));
    msg = line ? JSON.parse(line.slice(5)) : null;
  }
  if (!msg) die(`no answer from ${name}`);
  if (msg.error) die(`${name}: ${msg.error.message}`);
  const text = (msg.result?.content || []).map((c) => c.text || "").join("\n");
  if (msg.result?.isError) die(`${name}: ${text}`);
  return text;
}

/** Workspaces from kururu_status: "  - Name (w12) · … · root /path". */
async function workspaces() {
  const text = await call("kururu_status", {});
  const out = [];
  for (const line of text.split("\n")) {
    const m = /^ {2}- (.+?) \((w\d+)\) · (.*)$/.exec(line);
    if (!m) continue;
    const root = /· root (\/[^·]+?)(?: ·|$)/.exec(m[3])?.[1]?.trim() ?? null;
    out.push({ name: m[1], id: m[2], root });
  }
  return out;
}

async function workspaceId(nameOrRoot) {
  const all = await workspaces();
  const want = nameOrRoot.startsWith("~/") ? resolve(homedir(), nameOrRoot.slice(2)) : nameOrRoot;
  const hit =
    all.find((w) => w.root && want.startsWith("/") && resolve(w.root) === resolve(want)) ||
    all.find((w) => w.name.toLowerCase() === want.toLowerCase());
  if (!hit) die(`no workspace named or rooted at "${nameOrRoot}"`);
  return hit.id;
}

const agentIdOf = (text) => /\bid (a\d+)\b/.exec(text)?.[1] ?? null;

async function main() {
  const [verb, ...argv] = process.argv.slice(2);
  const { flags, rest } = parse(argv);
  const board = async () => (flags.needs ? {} : flags.workspace ? { workspace: await workspaceId(flags.workspace) } : {});

  switch (verb) {
    case "ids": {
      for (const w of await workspaces()) console.log(`${w.id}\t${w.name}\t${w.root ?? "-"}`);
      return;
    }
    case "cards": {
      const args = await board();
      if (flags.column) args.column = flags.column;
      if (flags.card) args.card = flags.card;
      console.log(await call("cards", args));
      return;
    }
    case "card": {
      if (!flags.title || (!flags.needs && !flags.workspace)) die("card needs --title and --needs or --workspace");
      const where = await board();
      const listing = await call("cards", where);
      const live = listing.split("\n").find((l) => l.includes(`"${flags.title}"`));
      if (live) {
        console.log(`exists ${/\b(c[0-9a-f]{8,})\b/.exec(live)?.[1] ?? "?"}: ${live.trim()}`);
        return;
      }
      const args = { ...where, title: flags.title };
      if (flags["body-file"]) args.body = readFileSync(flags["body-file"], "utf8");
      args.column = flags.needs ? "needs" : flags.column || "todo";
      if (flags.run) {
        if (flags.needs) die("a card in Needs is the owner's: it is never run");
        args.run = true;
        if (flags.launcher) args.launcher = flags.launcher;
      }
      const text = await call("add_card", args);
      const agent = agentIdOf(text);
      console.log(agent ? `${text}\nagent ${agent}` : text);
      return;
    }
    case "agent": {
      if (!flags.workspace || !flags.cwd || !flags["prompt-file"]) die("agent needs --workspace, --cwd and --prompt-file");
      const args = {
        workspace: await workspaceId(flags.workspace),
        cwd: flags.cwd.startsWith("~/") ? resolve(homedir(), flags.cwd.slice(2)) : flags.cwd,
        prompt: readFileSync(flags["prompt-file"], "utf8"),
      };
      if (flags.launcher) args.launcher = flags.launcher;
      if (flags.name) args.name = flags.name;
      const text = await call("start_agent", args);
      const agent = agentIdOf(text) ?? /\b(a\d+)\b/.exec(text)?.[1];
      console.log(agent ? `${text}\nagent ${agent}` : text);
      return;
    }
    case "wait": {
      if (!rest.length) die("wait needs agent ids");
      // Slices of at most 240 s: Node's fetch gives up on a reply with no headers after 300 s,
      // and wait_agent sends nothing until something happens.
      const total = Number.isFinite(Number(flags.timeout)) ? Number(flags.timeout) : 540;
      const until = Date.now() + total * 1000;
      let text = "";
      do {
        const slice = Math.max(10, Math.min(240, Math.ceil((until - Date.now()) / 1000)));
        text = await call("wait_agent", { agents: rest, timeout_s: slice }, (slice + 30) * 1000);
        if (!text.startsWith("Nothing happened")) break;
      } while (Date.now() < until);
      console.log(text);
      return;
    }
    case "read": {
      if (!rest[0]) die("read needs an agent id");
      console.log(await call("read_agent", { agent: rest[0], source: flags.screen ? "screen" : "reply" }));
      return;
    }
    case "send": {
      if (!rest[0] || !flags.text) die("send needs an agent id and --text");
      console.log(await call("send_agent", { agent: rest[0], text: flags.text, ...(flags.now ? { when: "now" } : {}) }));
      return;
    }
    case "move": {
      if (rest.length < 2) die("move needs CARD COLUMN");
      const args = { ...(await board()), card: rest[0], column: flags.needs ? "needs" : rest[1] };
      console.log(await call("move_card", args));
      return;
    }
    case "trusted": {
      if (!rest[0]) die("trusted needs a folder");
      const dir = resolve(rest[0].startsWith("~/") ? resolve(homedir(), rest[0].slice(2)) : rest[0]);
      const base = process.env.CLAUDE_CONFIG_DIR;
      const file = [base && resolve(base, ".claude.json"), resolve(homedir(), ".claude.json")].find((f) => f && existsSync(f));
      const ok = file ? JSON.parse(readFileSync(file, "utf8")).projects?.[dir]?.hasTrustDialogAccepted === true : false;
      console.log(ok ? `trusted ${dir}` : `untrusted ${dir}`);
      process.exit(ok ? 0 : 1);
    }
    default:
      die("usage: kururu-board.mjs ids | cards | card | agent | wait | read | send | move | trusted (see the top of this file)");
  }
}

main().catch((err) => die(err instanceof Error ? err.message : String(err)));
