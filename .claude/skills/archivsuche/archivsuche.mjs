// Die Archivsuche als Modul: der Code in ./ankai läuft hier direkt in Node (Typen werden
// beim Laden entfernt), ohne Worker und ohne HTTP-API. search.mjs ist die Kommandozeile
// dazu, der Skill suchabo importiert dieses Modul.

import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { runSearch } from './ankai/lib/search.ts'
import { providerCatalog } from './ankai/providers.ts'
import { SqliteStore } from './ankai/lib/store.ts'
import { importGedenkbuch as importRows } from './ankai/lib/gedenkbuch.ts'
import { loadHmfIndex, refreshHmfIndex } from './ankai/lib/hmf.ts'
import { refreshBundesarchiv } from './ankai/lib/bundesarchiv.ts'
import { refreshSchweiz } from './ankai/lib/schweiz.ts'
import { refreshRoseValland } from './ankai/lib/rose-valland.ts'
import { refreshAgorha } from './ankai/lib/agorha.ts'
import { refreshEpidat } from './ankai/lib/epidat.ts'
import { importSaarland as importFindbuch } from './ankai/lib/saarland.ts'
import { buildHmfDetails } from './ankai/lib/hmf-details.ts'
import { loadFromCommonCrawl } from './ankai/lib/hmf-commoncrawl.ts'
import { isCoin, loadedIds, loadHmfPages } from './ankai/lib/hmf-load.ts'
import { loadManuscript } from './ankai/lib/hmf-reiffenstein.ts'
import { waybackSnapshots } from './ankai/lib/wayback.ts'
import { readEntryPage } from './ankai/lib/entry-page.ts'
import { EXPORT_LIMIT, queryGedenkbuch } from './ankai/adapters/gedenkbuch.ts'

export const DEFAULT_DATA_DIR = join(homedir(), '.orca/bots/rahlbot/archivsuche')
const DEFAULT_FLARESOLVERR = 'http://localhost:8191/v1'
const DEFAULT_FETCH_PROXY = 'https://fetch-proxy.jonas-strassel.de/'

// The token is read only when a request actually needs the proxy, and kept in memory:
// never printed, never written. `gh variable get` works for anyone logged in to `gh`
// with access to boredland/intensive-dance, where it is stored as a variable.
function proxyToken() {
  let cached
  return async () => {
    if (cached !== undefined) return cached || undefined
    cached = process.env.FETCH_PROXY_TOKEN ?? ''
    if (!cached) {
      try {
        cached = execFileSync('gh', ['variable', 'get', 'FETCH_PROXY_TOKEN', '-R', 'boredland/intensive-dance'], {
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'ignore'],
        }).trim()
      } catch {
        cached = ''
      }
    }
    return cached || undefined
  }
}

// Keys entered with geheimnis-setzen (`NAME='value'` lines). Read, never printed.
function secretFile(service, name) {
  try {
    const text = readFileSync(join(homedir(), '.config/rahlbot', `${service}.env`), 'utf8')
    return text.match(new RegExp(`^${name}='([^']*)'$`, 'm'))?.[1] || undefined
  } catch {
    return undefined
  }
}

/** Settings for the adapters, from the environment unless given. */
export function environment({ dataDir = process.env.ARCHIVSUCHE_DATEN ?? DEFAULT_DATA_DIR, store } = {}) {
  return {
    store: store ?? new SqliteStore(join(dataDir, 'archivsuche.sqlite')),
    dataDir,
    EHRI_TOKEN: process.env.EHRI_TOKEN,
    EUROPEANA_KEY: process.env.EUROPEANA_KEY ?? secretFile('europeana', 'EUROPEANA_KEY'),
    NLI_API_KEY: process.env.NLI_API_KEY ?? secretFile('nli', 'NLI_API_KEY'),
    FLARESOLVERR_URL: process.env.FLARESOLVERR_URL ?? DEFAULT_FLARESOLVERR,
    fetchProxy: { url: process.env.FETCH_PROXY_URL ?? DEFAULT_FETCH_PROXY, token: proxyToken() },
    forceRoute: { flaresolverr: 'FlareSolverr', 'fetch-proxy': 'fetch-proxy' }[process.env.ARCHIVSUCHE_WEG ?? ''],
  }
}

/**
 * Searches all sources (or `params.sources`, comma-separated ids). The result has
 * `perSource[id].state`: only `ok` and `no-hits` are answers.
 */
export async function search(params, env = environment()) {
  return runSearch(params, env)
}

export function catalog() {
  return providerCatalog
}

