#!/usr/bin/env node
// Sucht Personen in der NSDAP-Mitgliederkartei der NARA (Serie 12044361, Ortsgruppen- und
// Zentralkartei, über 5.000 Filmrollen) ad hoc: über NARAs eigenen OCR-Text je Seite und
// die alphabetische Ordnung der Rollen, ohne die Rollen herunterzuladen. Die Transkriptions-
// API aus nzs (D1) ist offline; dieses Skript braucht keinen Zugang und keine Schlüssel.

import dns from 'node:dns'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import {
  SERIES, blockKey, catalogLink, classifyPage, compareKey, confidence, findBlock, findRoll, imageUrl, koelner,
  parseQuery, parseRollTitle, queryKey, readFields, rollOrder, scorePage, show,
} from './lib.mjs'

// NARA ist nur über IPv4 erreichbar; über IPv6 hängen die Abrufe auf diesem Rechner.
dns.setDefaultResultOrder('ipv4first')

const here = dirname(fileURLToPath(import.meta.url))
const NARA = 'https://catalog.archives.gov/proxy'
const SERIES_ID = '12044361'
// 40 Seiten je Block: genug Karten, dass ein falsch gelesener Name den Schlüssel nicht kippt.
const BLOCK = 40
const START_BLOCK = 40

const usage = `Aufruf:
  node kartei.mjs suche "<Name>" [Optionen]    Person suchen („Nachname, Vorname“ oder „Vorname Nachname“)
  node kartei.mjs seite <Rolle> <Seite>         NARA-Text und gelesene Felder einer Seite (und der nächsten)
  node kartei.mjs bild <Rolle> <Seite>          Seitenbild als JPEG speichern, zum Selbstlesen
  node kartei.mjs rollen [--ausgabe <datei>]    Rollenliste neu von NARA holen

<Rolle> ist z. B. MFOK-Z0097 oder die NARA-ID der Rolle.

Optionen für suche:
  --serie MFOK|MFKL     nur eine Kartei (Standard: beide)
  --rolle MFOK-H0104    von Hand: diese Rolle lesen statt einzugrenzen (mit --ab <Seite>,
                        --max-seiten, Standard dann 200)
  --max-seiten 600      höchstens so viele Seiten je Kartei lesen
  --limit 15            höchstens so viele Treffer je Kartei zeigen
  --json                rohe Treffer
  --daten <ordner>      Standard: $NSDAP_KARTEI_DATEN oder ~/.orca/bots/rahlbot/nsdap-kartei`

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    serie: { type: 'string' },
    rolle: { type: 'string' },
    ab: { type: 'string' },
    'max-seiten': { type: 'string' },
    limit: { type: 'string' },
    json: { type: 'boolean' },
    daten: { type: 'string' },
    ausgabe: { type: 'string' },
    breite: { type: 'string' },
    help: { type: 'boolean', short: 'h' },
  },
})

const [command, ...args] = positionals
if (values.help || !command) {
  console.log(usage)
  process.exit(values.help ? 0 : 2)
}

const dataDir = values.daten ?? process.env.NSDAP_KARTEI_DATEN ?? join(homedir(), '.orca/bots/rahlbot/nsdap-kartei')
mkdirSync(dataDir, { recursive: true })

// --- Netz ------------------------------------------------------------------------------

async function getJson(url) {
  let last
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { accept: 'application/json', 'user-agent': 'rahlwes-nsdap-kartei/1.0' },
        signal: AbortSignal.timeout(60_000),
      })
      const body = await res.text()
      // Bei Überlast antwortet NARA mit der HTML-Seite des Katalogs statt mit JSON.
      if (res.ok && body.trimStart().startsWith('{')) return JSON.parse(body)
      last = new Error(`HTTP ${res.status}${res.ok ? ', kein JSON' : ''}`)
    } catch (e) {
      last = e
    }
    await new Promise((r) => setTimeout(r, 1500 * 2 ** attempt))
  }
  throw new Error(`NARA nicht erreichbar (${url.replace(NARA, '')}): ${last?.message ?? last}`)
}

