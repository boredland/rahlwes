// Die Archivsuche als Modul: der Code in ./ankai läuft hier direkt in Node (Typen werden
// beim Laden entfernt), ohne Worker und ohne HTTP-API. search.mjs ist die Kommandozeile
// dazu, der Skill suchabo importiert dieses Modul.

import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { runSearch } from './ankai/lib/search.ts'
import { providerCatalog } from './ankai/providers.ts'
import { SqliteStore } from './ankai/lib/store.ts'
import { importGedenkbuch as importRows } from './ankai/lib/gedenkbuch.ts'
import { refreshHmfIndex } from './ankai/lib/hmf.ts'
import { waybackSnapshots } from './ankai/lib/wayback.ts'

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

/** Settings for the adapters, from the environment unless given. */
export function environment({ dataDir = process.env.ARCHIVSUCHE_DATEN ?? DEFAULT_DATA_DIR, store } = {}) {
  return {
    store: store ?? new SqliteStore(join(dataDir, 'archivsuche.sqlite')),
    dataDir,
    EHRI_TOKEN: process.env.EHRI_TOKEN,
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

/** Wayback Machine snapshots of one address, oldest first. */
export function wayback(address, limit = 20) {
  return waybackSnapshots(address, limit, AbortSignal.timeout(60_000))
}
