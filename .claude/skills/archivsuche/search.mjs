#!/usr/bin/env node
// Durchsucht die Archive lokal (Code in ./ankai, über archivsuche.mjs) und gibt die
// Treffer als Markdown mit Links aus. Bis 2026-12-19 fragte dieses Skript eine API im
// Worker der Website ab; dort brach das 15-s-Limit jede Suche über den fetch-proxy ab.

import { parseArgs } from 'node:util'
import { catalog, environment, importGedenkbuch, search } from './archivsuche.mjs'

const usage = `Aufruf:
  node search.mjs --quellen                       verfügbare Quellen anzeigen
  node search.mjs "<Name>" [Optionen]             suchen
  node search.mjs gedenkbuch-import <datei.csv>   CSV-Export des Gedenkbuchs einlesen

Optionen:
  --sources ehri,arolsen   nur diese Quellen (IDs aus --quellen); ohne: alle
  --keywords "Frankfurt"   weitere Begriffe, beeinflussen nur die Sortierung
  --expand                 Namensvarianten über die GND erweitern
  --birth 1901 --death 1942  Lebensdaten, schärfen die Sortierung
  --limit 20               Treffer pro Quelle
  --cursor <c>             nächste Seite (steht unter den Treffern)
  --timeout 60             Sekunden je Quelle (Standard 60)
  --json                   rohe Antwort statt Markdown
  --daten <ordner>         Standard: $ARCHIVSUCHE_DATEN oder ~/.orca/bots/rahlbot/archivsuche`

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
    timeout: { type: 'string' },
    json: { type: 'boolean' },
    daten: { type: 'string' },
    help: { type: 'boolean', short: 'h' },
  },
})

if (values.help || (!values.quellen && positionals.length === 0)) {
  console.log(usage)
  process.exit(values.help ? 0 : 2)
}

const sources = catalog()

if (values.quellen) {
  if (values.json) console.log(JSON.stringify(sources, null, 2))
  else for (const s of sources) console.log(`- \`${s.id}\` ${s.label}`)
  process.exit(0)
}

const env = environment({ dataDir: values.daten })

if (positionals[0] === 'gedenkbuch-import') {
  const file = positionals[1]
  if (!file) {
    console.error('gedenkbuch-import braucht die CSV-Datei als Argument.')
    process.exit(2)
  }
  const count = importGedenkbuch(file, env)
  console.log(`${count} Einträge eingelesen; die lokale Kopie hält jetzt ${env.store.count('gedenkbuch')}.`)
  process.exit(count ? 0 : 1)
}

const known = new Set(sources.filter((s) => s.kind !== 'linkout').map((s) => s.id))
const chosen = values.sources?.split(',').map((s) => s.trim()).filter(Boolean)
const unknown = chosen?.filter((id) => !known.has(id)) ?? []
if (unknown.length) {
  console.error(`Unbekannte Quelle(n): ${unknown.join(', ')}. Verfügbar: ${[...known].join(', ')}`)
  process.exit(2)
}

const number = (v) => (v === undefined ? undefined : Number(v))
const data = await search(
  {
    name: positionals.join(' '),
    sources: chosen?.join(','),
    keywords: values.keywords,
    expandNames: values.expand,
    birthYear: number(values.birth),
    deathYear: number(values.death),
    limit: number(values.limit),
    cursor: values.cursor,
    timeoutMs: values.timeout ? Number(values.timeout) * 1000 : undefined,
  },
  env,
)

if (values.json) {
  console.log(JSON.stringify(data, null, 2))
  process.exit(0)
}

// Only "ok" and "no-hits" are answers. Everything else must read as a failure, never as
// "nothing found".
function sourceLine(s) {
  const why = s.error ? ` (${oneLine(s.error)})` : ''
  switch (s.state ?? (s.ok ? 'ok' : 'unreachable')) {
    case 'ok':
      return `${s.total ?? s.returned ?? 0} Treffer${s.route && s.route !== 'direkt' ? ` (über ${s.route})` : ''}`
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

const label = Object.fromEntries(sources.map((s) => [s.id, s.label]))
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