async function extractedText(naId, page, limit) {
  const data = await getJson(`${NARA}/extractedText/${naId}?page=${page}&limit=${limit}`)
  return {
    total: Number(data.total) || 0,
    objects: (data.digitalObjects ?? []).map((o, i) => ({
      seite: (page - 1) * limit + i + 1,
      objectId: o.objectId,
      text: o.extractedText ?? '',
    })),
  }
}

// --- Rollen und Zwischenspeicher -------------------------------------------------------

function loadRolls() {
  const own = join(dataDir, 'rollen.tsv')
  const file = existsSync(own) ? own : join(here, 'rollen.tsv')
  const rolls = readFileSync(file, 'utf8').trim().split('\n').slice(1).map((line) => {
    const [naId, serie, nummer] = line.split('\t')
    return { naId, serie, nummer }
  })
  const bySeries = {}
  for (const r of rolls) (bySeries[r.serie] ??= []).push(r)
  for (const list of Object.values(bySeries)) list.sort(rollOrder)
  return { rolls, bySeries }
}

const cacheFile = join(dataDir, 'cache.json')
const cache = existsSync(cacheFile) ? JSON.parse(readFileSync(cacheFile, 'utf8')) : {}
cache.start ??= {}
cache.total ??= {}
cache.block ??= {}
function saveCache() {
  writeFileSync(`${cacheFile}.tmp`, JSON.stringify(cache))
  renameSync(`${cacheFile}.tmp`, cacheFile)
}

let requests = 0
const debug = (msg) => { if (process.env.NSDAP_KARTEI_DEBUG) console.error(msg) }

async function startKey(roll) {
  if (roll.naId in cache.start) return cache.start[roll.naId]
  requests++
  const { total, objects } = await extractedText(roll.naId, 1, START_BLOCK)
  cache.total[roll.naId] = total
  cache.start[roll.naId] = blockKey(objects.map((o) => o.text))
  debug(`Anfang ${roll.serie}-${roll.nummer}: ${cache.start[roll.naId]}`)
  saveCache()
  return cache.start[roll.naId]
}

async function total(roll) {
  if (!(roll.naId in cache.total)) await startKey(roll)
  return cache.total[roll.naId]
}

async function readBlock(roll, b) {
  requests++
  const { objects } = await extractedText(roll.naId, b + 1, BLOCK)
  cache.block[`${roll.naId}:${BLOCK}:${b}`] = blockKey(objects.map((o) => o.text))
  debug(`Block ${roll.serie}-${roll.nummer} S. ${b * BLOCK + 1}: ${cache.block[`${roll.naId}:${BLOCK}:${b}`]}`)
  return objects
}

async function keyOfBlock(roll, b) {
  const id = `${roll.naId}:${BLOCK}:${b}`
  if (!(id in cache.block)) {
    await readBlock(roll, b)
    saveCache()
  }
  return cache.block[id]
}

function resolveRoll(spec) {
  const { rolls } = loadRolls()
  const s = String(spec).replace(/^A3340-/, '')
  const roll = rolls.find((r) => r.naId === s || `${r.serie}-${r.nummer}` === s)
  if (!roll) throw new Error(`Rolle ${spec} nicht in der Rollenliste.`)
  return roll
}

// --- Suche -----------------------------------------------------------------------------

