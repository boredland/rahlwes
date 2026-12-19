// Die Suche der NSDAP-Kartei als Modul: kartei.mjs (Kommandozeile) und der Adapter
// `nsdap-kartei` der Archivsuche nutzen beide diese Funktionen, damit es sie nur einmal gibt.

import dns from 'node:dns'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { blockKey, classifyPage, compareKey, findBlock, findRoll, koelner, parseQuery, queryKey, rollOrder, scorePage } from './lib.mjs'

// NARA ist nur über IPv4 erreichbar; über IPv6 hängen die Abrufe auf diesem Rechner.
dns.setDefaultResultOrder('ipv4first')

const here = dirname(fileURLToPath(import.meta.url))
export const NARA = 'https://catalog.archives.gov/proxy'
export const SERIES_ID = '12044361'
// 40 Seiten je Block: genug Karten, dass ein falsch gelesener Name den Schlüssel nicht kippt.
const BLOCK = 40
const START_BLOCK = 40

export const DEFAULT_DATA_DIR = join(homedir(), '.orca/bots/rahlbot/nsdap-kartei')

/**
 * Eine Kartei-Sitzung über einem Datenordner (Rollenliste, Zwischenspeicher). `signal` bricht
 * alle Abrufe ab, etwa wenn die Archivsuche ihr Zeitlimit erreicht.
 */
export function createKartei({ dataDir = process.env.NSDAP_KARTEI_DATEN ?? DEFAULT_DATA_DIR, signal } = {}) {
  mkdirSync(dataDir, { recursive: true })
  const session = { requests: 0 }

  // --- Netz ------------------------------------------------------------------------------

  async function getJson(url) {
    let last
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        const res = await fetch(url, {
          headers: { accept: 'application/json', 'user-agent': 'rahlwes-nsdap-kartei/1.0' },
          signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(60_000)]) : AbortSignal.timeout(60_000),
        })
        const body = await res.text()
        // Bei Überlast antwortet NARA mit der HTML-Seite des Katalogs statt mit JSON.
        if (res.ok && body.trimStart().startsWith('{')) return JSON.parse(body)
        last = new Error(`HTTP ${res.status}${res.ok ? ', kein JSON' : ''}`)
      } catch (e) {
        if (signal?.aborted) throw e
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

  const debug = (msg) => { if (process.env.NSDAP_KARTEI_DEBUG) console.error(msg) }

  async function startKey(roll) {
    if (roll.naId in cache.start) return cache.start[roll.naId]
    session.requests++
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
    session.requests++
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

  /**
   * Sucht einen Namen in beiden Karteien (oder `serie`). Je Kartei ein Ergebnis mit `matches`,
   * `read`, `complete`, oder mit `error`, wenn sie nicht gelesen werden konnte.
   * `rolle`/`ab`: von Hand eine Rolle ab einer Seite lesen, ohne Eingrenzung.
   */
  async function search(input, { serie, rolle, ab, maxPages = 600 } = {}) {
    const query = parseQuery(input)
    const { bySeries } = loadRolls()
    // Von Hand: eine Rolle ab einer Seite lesen, ohne Eingrenzung und ohne Abbruch am Alphabet.
    const start = rolle ? { roll: resolveRoll(rolle), page: Number(ab ?? 1) } : undefined
    const wanted = start ? [start.roll.serie] : serie ? [serie.toUpperCase()] : ['MFOK', 'MFKL']
    for (const s of wanted) if (!bySeries[s]) throw new Error(`Unbekannte Serie ${s}. Verfügbar: MFOK, MFKL`)

    const results = []
    for (const s of wanted) {
      try {
        if (start) {
          results.push(await searchSeries(s, bySeries[s], query, maxPages, { ...start, roll: bySeries[s].find((r) => r.naId === start.roll.naId) }))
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
        if (signal?.aborted) throw e
        results.push({ serie: s, error: e.message })
      }
    }
    return { query, start, results }
  }

  return { search, extractedText, resolveRoll, getJson, session }
}

