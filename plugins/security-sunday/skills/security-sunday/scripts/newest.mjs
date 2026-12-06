// Newest version of each package in its own major (minor for 0.x), and the newest one older
// than 48 hours (the release age). A `latest-<major>` dist-tag, when the package has one, caps
// "take": a newer version in that major is a prerelease line (pnpm 12.27.0 was `next-12`).
// Reads the npm registry, 16 packages at a time, installs nothing.
// usage: node newest.mjs next@15.5.27 react@19.3.0 ...   (zsh: pass a list as ${=LIST})
const now = Date.now();
const cut = 48 * 3600e3;
const key = (v) => v.split('.').map(Number);
const cmp = (x, y) => { const p = key(x), q = key(y); return p[0] - q[0] || p[1] - q[1] || p[2] - q[2]; };

async function one(arg) {
  const at = arg.lastIndexOf('@');
  const name = arg.slice(0, at), cur = arg.slice(at + 1);
  const r = await fetch(`https://registry.npmjs.org/${name.replace('/', '%2F')}`).catch(() => null);
  if (!r?.ok) return `${name}: registry ${r?.status ?? 'unreachable'}`;
  const j = await r.json();
  const [M, m] = key(cur);
  const tags = j['dist-tags'] || {};
  const capTag = M > 0 ? tags[`latest-${M}`] : undefined;
  const same = Object.keys(j.versions)
    .filter((v) => /^\d+\.\d+\.\d+$/.test(v))
    .filter((v) => { const [a, b] = key(v); return M === 0 ? a === 0 && b === m : a === M; })
    .sort(cmp);
  const newest = same.at(-1);
  const ok = capTag ? same.filter((v) => cmp(v, capTag) <= 0) : same;
  const old = [...ok].reverse().find((v) => now - Date.parse(j.time[v]) > cut);
  const age = (v) => (v ? ((now - Date.parse(j.time[v])) / 3600e3).toFixed(0) + 'h' : '-');
  const capped = capTag ? `  latest-${M} ${capTag}` : '';
  return `${name.padEnd(32)} ${cur.padEnd(10)} newest ${newest} (${age(newest)})  take ${old}  latest-tag ${tags.latest}${capped}`;
}

const args = process.argv.slice(2);
if (args.length === 1 && args[0].includes(' ')) console.error('one argument with spaces: in zsh pass ${=LIST}');
for (let i = 0; i < args.length; i += 16) {
  for (const line of await Promise.all(args.slice(i, i + 16).map(one))) console.log(line);
}