async function searchSeries(serie, rolls, query, maxPages, start, options) {
  const wanted = queryKey(query)
  let i
  let b
  if (start) {
    i = rolls.indexOf(start.roll)
    b = Math.floor((start.page - 1) / BLOCK)
  } else {
    i = await findRoll(rolls.length, (k) => startKey(rolls[k]), wanted, options)
    // Der Name kann schon am Ende der vorigen Rolle beginnen.
    if (i > 0 && compareKey(wanted, (await startKey(rolls[i])) ?? '~', options) === 0) i--
  }

  const matches = []
  const read = []
  let roll = rolls[i]
  let blocks = Math.ceil((await total(roll)) / BLOCK)
  b ??= Math.max(0, (await findBlock(blocks, (k) => keyOfBlock(roll, k), wanted, options)) - 1)
  let pages = 0
  let complete = false
  let stopKey
  let after = 0

  while (pages < maxPages) {
    const objects = await readBlock(roll, b)
    pages += objects.length
    const last = read.at(-1)
    if (last?.roll === roll && last.bis === objects[0]?.seite - 1) last.bis = objects.at(-1)?.seite ?? last.bis
    else if (objects.length) read.push({ roll, von: objects[0].seite, bis: objects.at(-1).seite })
    objects.forEach((o, idx) => {
      // Die Rückseite folgt der Vorderseite; NARA liest dort manchmal noch einen Rest.
      const next = objects[idx + 1]
      const back = next && classifyPage(next.text) === 'back' ? next.seite : undefined
      for (const m of scorePage(o.text, query)) {
        matches.push({ ...m, serie, roll, seite: o.seite, objectId: o.objectId, rueckseite: back })
      }
    })
    const key = cache.block[`${roll.naId}:${BLOCK}:${b}`]
    // Erst nach zwei Blöcken hinter dem Namen aufhören: ein falsch gelesener Vorname
    // („Tranz“ für Franz) ergibt sonst einen Schlüssel hinter „Krautkrämer“ mitten in „Kraus“.
    if (!start && key && compareKey(wanted, key, options) > 0) {
      if (++after >= 2) { complete = true; stopKey = key; break }
    } else if (key) after = 0
    b++
    if (b >= blocks) {
      if (i + 1 >= rolls.length) { complete = true; break }
      roll = rolls[++i]
      blocks = Math.ceil((await total(roll)) / BLOCK)
      b = 0
    }
  }
  saveCache()
  return { serie, matches, read, complete, stopKey }
}

const where = (m) => `A3340-${m.roll.serie}-${m.roll.nummer}, Seite ${m.seite}${m.karten > 1 ? `, Karte ${m.karte} von ${m.karten}` : ''}`

function formatMatch(m) {
  const f = readFields(m.text)
  const excerpt = m.text.trim().split('\n').map((l) => l.trim()).filter(Boolean).join(' | ')
  const lines = [
    `### ${m.gelesen} (${where(m)})`,
    `- Wohnung: ${show(f.wohnung)}; Ortsgruppe: ${show(f.ortsgruppe)}; Gau: ${show(f.gau)}`,
    `- Mitgliedsnummer: ${show(f.mitgliedsnummer)}`,
    `- Beruf: ${show(f.beruf)}`,
    `- Geburtsdatum: ${show(f.geburtsdatum)}; Geburtsort: ${show(f.geburtsort)}`,
    `- Sicherheit: ${confidence(m)} (NARA-OCR; Felder aus ungeordnetem Text zugeordnet, vor dem Weitergeben am Bild prüfen)`,
    `- Fundstelle: ${SERIES[m.serie]}, ${where(m)}${m.rueckseite ? ` (Rückseite: Seite ${m.rueckseite})` : ''}; NARA-ID der Rolle ${m.roll.naId}, Objekt ${m.objectId}`,
    `- [Im NARA-Katalog](${catalogLink(m.roll.naId, m.seite)}) · [Bild (TIFF, ~15 MB)](${imageUrl(m.roll, m.seite)})`,
    `- NARA-Text der Karte: „${excerpt.slice(0, 400)}${excerpt.length > 400 ? ' …' : ''}“`,
  ]
  return lines.join('\n')
}

