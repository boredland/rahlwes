#!/usr/bin/env node
// Gespeicherte Archivsuchen („Suchabos“): anlegen, entfernen, auflisten und wöchentlich
// prüfen, ob es neue Treffer gibt.
//
// Gesucht wird mit dem Modul des Skills archivsuche (`archivsuche.mjs`), das die Archive
// lokal abfragt, damit Quellen, Zugänge und Zustände an einer Stelle bleiben. Für Tests
// ersetzt $SUCHABO_SUCHMODUL es durch eine Attrappe ohne Netz.
//
// Der Stand wird je Suche und je Quelle gespeichert. Eine Quelle, die nicht geantwortet
// hat (nicht eingerichtet, nicht erreichbar, leer), behält ihren alten Stand: Sonst gälte
// ihr Ausfall als „nichts Neues“, und was sie in der Zwischenzeit dazubekommen hat, käme
// beim nächsten erfolgreichen Lauf nicht mehr als neu heraus.

import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'

const usage = `Aufruf:
  node search-watch.mjs liste
  node search-watch.mjs speichern --name <Name> --begriff "<Suchbegriff>" [--quellen ehri,arolsen]
                                  [--keywords "Frankfurt"] [--geburt 1901] [--tod 1942]
  node search-watch.mjs entfernen --name <Name>
  node search-watch.mjs pruefen [--name <Name>]

Gemeinsame Optionen:
  --datei <pfad>   Speicherort, Standard: ~/.orca/bots/rahlbot/suchabos/suchabos.json
  --seiten <n>     höchstens so viele Seiten je Suche (Standard 10, je Quelle 100 Treffer pro Seite)`

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    name: { type: 'string' },
    begriff: { type: 'string' },
    quellen: { type: 'string' },
    keywords: { type: 'string' },
    geburt: { type: 'string' },
    tod: { type: 'string' },
    datei: { type: 'string' },
    seiten: { type: 'string' },
    help: { type: 'boolean', short: 'h' },
  },
})

const command = positionals[0]
if (values.help || !command) {
  console.log(usage)
  process.exit(values.help ? 0 : 2)
}

const file = values.datei ?? join(homedir(), '.orca/bots/rahlbot/suchabos/suchabos.json')
const searchModule =
  process.env.SUCHABO_SUCHMODUL ??
  pathToFileURL(join(dirname(fileURLToPath(import.meta.url)), '../archivsuche/archivsuche.mjs')).href
const PAGE_LIMIT = 100
const maxPages = Math.max(1, Number(values.seiten ?? 10) || 10)

const STATE_TEXT = {
  'not-configured': 'nicht eingerichtet',
  unreachable: 'nicht erreichbar',
  empty: 'leer (lokale Kopie ohne Einträge)',
}

function load() {
  try {
    const data = JSON.parse(readFileSync(file, 'utf8'))
    if (!Array.isArray(data.suchen)) throw new Error('kein Feld "suchen"')
    return data
  } catch (error) {
    if (error.code === 'ENOENT') return { version: 1, suchen: [] }
    console.error(`${file} ist nicht lesbar: ${error.message}. Nichts geändert.`)
    process.exit(1)
  }
}

// Erst in eine Nachbardatei schreiben und dann umbenennen, damit ein Abbruch mitten im
// Schreiben nicht den ganzen Stand zerstört.
function save(data) {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(`${file}.tmp`, `${JSON.stringify(data, null, 2)}\n`)
  renameSync(`${file}.tmp`, file)
}

let archive
async function archivsuche() {
  archive ??= await import(searchModule)
  return archive
}

/** Quelle plus Id, ersatzweise Quelle plus Link: bleibt über Läufe gleich. */
function hitKey(record) {
  return `${record.source}:${record.sourceId || record.landingUrl}`
}

// The gateway cursor is base64 JSON of the per-source cursors. Sources missing from it have
// no further pages, and asking them again would return their first page once more.
function sourcesWithMorePages(cursor) {
  try {
    return Object.keys(JSON.parse(Buffer.from(cursor, 'base64').toString('utf8')))
  } catch {
    return []
  }
}

