/**
 * Puts the Squarespace records of rahlwes.eu back, to undo the switch of the web host
 * (docs/CUTOVER.md, "Rückweg"). It restores only what the switch removes: the four apex A
 * records and the `www` CNAME. Mail (MX, SPF, DKIM, DMARC) is not touched by the switch and
 * is not written here, so a mistake in this script cannot reach it.
 *
 * Reads the zone and prints what is missing. Writes nothing unless `--apply` is given.
 *
 *   CLOUDFLARE_ACCOUNT_ID=<account> node scripts/restore-squarespace-dns.mjs [--apply]
 *
 * Needs the `cf` CLI signed in (`cf auth login`), see AGENTS.md.
 */
import { readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'

const ZONE = 'b8bbc431816d1a3308cd8518f1f55eaa'
const apply = process.argv.includes('--apply')
const backup = JSON.parse(readFileSync(new URL('../docs/dns-backup-rahlwes.eu.json', import.meta.url), 'utf8'))

// The apex A records and www: the records the Worker's custom domain replaces or makes useless.
const wanted = backup.filter((r) => (r.type === 'A' && r.name === 'rahlwes.eu') || (r.type === 'CNAME' && r.name === 'www.rahlwes.eu'))
if (wanted.length !== 5) {
  console.error(`expected 4 A records and the www CNAME in the backup, found ${wanted.length}`)
  process.exit(1)
}

const cf = (args) => spawnSync('cf', args, { encoding: 'utf8', env: process.env })

const listed = cf(['dns', 'records', 'list', '--zone', ZONE, '--per-page', '100'])
if (listed.status !== 0) {
  console.error('cannot read the zone:', listed.stderr.trim().slice(0, 300))
  process.exit(1)
}
const existing = JSON.parse(listed.stdout)
const has = (r) => existing.some((e) => e.type === r.type && e.name === r.name && e.content === r.content)

let missing = 0
for (const record of wanted) {
  const label = `${record.type.padEnd(5)} ${record.name.padEnd(16)} ${record.content}`
  if (has(record)) {
    console.log(`present   ${label}`)
    continue
  }
  missing++
  console.log(`${apply ? 'creating ' : 'missing  '} ${label}  proxied=${record.proxied}`)
  if (!apply) continue
  const body = JSON.stringify({ type: record.type, name: record.name, content: record.content, ttl: record.ttl, proxied: record.proxied })
  const created = cf(['dns', 'records', 'create', '--zone', ZONE, '--body', body])
  if (created.status !== 0) {
    console.error('  failed:', (created.stderr || created.stdout).trim().slice(0, 300))
    process.exit(1)
  }
}
console.log(missing === 0 ? 'nothing to restore' : apply ? `restored ${missing}` : `${missing} missing, nothing written: add --apply`)