async function cmdSearch() {
  const input = args.join(' ').trim()
  if (!input) { console.error('suche braucht einen Namen.'); process.exit(2) }
  const query = parseQuery(input)
  const { bySeries } = loadRolls()
  // Von Hand: eine Rolle ab einer Seite lesen, ohne Eingrenzung und ohne Abbruch am Alphabet.
  const start = values.rolle ? { roll: resolveRoll(values.rolle), page: Number(values.ab ?? 1) } : undefined
  const wanted = start ? [start.roll.serie] : values.serie ? [values.serie.toUpperCase()] : ['MFOK', 'MFKL']
  for (const s of wanted) if (!bySeries[s]) { console.error(`Unbekannte Serie ${s}. Verfügbar: MFOK, MFKL`); process.exit(2) }
  const maxPages = Number(values['max-seiten'] ?? 600)
  const limit = Number(values.limit ?? 15)

  const results = []
  for (const s of wanted) {
    try {
      if (start) {
        results.push(await searchSeries(s, bySeries[s], query, Number(values['max-seiten'] ?? 200), { ...start, roll: bySeries[s].find((r) => r.naId === start.roll.naId) }))
        continue
      }
      const first = await searchSeries(s, bySeries[s], query, maxPages)
      // Kein Karte mit dem Nachnamen: vielleicht liegt er hinter einer Variantengruppe.
      if (!first.matches.some((m) => m.nachname >= 0.85)) {
        const second = first.stopKey && await searchSeries(s, bySeries[s], query, maxPages, undefined, { group: koelner(first.stopKey.split('|')[0].replace('*', '')) })
        if (second) {
        const seen = new Set(first.matches.map((m) => `${m.roll.naId}:${m.seite}:${m.karte}`))
        first.matches.push(...second.matches.filter((m) => !seen.has(`${m.roll.naId}:${m.seite}:${m.karte}`)))
        first.read.push(...second.read)
        first.complete &&= second.complete
        }
      }
      results.push(first)
    } catch (e) {
      results.push({ serie: s, error: e.message })
    }
  }

  if (values.json) {
    console.log(JSON.stringify(results.map((r) => ({
      ...r,
      read: r.read?.map((x) => ({ rolle: `${x.roll.serie}-${x.roll.nummer}`, von: x.von, bis: x.bis })),
      matches: r.matches?.map(({ roll, ...m }) => ({ ...m, rolle: `${roll.serie}-${roll.nummer}`, rollNaId: roll.naId, felder: readFields(m.text) })),
    })), null, 2))
  } else {
    console.log(`# NSDAP-Kartei: ${query.vorname ? `${query.nachname}, ${query.vorname}` : query.nachname}\n`)
    for (const r of results) {
      console.log(`## ${SERIES[r.serie]}\n`)
      if (r.error) {
        console.log(`NICHT DURCHSUCHT: ${r.error}\n`)
        continue
      }
      const span = r.read.map((x) => `${x.roll.nummer} S. ${x.von}–${x.bis}`).join(', ')
      const note = r.complete ? '' : start ? ' (von Hand gewählter Bereich)' : ` (abgebrochen nach ${maxPages} Seiten, der Name läuft weiter: --max-seiten erhöhen)`
      console.log(`Gelesen: ${span}${note}\n`)
      const sorted = r.matches.sort((a, b) => b.score - a.score || a.seite - b.seite)
      // Mit Vornamen: was beim Vornamen nicht passt, nur als Zeile, denn NARA liest Vornamen
      // oft falsch („Zwanzig Knol“) – weglassen wäre falsch, gleichrangig zeigen auch.
      const good = sorted.filter((m) => m.vorname === undefined || m.vorname >= 0.7)
      const rest = sorted.filter((m) => !good.includes(m))
      if (!sorted.length) console.log('Keine passende Karte im gelesenen Bereich.\n')
      for (const m of good.slice(0, limit)) console.log(`${formatMatch(m)}\n`)
      if (good.length > limit) console.log(`… ${good.length - limit} weitere mit passendem Vornamen (--limit).\n`)
      if (rest.length) {
        console.log(`Gleicher oder ähnlicher Nachname, Vorname anders gelesen (${rest.length}):\n`)
        for (const m of rest.slice(0, 10)) console.log(`- ${m.gelesen}: ${where(m)} – ${catalogLink(m.roll.naId, m.seite)}`)
        if (rest.length > 10) console.log(`- … ${rest.length - 10} weitere (alle mit --json)`)
        console.log()
      }
    }
  }
  console.error(`(${requests} Abrufe bei NARA)`)
  process.exit(results.some((r) => r.error) ? 3 : 0)
}