/** Alle Seiten einer gespeicherten Suche, mit dem Ergebnis je Quelle. */
async function runSearch(search) {
  const base = {
    name: search.begriff,
    limit: PAGE_LIMIT,
    forSavedSearch: true,
    keywords: search.keywords ?? undefined,
    birthYear: search.geburtsjahr ?? undefined,
    deathYear: search.sterbejahr ?? undefined,
  }

  const hits = new Map()
  const sources = {}
  let cursor
  let wanted = search.quellen
  let pages = 0
  let truncated = false
  do {
    const data = await (await archivsuche()).search({ ...base, sources: wanted?.length ? wanted.join(',') : undefined, cursor })
    pages++

    for (const [id, status] of Object.entries(data.perSource ?? {})) {
      const answered = status.ok && (status.state === undefined || status.state === 'ok' || status.state === 'no-hits')
      const before = sources[id]
      // A source that fails on a later page has not been searched completely.
      if (!answered) sources[id] = { ok: false, state: status.state ?? 'unreachable', error: status.error }
      else if (!before) sources[id] = { ok: true, total: status.total, basis: status.basis }
    }
    for (const record of data.results ?? []) {
      if (sources[record.source]?.ok === false) continue
      hits.set(hitKey(record), record)
    }

    cursor = data.query?.cursor
    wanted = cursor ? sourcesWithMorePages(cursor) : []
    if (cursor && pages >= maxPages) truncated = true
  } while (cursor && wanted.length && pages < maxPages)

  for (const key of hits.keys()) {
    if (sources[hits.get(key).source]?.ok === false) hits.delete(key)
  }
  return { hits, sources, truncated }
}

const oneLine = (text) => String(text).replace(/\s+/g, ' ').trim()

function hitLine(record, label) {
  const name = oneLine(record.personName ?? record.title ?? record.sourceId)
  const parts = [label[record.source] ?? record.source]
  if (record.holdingInstitution) parts.push(`Bestand: ${oneLine(record.holdingInstitution)}`)
  if (record.reference) parts.push(`Signatur: ${oneLine(record.reference)}`)
  return `- [${name}](${record.landingUrl}) — ${parts.join(' · ')}`
}

function describe(search) {
  const extra = [
    search.quellen?.length ? `Quellen: ${search.quellen.join(', ')}` : 'alle Quellen außer dem Zeitungsportal',
    search.keywords && `Schlüsselwörter: ${search.keywords}`,
    search.geburtsjahr && `* ${search.geburtsjahr}`,
    search.sterbejahr && `† ${search.sterbejahr}`,
    `angelegt ${search.angelegt.slice(0, 10)}`,
  ].filter(Boolean)
  return `„${search.begriff}“ (${extra.join(' · ')})`
}

function find(data, name) {
  return data.suchen.find((s) => s.name.toLowerCase() === name.toLowerCase())
}

function year(value, flag) {
  if (value === undefined) return undefined
  const n = Number(value)
  if (!Number.isInteger(n) || n < 1000 || n > 2100) {
    console.error(`${flag} braucht eine Jahreszahl, nicht „${value}“.`)
    process.exit(2)
  }
  return n
}

async function catalogLabels() {
  try {
    return Object.fromEntries((await archivsuche()).catalog().map((s) => [s.id, s.label]))
  } catch {
    return {}
  }
}

