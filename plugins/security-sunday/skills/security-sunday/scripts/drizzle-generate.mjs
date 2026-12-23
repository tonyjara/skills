import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'

const [folder, ...args] = process.argv.slice(2)
if (!folder) {
  console.error('usage: drizzle-generate.mjs MIGRATIONS_FOLDER [drizzle-kit generate options]')
  process.exit(2)
}
const META = resolve(folder, 'meta')

function keepLastSnapshot() {
  const journal = join(META, '_journal.json')
  if (!existsSync(journal)) return
  const last = JSON.parse(readFileSync(journal, 'utf8')).entries.at(-1)
  if (!last) return
  const keep = `${last.tag.split('_')[0]}_snapshot.json`
  if (!existsSync(join(META, keep))) {
    console.error(`generate: ${keep}, the journal's last migration, is missing from ${META}`)
    process.exit(1)
  }
  for (const file of readdirSync(META)) {
    if (/^\d+_snapshot\.json$/.test(file) && file !== keep) rmSync(join(META, file))
  }
}

keepLastSnapshot()
const { status, error } = spawnSync('drizzle-kit', ['generate', ...args], { stdio: 'inherit' })
if (error) console.error(`generate: ${error.message}`)
if (status !== 0) process.exit(status ?? 1)
keepLastSnapshot()