async function cmdPage() {
  const roll = resolveRoll(args[0])
  const page = Number(args[1])
  if (!page) { console.error('seite braucht Rolle und Seitenzahl.'); process.exit(2) }
  const { total: n, objects } = await extractedText(roll.naId, page, 1)
  const next = page < n ? (await extractedText(roll.naId, page + 1, 1)).objects : []
  for (const o of [...objects, ...next]) {
    console.log(`## A3340-${roll.serie}-${roll.nummer}, Seite ${o.seite} von ${n} (${classifyPage(o.text)})`)
    console.log(`[Katalog](${catalogLink(roll.naId, o.seite)}) · [Bild](${imageUrl(roll, o.seite)}) · Objekt ${o.objectId}\n`)
    const f = readFields(o.text)
    if (classifyPage(o.text) === 'front') {
      for (const [k, v] of Object.entries(f)) console.log(`- ${k}: ${show(v)}`)
      console.log()
    }
    console.log('```\n' + o.text.trim() + '\n```\n')
  }
}

async function cmdImage() {
  const roll = resolveRoll(args[0])
  const page = Number(args[1])
  if (!page) { console.error('bild braucht Rolle und Seitenzahl.'); process.exit(2) }
  const { default: sharp } = await import('sharp')
  const url = imageUrl(roll, page)
  const res = await fetch(url, { signal: AbortSignal.timeout(120_000), headers: { 'user-agent': 'rahlwes-nsdap-kartei/1.0' } })
  if (!res.ok) { console.error(`Bild nicht abrufbar (HTTP ${res.status}): ${url}`); process.exit(3) }
  const dir = values.ausgabe ?? join(dataDir, 'bilder')
  mkdirSync(dir, { recursive: true })
  const file = join(dir, `A3340-${roll.serie}-${roll.nummer}-${String(page).padStart(5, '0')}.jpg`)
  // Der Mikrofilm zeigt die Karte klein auf hellem Papier in breitem schwarzem Rand. Zum
  // Lesen wird auf die Schrift zugeschnitten: erst das helle Papier, darin die dunklen Zeichen.
  const source = sharp(Buffer.from(await res.arrayBuffer())).grayscale()
  const { width, height } = await source.metadata()
  const box = await textBox(source.clone(), width, height)
  await source
    .extract(box)
    .resize({ width: Number(values.breite ?? 1600), withoutEnlargement: true })
    .normalise()
    .jpeg({ quality: 85 })
    .toFile(file)
  console.log(file)
}