if (command === 'liste') {
  const data = load()
  if (data.suchen.length === 0) console.log('Keine gespeicherten Suchen.')
  for (const s of data.suchen) {
    const checked = Object.values(s.stand ?? {}).map((x) => x.geprueft).sort().pop()
    console.log(`- **${s.name}**: ${describe(s)}${checked ? `, zuletzt geprüft ${checked.slice(0, 10)}` : ', noch nie geprüft'}`)
  }
} else if (command === 'speichern') {
  if (!values.name || !values.begriff) {
    console.error('speichern braucht --name und --begriff.')
    process.exit(2)
  }
  const data = load()
  if (find(data, values.name)) {
    console.error(`Eine Suche „${values.name}“ gibt es schon. Erst entfernen oder einen anderen Namen wählen.`)
    process.exit(2)
  }
  const quellen = values.quellen?.split(',').map((s) => s.trim()).filter(Boolean)
  if (quellen?.length) {
    // Checked now, not on the weekly run, so a typo fails while someone is watching.
    const labels = await catalogLabels()
    const known = Object.keys(labels)
    const unknown = known.length ? quellen.filter((q) => !labels[q]) : []
    if (unknown.length) {
      console.error(`Unbekannte Quelle(n): ${unknown.join(', ')}. Verfügbar: ${known.join(', ')}`)
      process.exit(2)
    }
    if (!known.length) console.log('Hinweis: Die Quellenliste war nicht abrufbar, die Quellen sind ungeprüft gespeichert.')
  }
  const search = {
    name: values.name,
    begriff: values.begriff,
    quellen: quellen?.length ? quellen : null,
    keywords: values.keywords || null,
    geburtsjahr: year(values.geburt, '--geburt') ?? null,
    sterbejahr: year(values.tod, '--tod') ?? null,
    angelegt: new Date().toISOString(),
    stand: {},
  }
  data.suchen.push(search)
  save(data)
  console.log(`Gespeichert: **${search.name}**, ${describe(search)}. Der erste Lauf von „pruefen“ setzt den Ausgangsstand.`)
} else if (command === 'entfernen') {
  if (!values.name) {
    console.error('entfernen braucht --name.')
    process.exit(2)
  }
  const data = load()
  const search = find(data, values.name)
  if (!search) {
    console.error(`Keine Suche „${values.name}“. Vorhanden: ${data.suchen.map((s) => s.name).join(', ') || 'keine'}`)
    process.exit(2)
  }
  data.suchen = data.suchen.filter((s) => s !== search)
  save(data)
  console.log(`Entfernt: **${search.name}**.`)
} else if (command === 'pruefen') {
  const data = load()
  const chosen = values.name ? [find(data, values.name)].filter(Boolean) : data.suchen
  if (values.name && chosen.length === 0) {
    console.error(`Keine Suche „${values.name}“.`)
    process.exit(2)
  }
  if (chosen.length === 0) console.log('Keine gespeicherten Suchen.')
  const label = chosen.length ? await catalogLabels() : {}
  let failures = 0

  for (const search of chosen) {
    console.log(`## ${search.name}: ${describe(search)}\n`)
    let result
    try {
      result = await runSearch(search)
    } catch (error) {
      failures++
      console.log(`Die Suche konnte nicht laufen: ${oneLine(error.message)}. Stand nicht verändert.\n`)
      continue
    }

    const now = new Date().toISOString()
    search.stand ??= {}
    const fresh = []
    const lines = []
    for (const [source, status] of Object.entries(result.sources)) {
      const name = label[source] ?? source
      if (!status.ok) {
        failures++
        const why = STATE_TEXT[status.state] ?? 'nicht erreichbar'
        const since = search.stand[source]?.geprueft
        lines.push(
          `- ${name} war ${why}${status.error ? ` (${oneLine(status.error)})` : ''}. Nicht verglichen, Stand${since ? ` vom ${since.slice(0, 10)}` : ''} bleibt; Neues kommt beim nächsten erfolgreichen Lauf.`,
        )
        continue
      }
      const ids = [...result.hits.keys()].filter((k) => result.hits.get(k).source === source)
      const before = search.stand[source]
      if (!before) {
        lines.push(`- ${name}: Ausgangsstand gesetzt, ${ids.length} Treffer vorhanden (nicht als neu gezählt).`)
        search.stand[source] = { geprueft: now, ids: ids.sort(), basis: status.basis }
        continue
      }
      const known = new Set(before.ids)
      const added = ids.filter((k) => !known.has(k))
      // More data about the same objects makes old ones match for the first time. A state saved
      // before there was a `basis` counts as changed too.
      if (status.basis !== before.basis && added.length) {
        lines.push(
          `- ${name}: durchsucht jetzt mehr Angaben zu den Objekten; ${added.length} dadurch gefundene Treffer übernommen, nicht als neu gezählt (${ids.length} Treffer)`,
        )
      } else {
        fresh.push(...added.map((k) => result.hits.get(k)))
        lines.push(`- ${name}: ${added.length ? `${added.length} neu` : 'nichts Neues'} (${ids.length} Treffer)`)
      }
      // Union, not replacement: a hit that drops out of a page and comes back is not new.
      search.stand[source] = { geprueft: now, ids: [...new Set([...before.ids, ...ids])].sort(), basis: status.basis }
    }

    console.log(lines.join('\n'))
    if (result.truncated) {
      console.log(`\nNach ${maxPages} Seite(n) abgebrochen; weitere Treffer sind nicht verglichen.`)
    }
    if (fresh.length) {
      console.log(`\n### Neue Treffer (${fresh.length})\n`)
      for (const record of fresh) console.log(hitLine(record, label))
    }
    console.log('')
    save(data)
  }

  if (failures) console.log(`Achtung: ${failures} Quelle(n) oder Suche(n) ohne Antwort, siehe oben. Das ist kein „nichts Neues“.`)
  process.exitCode = failures ? 3 : 0
} else {
  console.error(`Unbekannter Befehl „${command}“.\n\n${usage}`)
  process.exit(2)
}
