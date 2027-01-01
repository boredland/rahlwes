/**
 * The archive search's domain types. This ran as a Cloudflare Worker (first standalone as
 * Ankai, then inside the website) and has run locally in Node since 2026-12-19, called by
 * the `archivsuche` skill; nothing here depends on a Worker binding any more.
 */

/** Provenance hint derived from the holding collection. Never a verdict about a person. */
export type RoleHint = 'victim' | 'perpetrator' | 'unknown'

export interface PersonEvent {
  type: string
  date?: string
  place?: string
}

export interface ArchiveRecord {
  source: string
  sourceId: string
  personName?: string
  role?: RoleHint
  birth?: { date?: string; place?: string }
  death?: { date?: string; place?: string }
  events?: PersonEvent[]
  documentType?: string
  holdingInstitution?: string
  reference?: string
  title?: string
  /** Dating of the object or record as the source gives it, never derived. */
  date?: string
  landingUrl: string
  /** Short excerpt of the finding text (scope & content). */
  preview?: string
  accessNote?: string
  /**
   * Title and text in a language Ann-Kathrin does not read (Hebrew), verbatim. The script
   * prints them with an empty translation field; the calling agent translates.
   */
  original?: { lang: string; title?: string; text?: string }
  /** Set when the hit came only from a guessed spelling (see `lib/hebrew.ts`). */
  guessedFrom?: string
  /** Labelled values of an object that have no field of their own, in display order. */
  facts?: { label: string; value: string }[]
  /** A picture of the object and the line the source prints under it, verbatim. */
  image?: { url: string; rights?: string }
  /** Set when the title alone would not have matched; such a hit never outranks a title hit. */
  matchedIn?: 'details'
  raw?: unknown
}

/** Normalized query passed to every adapter. */
export interface PersonQuery {
  name?: string
  keywords?: string
  birthYear?: number
  deathYear?: number
  limit: number
  cursor?: string
  nameVariants?: string[]
  /** Hebrew spellings of the name: given by the user, else guessed (`lib/hebrew.ts`). */
  hebrewNames?: string[]
  /** True when `hebrewNames` came from the user, not from the guess. */
  hebrewGiven?: boolean
  /** Internet Archive media type filter: texts, image, audio, movies. */
  mediaType?: string
  /** Arcinsys: only the hits of this archive, by its name or part of it. */
  archive?: string
  /** Newspapers: published in these years, "1933-1945" or "1938". */
  years?: string
  /** Newspapers: published in this town. */
  place?: string
}

export interface AdapterResult {
  records: ArchiveRecord[]
  total?: number
  cursor?: string
  /** How a web-flow source got through, when not directly (see `lib/transport.ts`). */
  route?: string
  /** Something the caller must know about a partial answer (one part failed, read cut short). */
  note?: string
  /**
   * What a local copy was searched on. When it changes, hits appear that are not new in the
   * collection, and a saved search takes them over without reporting them.
   */
  basis?: string
}

/** What an adapter is handed: its settings and the signal that ends it at the timeout. */
export interface Ctx {
  env: AnkaiEnv
  signal: AbortSignal
}

/** Where a request went once a direct one was blocked (see `lib/transport.ts`). */
export interface FetchProxy {
  url: string
  /** Fetched only when needed, so a search that never hits a block never asks `gh`. */
  token: () => Promise<string | undefined>
}

export interface AnkaiEnv {
  /** The local copy of the Gedenkbuch (`lib/store.ts`), filled by its live searches. */
  store: RecordStore
  EHRI_TOKEN?: string
  /** Free personal key for Europeana's search API. */
  EUROPEANA_KEY?: string
  /** Free personal key for the National Library of Israel's API. */
  NLI_API_KEY?: string
  /** FlareSolverr's `/v1` endpoint; tried when a site answers with a challenge. */
  FLARESOLVERR_URL?: string
  /** Last resort after FlareSolverr. */
  fetchProxy?: FetchProxy
  /** Skip straight to one step of `lib/transport.ts`, for debugging. */
  forceRoute?: 'FlareSolverr' | 'fetch-proxy'
  /** The skill's data folder; holds downloaded copies such as the HMF object list. */
  dataDir?: string
}

/** Records held on this machine, searched with SQLite FTS5. */
export interface RecordStore {
  /** Number of entries held for one source; 0 means the copy is empty, not "no hits". */
  count(source: string): number
  search(source: string, terms: string, limit: number, offset: number): { records: ArchiveRecord[]; total: number }
  /** Keep what a live source answered, so the copy grows with every search. */
  upsert?(rows: import('./lib/store.ts').RecordRow[], updatedAt: string): void
}

export interface ArchiveAdapter {
  id: string
  label: string
  role: 'records' | 'authority' | 'linkout'
  search(q: PersonQuery, ctx: Ctx): Promise<AdapterResult>
  /**
   * Runs only when a search names it in `sources`, never in a search over all sources (nor in
   * a saved search without it): for a source that is slow, makes many requests or holds
   * sensitive data (the NSDAP membership file).
   */
  onRequestOnly?: boolean
  /** `false`: a saved search asks this source only when it names it. */
  savedSearch?: false
  /** Milliseconds this source needs at least; a shorter overall timeout is raised for it. */
  minTimeoutMs?: number
  getRecord?(id: string, ctx: Ctx): Promise<ArchiveRecord | null>
}

export interface LinkOut {
  source: string
  label: string
  url: string
  note?: string
}

/**
 * What a source did with one query. Only `ok` and `no-hits` are answers; the other three
 * mean the source said nothing, and a client must not read that as "nothing found".
 * - `not-configured`: a secret the adapter needs is missing on the Worker.
 * - `unreachable`: the archive failed, timed out or answered in a shape we no longer parse.
 * - `empty`: a locally held copy has no entries at all (the Gedenkbuch before its import).
 */
export type SourceState = 'ok' | 'no-hits' | 'not-configured' | 'unreachable' | 'empty'

export interface PerSourceStatus {
  ok: boolean
  state: SourceState
  total?: number
  returned?: number
  cursor?: string
  route?: string
  note?: string
  /** See `AdapterResult.basis`. */
  basis?: string
  error?: string
}

export interface SearchResponse {
  query: PersonQuery
  results: ArchiveRecord[]
  linkouts: LinkOut[]
  perSource: Record<string, PerSourceStatus>
}

/** Serializable provider descriptor for the UI and the sources endpoint. */
export interface ProviderInfo {
  id: string
  label: string
  kind: 'records' | 'authority' | 'linkout'
  /** See `ArchiveAdapter.onRequestOnly`. */
  onRequestOnly?: boolean
}
