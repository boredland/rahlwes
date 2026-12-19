#!/usr/bin/env node
// eBay beobachten: einmal suchen, Suchen speichern und auf neue Angebote prüfen.
// Nur lesend über die Browse API; dieses Skript kauft nicht und bietet nicht.
//
// Der Stand je Suche ist die Menge der itemIds, die sie schon geliefert hat. Ein Lauf, der
// an irgendeiner Stelle scheitert, ändert ihn nicht: sonst gälte der Ausfall als „nichts
// Neues“ und die Angebote dieser Zeit kämen nie als neu heraus.

import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { parseArgs } from 'node:util'
import {
  DAILY_BUDGET,
  EbayError,
  MAX_LIMIT,
  MAX_OFFSET,
  STATE_TEXT,
  createClient,
  normalizeFilters,
  offer,
  offerMarkdown,
  readKeys,
} from './lib.mjs'

const usage = `Aufruf:
  node ebay.mjs suche "<Begriff>" [Filter] [--limit 50] [--seite 2] [--kategorien] [--json]
  node ebay.mjs speichern --name <Name> --begriff "<Begriff>" [Filter]
  node ebay.mjs entfernen --name <Name>
  node ebay.mjs liste
  node ebay.mjs pruefen [--name <Name>] [--seiten 2] [--json]

Filter:
  --preis-min <€> --preis-max <€>
  --zustand neu|gebraucht|unbekannt
  --format sofortkauf|auktion        (ohne: beides)
  --kategorie <Nummer>[,<Nummer>]    (Nummern zeigt "suche … --kategorien")
  --standort DE|EU                   (Artikelstandort; ohne: weltweit)
  --sortierung neueste|endet|preis|preis-ab|relevanz   (Standard: neueste)

Gemeinsame Optionen:
  --datei <pfad>  gespeicherte Suchen, Standard ~/.orca/bots/rahlbot/ebay-beobachten/suchen.json
Schlüssel: EBAY_APP_ID und EBAY_CERT_ID aus ~/.config/rahlbot/ebay.env (Pfad: $EBAY_ENV)`

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    name: { type: 'string' },
    begriff: { type: 'string' },
    'preis-min': { type: 'string' },
    'preis-max': { type: 'string' },
    zustand: { type: 'string' },
    format: { type: 'string' },
    kategorie: { type: 'string' },
    standort: { type: 'string' },
    sortierung: { type: 'string' },
    limit: { type: 'string' },
    seite: { type: 'string' },
    seiten: { type: 'string' },
    kategorien: { type: 'boolean' },
    json: { type: 'boolean' },
    datei: { type: 'string' },
    help: { type: 'boolean', short: 'h' },
  },
})

const command = positionals[0]
if (values.help || !command) {
  console.log(usage)
  process.exit(values.help ? 0 : 2)
}

function fail(message) {
  console.error(message)
  process.exit(2)
}

const file = values.datei ?? join(homedir(), '.orca/bots/rahlbot/ebay-beobachten/suchen.json')
const callsFile = join(dirname(file), 'aufrufe.json')
const keysFile = process.env.EBAY_ENV ?? join(homedir(), '.config/rahlbot/ebay.env')