/** Ausschnitt mit der Schrift der Karte, in Pixeln des Originals. */
async function textBox(image, width, height) {
  const scale = 400 / width
  const { data, info } = await image.resize({ width: 400 }).raw().toBuffer({ resolveWithObject: true })
  const w = info.width
  const h = info.height
  const at = (x, y) => data[y * w + x]
  const span = (means, ok) => {
    let best = [0, means.length - 1]
    let start = -1
    means.forEach((m, i) => {
      if (ok(m) && start < 0) start = i
      if ((!ok(m) || i === means.length - 1) && start >= 0) {
        const end = ok(m) ? i : i - 1
        if (end - start > best[1] - best[0] || best[0] === 0 && best[1] === means.length - 1) best = [start, end]
        start = -1
      }
    })
    return best
  }
  const colMean = Array.from({ length: w }, (_, x) => { let n = 0; for (let y = 0; y < h; y++) n += at(x, y); return n / h })
  const [x0, x1] = span(colMean, (m) => m > 140)
  // Zeilen nur über die Papierbreite mitteln, sonst ziehen die schwarzen Filmränder sie herunter.
  const rowMean = Array.from({ length: h }, (_, y) => { let n = 0; for (let x = x0; x <= x1; x++) n += at(x, y); return n / (x1 - x0 + 1) })
  const [y0, y1] = span(rowMean, (m) => m > 140)
  // Zeilen und Spalten mit Tinte: auf dem Papier ist der Mittelwert sonst fast reines Weiß.
  // Dunkle Punkte zu zählen ging nicht, die Punktlinien des Vordrucks sind verkleinert zu blass.
  const inset = 4
  const ink = (values) => values.flatMap((m, i) => (m < 250 ? [i] : []))
  const paperRows = Array.from({ length: y1 - y0 - 2 * inset + 1 }, (_, k) => {
    const y = y0 + inset + k
    let n = 0
    for (let x = x0 + inset; x <= x1 - inset; x++) n += at(x, y)
    return n / (x1 - x0 - 2 * inset + 1)
  })
  const paperCols = Array.from({ length: x1 - x0 - 2 * inset + 1 }, (_, k) => {
    const x = x0 + inset + k
    let n = 0
    for (let y = y0 + inset; y <= y1 - inset; y++) n += at(x, y)
    return n / (y1 - y0 - 2 * inset + 1)
  })
  const rows = ink(paperRows).map((k) => y0 + inset + k)
  const cols = ink(paperCols).map((k) => x0 + inset + k)
  let [tx0, tx1, ty0, ty1] = [cols[0], cols.at(-1), rows[0], rows.at(-1)]
  if (!(tx1 > tx0 && ty1 > ty0)) [tx0, tx1, ty0, ty1] = [x0, x1, y0, y1]
  const pad = 8
  const left = Math.max(0, Math.floor((tx0 - pad) / scale))
  const top = Math.max(0, Math.floor((ty0 - pad) / scale))
  return {
    left, top,
    width: Math.min(width - left, Math.ceil((tx1 - tx0 + 2 * pad) / scale)),
    height: Math.min(height - top, Math.ceil((ty1 - ty0 + 2 * pad) / scale)),
  }
}

async function cmdRolls() {
  const rows = []
  for (let page = 1; ; page++) {
    const data = await getJson(`${NARA}/records/search?ancestorNaId=${SERIES_ID}&limit=100&page=${page}&abbreviated=true`)
    const hits = data.body.hits.hits
    for (const h of hits) {
      const r = h._source.record
      const p = parseRollTitle(r.title)
      if (p) rows.push({ naId: String(r.naId), ...p })
    }
    if (hits.length < 100) break
    await new Promise((r) => setTimeout(r, 300))
  }
  const unique = [...new Map(rows.map((r) => [r.naId, r])).values()]
  unique.sort((a, b) => a.serie.localeCompare(b.serie) || rollOrder(a, b))
  const out = values.ausgabe ?? join(dataDir, 'rollen.tsv')
  writeFileSync(out, ['naId\tserie\tnummer', ...unique.map((r) => `${r.naId}\t${r.serie}\t${r.nummer}`)].join('\n') + '\n')
  console.log(`${unique.length} Rollen nach ${out} geschrieben.`)
}

const commands = { suche: cmdSearch, seite: cmdPage, bild: cmdImage, rollen: cmdRolls }
if (!commands[command]) {
  console.error(`Unbekannter Befehl ${command}.\n\n${usage}`)
  process.exit(2)
}
try {
  await commands[command]()
} catch (e) {
  console.error(e.message)
  process.exit(3)
}
