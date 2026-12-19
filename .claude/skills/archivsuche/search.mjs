#!/usr/bin/env node
// Fragt die Archivsuche der Website ab (/api/admin/ankai/*) und gibt die Treffer als
// Markdown mit Links aus.
//
// Der Guard in src/middleware.ts lässt nur durch, wer im Cookie
// `keystatic-gh-access-token` ein GitHub-Token mit Push-Recht auf boredland/rahlwes
// trägt. Das Token kommt aus `gh auth token` und lebt nur in diesem Prozess: Es wird
// weder ausgegeben noch gespeichert, und Fehlermeldungen enthalten es nicht.

import { execFileSync } from 'node:child_process'
import { parseArgs } from 'node:util'

const usage = `Aufruf:
  node search.mjs --quellen                       verfügbare Quellen anzeigen
  node search.mjs "<Name>" [Optionen]             suchen

Optionen:
  --sources ehri,arolsen   nur diese Quellen (IDs aus --quellen); ohne: alle
  --keywords "Frankfurt"   weitere Begriffe, beeinflussen nur die Sortierung
  --expand                 Namensvarianten über die GND erweitern
  --birth 1901 --death 1942  Lebensdaten, schärfen die Sortierung
  --limit 20               Treffer pro Quelle
  --cursor <c>             nächste Seite (steht unter den Treffern)
  --json                   rohe Antwort statt Markdown
  --base <url>             Standard: $ARCHIVSUCHE_URL oder https://next.rahlwes.eu`

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    quellen: { type: 'boolean' },
    sources: { type: 'string' },
    keywords: { type: 'string' },
    expand: { type: 'boolean' },
    birth: { type: 'string' },
    death: { type: 'string' },
    limit: { type: 'string' },
    cursor: { type: 'string' },
    json: { type: 'boolean' },
    base: { type: 'string' },
    help: { type: 'boolean', short: 'h' },
  },
})

if (values.help || (!values.quellen && positionals.length === 0)) {
  console.log(usage)
  process.exit(values.help ? 0 : 2)
}

const base = (values.base ?? process.env.ARCHIVSUCHE_URL ?? 'https://next.rahlwes.eu').replace(/\/$/, '')

let token
try {
  token = execFileSync('gh', ['auth', 'token'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
} catch {
  token = ''
}
if (!token) {
  console.error('Kein GitHub-Token: `gh auth login` mit einem Konto, das auf boredland/rahlwes pushen darf.')
  process.exit(1)
}

async function get(path) {
  const response = await fetch(base + path, {
    headers: { cookie: `keystatic-gh-access-token=${token}`, accept: 'application/json' },
  })
  if (response.status === 401) {
    console.error('401: Das Token von `gh` hat kein Push-Recht auf boredland/rahlwes oder ist abgelaufen.')
    process.exit(1)
  }
  if (!response.ok) {
    const body = await response.json().catch(() => null)
    console.error(`Fehler ${response.status}: ${body?.message ?? response.statusText}`)
    process.exit(1)
  }
  return response.json()
}

const { sources: catalog } = await get('/api/admin/ankai/sources')

if (values.quellen) {
  if (values.json) console.log(JSON.stringify(catalog, null, 2))
  else for (const s of catalog) console.log(`- \`${s.id}\` ${s.label}`)
  process.exit(0)
}

const known = new Set(catalog.map((s) => s.id))
const chosen = values.sources?.split(',').map((s) => s.trim()).filter(Boolean)
const unknown = chosen?.filter((id) => !known.has(id)) ?? []
if (unknown.length) {
  console.error(`Unbekannte Quelle(n): ${unknown.join(', ')}. Verfügbar: ${[...known].join(', ')}`)
  process.exit(2)
}

const params = new URLSearchParams({ name: positionals.join(' ') })
if (chosen?.length) params.set('sources', chosen.join(','))
if (values.keywords) params.set('keywords', values.keywords)
if (values.expand) params.set('expandNames', 'true')
if (values.birth) params.set('birthYear', values.birth)
if (values.death) params.set('deathYear', values.death)
if (values.limit) params.set('limit', values.limit)
if (values.cursor) params.set('cursor', values.cursor)

const data = await get(`/api/admin/ankai/search?${params}`)

if (values.json) {
  console.log(JSON.stringify(data, null, 2))
  process.exit(0)
}

// Only "ok" and "no-hits" are answers. Everything else must read as a failure, never as
// "nothing found"; `state` is missing on a server from before 2026-12-19, so fall back to ok.
function sourceLine(s) {
  const why = s.error ? ` (${oneLine(s.error)})` : ''
  switch (s.state ?? (s.ok ? 'ok' : 'unreachable')) {
    case 'ok':
      return `${s.total ?? s.returned ?? 0} Treffer`
    case 'no-hits':
      return 'durchsucht, keine Treffer'
    case 'not-configured':
      return `NICHT EINGERICHTET${why}`
    case 'empty':
      return `LEER, die lokale Kopie enthält keine Einträge${why}`
    default:
      return `NICHT ERREICHBAR${why}`
  }
}

const label = Object.fromEntries(catalog.map((s) => [s.id, s.label]))
const oneLine = (text) => text.replace(/\s+/g, ' ').trim()

console.log(`# Archivsuche: ${data.query.name}${data.query.keywords ? ` (+ ${data.query.keywords})` : ''}\n`)
if (data.query.nameVariants?.length > 1) console.log(`Namensvarianten: ${data.query.nameVariants.join(', ')}\n`)

console.log('## Quellen\n')
const failed = []
for (const [id, s] of Object.entries(data.perSource)) {
  const line = sourceLine(s)
  if (!s.ok) failed.push(label[id] ?? id)
  console.log(`- ${label[id] ?? id}: ${line}`)
}
if (failed.length) {
  console.log(`\n**Nicht durchsucht: ${failed.join(', ')}.** Für diese Quellen heißt das Ergebnis nicht „nichts gefunden“.`)
}

console.log(`\n## Treffer (${data.results.length})\n`)
if (data.results.length === 0) console.log('Keine Treffer in den durchsuchten Beständen.')
for (const r of data.results) {
  console.log(`- [${oneLine(r.personName ?? r.title ?? r.sourceId)}](${r.landingUrl}) — ${label[r.source] ?? r.source}`)
  const meta = [
    r.documentType,
    r.holdingInstitution,
    r.reference && `Signatur ${r.reference}`,
    (r.birth?.date || r.birth?.place) && `* ${[r.birth.date, r.birth.place].filter(Boolean).join(' ')}`,
    (r.death?.date || r.death?.place) && `† ${[r.death.date, r.death.place].filter(Boolean).join(' ')}`,
  ].filter(Boolean)
  if (meta.length) console.log(`  ${meta.map(oneLine).join(' · ')}`)
  const text = r.preview ?? r.accessNote
  if (text) console.log(`  > ${oneLine(text).slice(0, 300)}`)
}

if (data.query.cursor) console.log(`\nWeitere Treffer: dieselbe Suche mit \`--cursor '${data.query.cursor}'\`.`)

if (data.linkouts.length) {
  console.log('\n## Selbst weitersuchen\n')
  for (const l of data.linkouts) console.log(`- [${l.label}](${l.url})${l.note ? ` — ${oneLine(l.note)}` : ''}`)
}