function writeAtomic(path, data) {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(`${path}.tmp`, `${JSON.stringify(data, null, 2)}\n`)
  renameSync(`${path}.tmp`, path)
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

// eBay counts calls per UTC day. Counted here as well, so the budget holds across runs.
function callCounter() {
  const today = new Date().toISOString().slice(0, 10)
  let calls = 0
  try {
    const c = JSON.parse(readFileSync(callsFile, 'utf8'))
    if (c.datum === today) calls = c.aufrufe
  } catch {}
  return () => {
    if (calls >= DAILY_BUDGET) {
      throw new EbayError('limit', `heute (UTC) schon ${calls} Aufrufe, eigene Grenze ${DAILY_BUDGET} von eBays 5.000 pro Tag`)
    }
    calls++
    writeAtomic(callsFile, { datum: today, aufrufe: calls })
  }
}

let client
function ebay() {
  client ??= createClient({
    keys: readKeys(keysFile),
    authBase: process.env.EBAY_AUTH_BASE,
    apiBase: process.env.EBAY_API_BASE,
    countCall: callCounter(),
  })
  return client
}

function filtersFromFlags() {
  try {
    return normalizeFilters({
      preisMin: values['preis-min'],
      preisMax: values['preis-max'],
      zustand: values.zustand,
      format: values.format,
      kategorie: values.kategorie,
      standort: values.standort,
      sortierung: values.sortierung,
    })
  } catch (error) {
    fail(error.message)
  }
}

function describe(begriff, f) {
  const parts = []
  if (f.preisMin !== undefined || f.preisMax !== undefined) parts.push(`Preis ${f.preisMin ?? 0}–${f.preisMax ?? '∞'} €`)
  if (f.zustand) parts.push(f.zustand)
  if (f.format) parts.push(f.format === 'auktion' ? 'nur Auktionen' : 'nur Sofort-Kaufen')
  if (f.kategorie) parts.push(`Kategorie ${f.kategorie}`)
  parts.push(f.standort ? `Standort ${f.standort}` : 'weltweit')
  if (f.sortierung && f.sortierung !== 'neueste') parts.push(`sortiert: ${f.sortierung}`)
  return `„${begriff}“ (${parts.join(' · ')})`
}

const stateLine = (error) => `${STATE_TEXT[error.state] ?? 'NICHT ERREICHBAR'} (${error.message})`

function positiveInt(value, flag, fallback) {
  if (value === undefined) return fallback
  const n = Number(value)
  if (!Number.isInteger(n) || n < 1) fail(`${flag} braucht eine ganze Zahl ab 1`)
  return n
}

function find(data, name) {
  return data.suchen.find((s) => s.name.toLowerCase() === name.toLowerCase())
}

if (command === 'suche') {
  const begriff = positionals.slice(1).join(' ') || values.begriff
  if (!begriff) fail('suche braucht einen Begriff.')
  const filter = filtersFromFlags()
  const limit = Math.min(MAX_LIMIT, positiveInt(values.limit, '--limit', 50))
  const seite = positiveInt(values.seite, '--seite', 1)
  const offset = (seite - 1) * limit
  if (offset > MAX_OFFSET) fail(`eBay blättert nur bis Treffer ${MAX_OFFSET + 1}; Suche enger fassen.`)

  let data
  try {
    data = await ebay().search({ begriff, filter, limit, offset, kategorienZeigen: values.kategorien })
  } catch (error) {
    if (!(error instanceof EbayError)) throw error
    if (values.json) console.log(JSON.stringify({ zustand: error.state, fehler: error.message }, null, 2))
    else console.log(`eBay: ${stateLine(error)}. Nicht gesucht, das heißt nicht „nichts gefunden“.`)
    process.exit(3)
  }
  const offers = (data.itemSummaries ?? []).map(offer)
  if (values.json) {
    console.log(JSON.stringify({ begriff, filter, gesamt: data.total ?? 0, offset, limit, angebote: offers, roh: data }, null, 2))
    process.exit(0)
  }
  const total = data.total ?? 0
  console.log(`## eBay: ${describe(begriff, filter)}\n`)
  console.log(
    total === 0
      ? 'Durchsucht, keine Angebote.'
      : `${total.toLocaleString('de-DE')} Angebote, hier ${offset + 1}–${offset + offers.length}.`,
  )
  for (const w of data.warnings ?? []) console.log(`Hinweis von eBay: ${w.longMessage ?? w.message}`)
  if (offers.length) console.log(`\n${offers.map(offerMarkdown).join('\n')}`)
  if (offset + offers.length < Math.min(total, MAX_OFFSET + 1)) console.log(`\nWeiter mit --seite ${seite + 1}.`)
  const cats = data.refinement?.categoryDistributions ?? []
  if (values.kategorien && cats.length) {
    console.log('\n### Kategorien (für --kategorie)\n')
    for (const c of cats) console.log(`- ${c.categoryId}: ${c.categoryName} (${c.matchCount})`)
  }
} else if (command === 'speichern') {
  if (!values.name || !values.begriff) fail('speichern braucht --name und --begriff.')
  const filter = filtersFromFlags()
  const data = load()
  if (find(data, values.name)) fail(`Eine Suche „${values.name}“ gibt es schon. Erst entfernen oder einen anderen Namen wählen.`)
  const search = { name: values.name, begriff: values.begriff, filter, angelegt: new Date().toISOString(), stand: null }
  data.suchen.push(search)
  writeAtomic(file, data)
  console.log(`Gespeichert: **${search.name}**, ${describe(search.begriff, filter)}. Der erste Lauf von „pruefen“ setzt den Ausgangsstand.`)
} else if (command === 'entfernen') {
  if (!values.name) fail('entfernen braucht --name.')
  const data = load()
  const search = find(data, values.name)
  if (!search) fail(`Keine Suche „${values.name}“. Vorhanden: ${data.suchen.map((s) => s.name).join(', ') || 'keine'}`)
  data.suchen = data.suchen.filter((s) => s !== search)
  writeAtomic(file, data)
  console.log(`Entfernt: **${search.name}**.`)
} else if (command === 'liste') {
  const data = load()
  if (data.suchen.length === 0) console.log('Keine gespeicherten Suchen.')
  for (const s of data.suchen) {
    const when = s.stand?.geprueft ? `zuletzt geprüft ${s.stand.geprueft.slice(0, 10)}` : 'noch nie geprüft'
    console.log(`- **${s.name}**: ${describe(s.begriff, s.filter ?? {})}, ${when}`)
  }
} else if (command === 'pruefen') {
  const data = load()
  const chosen = values.name ? [find(data, values.name)].filter(Boolean) : data.suchen
  if (values.name && !chosen.length) fail(`Keine Suche „${values.name}“.`)
  const maxPages = positiveInt(values.seiten, '--seiten', 2)
  const report = []
  let failures = 0

  for (const search of chosen) {
    const entry = { name: search.name, begriff: search.begriff }
    report.push(entry)
    const seen = new Map()
    let total = 0
    let truncated = false
    try {
      // Newest first, so new offers sit on the first pages and the page cap loses old ones only.
      const filter = { ...search.filter, sortierung: 'neueste' }
      for (let page = 0; ; page++) {
        const offset = page * MAX_LIMIT
        const res = await ebay().search({ begriff: search.begriff, filter, limit: MAX_LIMIT, offset })
        total = res.total ?? 0
        for (const item of res.itemSummaries ?? []) if (item.itemId) seen.set(item.itemId, offer(item))
        const more = offset + MAX_LIMIT < Math.min(total, MAX_OFFSET + 1) && (res.itemSummaries?.length ?? 0) > 0
        if (!more) break
        if (page + 1 >= maxPages) {
          truncated = true
          break
        }
      }
    } catch (error) {
      if (!(error instanceof EbayError)) throw error
      failures++
      Object.assign(entry, { zustand: error.state, fehler: error.message })
      continue
    }

    const now = new Date().toISOString()
    const today = now.slice(0, 10)
    Object.assign(entry, { gesamt: total, abgerufen: seen.size, abgeschnitten: truncated })
    if (!search.stand) {
      entry.zustand = 'ausgangsstand'
      entry.neu = []
      search.stand = { geprueft: now, ids: Object.fromEntries([...seen.keys()].map((id) => [id, today])) }
    } else {
      entry.zustand = 'ok'
      const ids = search.stand.ids
      entry.neu = [...seen.values()].filter((o) => !ids[o.id])
      for (const id of seen.keys()) ids[id] = today
      // Ended listings never come back (a relisting gets a new itemId), so ids unseen
      // for over a year only make the file grow.
      const cutoff = new Date(Date.now() - 400 * 86_400_000).toISOString().slice(0, 10)
      for (const [id, last] of Object.entries(ids)) if (last < cutoff) delete ids[id]
      search.stand.geprueft = now
    }
    writeAtomic(file, data)
  }

  if (values.json) {
    console.log(JSON.stringify({ suchen: report }, null, 2))
  } else {
    if (!chosen.length) console.log('Keine gespeicherten Suchen.')
    for (const [i, e] of report.entries()) {
      const s = chosen[i]
      console.log(`## ${s.name}: ${describe(s.begriff, s.filter ?? {})}\n`)
      if (e.fehler) {
        const since = s.stand?.geprueft
        console.log(`eBay ${stateLine({ state: e.zustand, message: e.fehler })}. Nicht verglichen, Stand${since ? ` vom ${since.slice(0, 10)}` : ''} bleibt; Neues kommt beim nächsten erfolgreichen Lauf.\n`)
        continue
      }
      if (e.zustand === 'ausgangsstand') {
        console.log(`Ausgangsstand gesetzt: ${e.abgerufen} Angebote (von ${e.gesamt}) vermerkt, nicht als neu gezählt.\n`)
        continue
      }
      console.log(`${e.neu.length ? `${e.neu.length} neu` : 'Nichts Neues'} (${e.gesamt} Angebote insgesamt).`)
      if (e.abgeschnitten) console.log(`Nur die neuesten ${e.abgerufen} verglichen (--seiten ${maxPages}).`)
      if (e.neu.length) console.log(`\n${e.neu.map(offerMarkdown).join('\n')}`)
      console.log('')
    }
    if (failures) console.log(`Achtung: ${failures} Suche(n) ohne Antwort von eBay, siehe oben. Das ist kein „nichts Neues“.`)
  }
  process.exitCode = failures ? 3 : 0
} else {
  fail(`Unbekannter Befehl „${command}“.\n\n${usage}`)
}