/** Reads a Gedenkbuch CSV export into the local copy. Returns the number of rows. */
export function importGedenkbuch(file, env = environment()) {
  return importRows(env.store, readFileSync(file))
}

/** Downloads the Historisches Museum Frankfurt's object list again. Returns the number of objects. */
export async function refreshHmf(env = environment()) {
  return (await refreshHmfIndex(env.dataDir)).objects.length
}

/** Reads the Saarland finding aid (XML, saved from a browser). Returns the number of files in it. */
export function importSaarland(file, env = environment()) {
  return importFindbuch(env.dataDir, readFileSync(file, 'utf8'))
}

/** Loads the Bundesarchiv's finding aids again (about 800 MB). Returns the counts. */
export function renewBundesarchiv(env = environment(), progress) {
  return refreshBundesarchiv(env.dataDir, { progress })
}

/** Loads the Swiss refugee lists again. Returns their counts. */
export function renewSchweiz(env = environment()) {
  return refreshSchweiz(env.dataDir)
}

/** Loads the French list of recovered works (MNR) again. Returns the number of entries. */
export async function renewRoseValland(env = environment()) {
  return (await refreshRoseValland(env.dataDir)).entries.length
}

/** Loads the two AGORHA databases again. Returns the number of entries. */
export async function renewAgorha(env = environment()) {
  return (await refreshAgorha(env.dataDir)).entries.length
}

/** Loads the Epidat copy again. Returns its counts. */
export function renewEpidat(env = environment()) {
  return refreshEpidat(env.dataDir)
}

/**
 * Loads archived object pages of the museum for at most `minutes`, from Common Crawl or, with
 * `wayback`, from the Internet Archive, then reads all pages on disk into the details index.
 * Returns the load report plus the number of objects with details.
 */
export async function loadHmfDetailPages({ wayback: fromWayback, ...options } = {}, env = environment()) {
  const { objects } = await loadHmfIndex(env.dataDir)
  const open = fromWayback ? openObjects(objects, env.dataDir).map((o) => o.id) : undefined
  const report = fromWayback
    ? await loadHmfPages(env.dataDir, objects, { ...options, coins: false, ids: open })
    : await loadFromCommonCrawl(env.dataDir, objects, options)
  const manuscript = fromWayback ? { loaded: 0, failed: [] } : await loadManuscript(env.dataDir)
  return { ...report, manuscript, ...(await rebuildHmfDetails(env)) }
}

// Values from other sources do not close an object: its own page is still missing.
const openObjects = (objects, dataDir) => {
  const loaded = new Set(loadedIds(dataDir))
  return objects.filter((o) => !isCoin(o) && !loaded.has(o.id))
}

/** Reads the pages on disk again, without any request, and lists the objects still open. */
export async function rebuildHmfDetails(env = environment()) {
  const { index, unreadable } = buildHmfDetails(env.dataDir)
  const open = openObjects((await loadHmfIndex(env.dataDir)).objects, env.dataDir)
  writeFileSync(join(env.dataDir, 'hmf-offen.json'), JSON.stringify(open))
  return { details: Object.keys(index.objects).length, unreadable, open: open.length }
}

/** One entry page of Proveana, Lost Art or the UB Frankfurt, read because its hit is of interest. */
export function entryPage(address, name, env = environment()) {
  return readEntryPage(address, { env, signal: AbortSignal.timeout(90_000) }, name)
}

/** Wayback Machine snapshots of one address, oldest first. */
export function wayback(address, limit = 20) {
  return waybackSnapshots(address, limit, AbortSignal.timeout(60_000))
}

/**
 * Asks the Gedenkbuch for each term in turn and keeps every entry it exports, with a pause
 * between terms. Each term is one name search and one CSV export, as a visitor would make.
 * Returns one line per term: `{ term, total, kept, error? }`.
 */
export async function loadGedenkbuch(terms, env = environment(), { pauseMs = 10_000, timeoutMs = 300_000, onTerm } = {}) {
  const report = []
  for (const [i, term] of terms.entries()) {
    if (i > 0) await new Promise((resolve) => setTimeout(resolve, pauseMs))
    const line = { term, total: 0, kept: 0 }
    try {
      const answer = await queryGedenkbuch(term, { env, signal: AbortSignal.timeout(timeoutMs) })
      line.total = answer.total
      if (answer.total > answer.rows.length) line.error = `${answer.total} Treffer, mehr als ${EXPORT_LIMIT}: genauer fassen`
      env.store.upsert(answer.rows, new Date().toISOString())
      line.kept = answer.rows.length
    } catch (error) {
      line.error = error instanceof Error ? error.message : String(error)
    }
    report.push(line)
    onTerm?.(line)
  }
  return report
}
