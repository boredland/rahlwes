// eBay Browse API, nur lesend: Token holen, suchen, Antworten in Angebote übersetzen und
// Fehler in die drei Zustände der anderen Skills einordnen. Kein Netz ohne übergebenes
// `fetch`, damit die Tests ohne eBay laufen.
//
// The keys file is a secret. Nothing in here may put a key, the Basic header or the token
// into an error message, a log line or a file: errors carry the HTTP status and eBay's own
// message only.

import { readFileSync } from 'node:fs'

export const MARKETPLACE = 'EBAY_DE'
export const SCOPE = 'https://api.ebay.com/oauth/api_scope'
export const MAX_LIMIT = 200
// The Browse API refuses offsets past 10,000 for search.
export const MAX_OFFSET = 9_999
// Default daily quota of the Browse API is 5,000 calls; stop earlier so a weekly run
// never fails halfway because someone searched a lot by hand that day.
export const DAILY_BUDGET = 4_500

export class EbayError extends Error {
  /** @param {'not-configured'|'unreachable'|'limit'} state */
  constructor(state, message, status) {
    super(message)
    this.state = state
    this.status = status
  }
}

export const STATE_TEXT = {
  'not-configured': 'NICHT EINGERICHTET',
  unreachable: 'NICHT ERREICHBAR',
  limit: 'LIMIT',
}

/** Liest NAME='wert' (auch "wert" oder wert) aus der Schlüsseldatei. Gibt nur zurück, was gefunden wurde. */
export function readKeys(path) {
  let text
  try {
    text = readFileSync(path, 'utf8')
  } catch (error) {
    throw new EbayError(
      'not-configured',
      error.code === 'ENOENT' ? `Schlüsseldatei ${path} fehlt` : `Schlüsseldatei ${path} nicht lesbar (${error.code ?? 'Fehler'})`,
    )
  }
  const keys = {}
  for (const raw of text.split('\n')) {
    const line = raw.trim()
    if (!line || line.startsWith('#')) continue
    const m = /^(?:export\s+)?([A-Z0-9_]+)\s*=\s*(.*)$/.exec(line)
    if (!m) continue
    let value = m[2].trim()
    if ((value.startsWith("'") && value.endsWith("'")) || (value.startsWith('"') && value.endsWith('"'))) {
      value = value.slice(1, -1)
    }
    keys[m[1]] = value
  }
  const missing = ['EBAY_APP_ID', 'EBAY_CERT_ID'].filter((n) => !keys[n])
  if (missing.length) throw new EbayError('not-configured', `${missing.join(' und ')} fehlt in ${path}`)
  return { appId: keys.EBAY_APP_ID, certId: keys.EBAY_CERT_ID }
}

/** eBay's own words from an error body, never anything we sent. */
function ebayMessage(body) {
  if (!body || typeof body !== 'object') return ''
  if (body.error_description || body.error) return [body.error, body.error_description].filter(Boolean).join(': ')
  const first = body.errors?.[0]
  if (first) return [first.errorId && `#${first.errorId}`, first.longMessage || first.message].filter(Boolean).join(' ')
  return ''
}

async function readBody(response) {
  const text = await response.text()
  try {
    return JSON.parse(text)
  } catch {
    return text.slice(0, 200)
  }
}

/** Ordnet eine Fehlantwort einem Zustand zu. */
export function classify(status, body, what) {
  const said = ebayMessage(body)
  const detail = `${what}: HTTP ${status}${said ? `, eBay: ${said}` : ''}`
  if (status === 429) return new EbayError('limit', detail, status)
  const text = JSON.stringify(body ?? '')
  if (/quota|rate limit|call limit|too many/i.test(text)) return new EbayError('limit', detail, status)
  if (status === 401 || status === 403 || (status === 400 && /invalid_client|unauthorized_client|invalid_scope/.test(text))) {
    return new EbayError('not-configured', detail, status)
  }
  return new EbayError('unreachable', detail, status)
}

export function createClient({
  keys,
  fetch = globalThis.fetch,
  authBase = 'https://api.ebay.com',
  apiBase = 'https://api.ebay.com',
  now = () => Date.now(),
  countCall = () => {},
}) {
  let token = null
  let expires = 0

  async function call(url, init, what) {
    countCall()
    let response
    try {
      response = await fetch(url, { ...init, signal: AbortSignal.timeout(30_000) })
    } catch (error) {
      throw new EbayError('unreachable', `${what}: ${error.name === 'TimeoutError' ? 'keine Antwort in 30 s' : error.message}`)
    }
    const body = await readBody(response)
    if (!response.ok) throw classify(response.status, body, what)
    if (typeof body !== 'object') throw new EbayError('unreachable', `${what}: Antwort ist kein JSON`, response.status)
    return body
  }

  async function getToken() {
    // Renewed a minute before eBay says it expires (normally after 2 hours).
    if (token && now() < expires - 60_000) return token
    const basic = Buffer.from(`${keys.appId}:${keys.certId}`).toString('base64')
    const body = await call(
      `${authBase}/identity/v1/oauth2/token`,
      {
        method: 'POST',
        headers: { authorization: `Basic ${basic}`, 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ grant_type: 'client_credentials', scope: SCOPE }).toString(),
      },
      'Token',
    )
    if (!body.access_token) throw new EbayError('unreachable', 'Token: Antwort ohne access_token')
    token = body.access_token
    expires = now() + (Number(body.expires_in) || 7200) * 1000
    return token
  }

  async function search(query) {
    const url = `${apiBase}/buy/browse/v1/item_summary/search?${searchParams(query)}`
    const headers = async () => ({
      authorization: `Bearer ${await getToken()}`,
      'x-ebay-c-marketplace-id': MARKETPLACE,
      'accept-language': 'de-DE',
      // Shipping costs are quoted for a buyer in Germany.
      'x-ebay-c-enduserctx': 'contextualLocation=country%3DDE',
    })
    try {
      return await call(url, { headers: await headers() }, 'Suche')
    } catch (error) {
      // A token revoked early: one fresh token, then give up.
      if (error.status !== 401 || !token) throw error
      token = null
      return call(url, { headers: await headers() }, 'Suche')
    }
  }

  return { search, getToken }
}

const CONDITIONS = { neu: 'NEW', gebraucht: 'USED', unbekannt: 'UNSPECIFIED' }
const FORMATS = { sofortkauf: 'FIXED_PRICE', auktion: 'AUCTION' }
const SORTS = { neueste: 'newlyListed', endet: 'endingSoonest', preis: 'price', 'preis-ab': '-price', relevanz: null }

/** Prüft die Filter, wie sie gespeichert werden, und wirft eine deutsche Meldung bei Unsinn. */
export function normalizeFilters(input) {
  const f = {}
  const num = (v, flag) => {
    if (v === undefined || v === null || v === '') return undefined
    const n = Number(String(v).replace(',', '.'))
    if (!Number.isFinite(n) || n < 0) throw new Error(`${flag} braucht einen Betrag in Euro, nicht „${v}“`)
    return n
  }
  f.preisMin = num(input.preisMin, '--preis-min')
  f.preisMax = num(input.preisMax, '--preis-max')
  if (f.preisMin !== undefined && f.preisMax !== undefined && f.preisMin > f.preisMax) {
    throw new Error('--preis-min ist größer als --preis-max')
  }
  if (input.zustand) {
    if (!CONDITIONS[input.zustand]) throw new Error(`--zustand: ${Object.keys(CONDITIONS).join(', ')}`)
    f.zustand = input.zustand
  }
  if (input.format) {
    if (!FORMATS[input.format]) throw new Error(`--format: ${Object.keys(FORMATS).join(', ')}`)
    f.format = input.format
  }
  if (input.kategorie) {
    if (!/^\d+(,\d+)*$/.test(input.kategorie)) throw new Error('--kategorie braucht eine oder mehrere eBay-Kategorie-Nummern, mit Komma getrennt')
    f.kategorie = input.kategorie
  }
  if (input.standort) {
    const s = String(input.standort).toUpperCase()
    if (s !== 'DE' && s !== 'EU') throw new Error('--standort: DE oder EU')
    f.standort = s
  }
  const sort = input.sortierung ?? 'neueste'
  if (!(sort in SORTS)) throw new Error(`--sortierung: ${Object.keys(SORTS).join(', ')}`)
  f.sortierung = sort
  for (const k of Object.keys(f)) if (f[k] === undefined) delete f[k]
  return f
}

export function searchParams({ begriff, filter = {}, limit = 50, offset = 0, kategorienZeigen = false }) {
  const parts = []
  if (filter.preisMin !== undefined || filter.preisMax !== undefined) {
    parts.push(`price:[${filter.preisMin ?? ''}..${filter.preisMax ?? ''}]`, 'priceCurrency:EUR')
  }
  if (filter.zustand) parts.push(`conditions:{${CONDITIONS[filter.zustand]}}`)
  if (filter.format) parts.push(`buyingOptions:{${FORMATS[filter.format]}}`)
  if (filter.standort === 'DE') parts.push('itemLocationCountry:DE')
  if (filter.standort === 'EU') parts.push('itemLocationRegion:EUROPEAN_UNION')

  const p = new URLSearchParams({ q: begriff })
  if (parts.length) p.set('filter', parts.join(','))
  if (filter.kategorie) p.set('category_ids', filter.kategorie)
  const sort = SORTS[filter.sortierung ?? 'neueste']
  if (sort) p.set('sort', sort)
  p.set('limit', String(Math.min(MAX_LIMIT, Math.max(1, limit))))
  p.set('offset', String(Math.min(MAX_OFFSET, Math.max(0, offset))))
  if (kategorienZeigen) p.set('fieldgroups', 'MATCHING_ITEMS,CATEGORY_REFINEMENTS')
  return p.toString()
}

const money = (m) => {
  if (!m || m.value === undefined) return null
  const n = Number(m.value)
  const text = Number.isFinite(n) ? n.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : m.value
  return m.currency === 'EUR' || !m.currency ? `${text} €` : `${text} ${m.currency}`
}

/** Ein Angebot aus der Antwort, auf das reduziert, was gemeldet wird. */
export function offer(item) {
  const auction = item.buyingOptions?.includes('AUCTION') ?? false
  const ship = item.shippingOptions?.[0]
  let versand = null
  if (ship?.shippingCost) versand = Number(ship.shippingCost.value) === 0 ? 'kostenlos' : money(ship.shippingCost)
  else if (ship?.shippingCostType === 'CALCULATED') versand = 'wird berechnet'
  const loc = item.itemLocation ?? {}
  const seller = item.seller
  return {
    id: item.itemId,
    titel: String(item.title ?? item.itemId).replace(/\s+/g, ' ').trim(),
    link: item.itemWebUrl ?? item.itemAffiliateWebUrl ?? null,
    preis: money(auction && item.currentBidPrice ? item.currentBidPrice : item.price),
    auktion: auction,
    sofortkauf: item.buyingOptions?.includes('FIXED_PRICE') ?? false,
    gebote: auction ? (item.bidCount ?? 0) : null,
    versand,
    ort: [loc.postalCode, loc.city, loc.country].filter(Boolean).join(' ') || null,
    verkaeufer: seller?.username ?? null,
    bewertung:
      seller && (seller.feedbackPercentage || seller.feedbackScore !== undefined)
        ? [seller.feedbackPercentage && `${String(seller.feedbackPercentage).replace('.', ',')} % positiv`, seller.feedbackScore !== undefined && `${seller.feedbackScore} Bewertungen`]
            .filter(Boolean)
            .join(', ')
        : null,
    ende: item.itemEndDate ?? null,
    eingestellt: item.itemCreationDate ?? null,
    zustand: item.condition ?? null,
    foto: item.image?.imageUrl ?? item.thumbnailImages?.[0]?.imageUrl ?? null,
  }
}

const berlin = new Intl.DateTimeFormat('de-DE', {
  timeZone: 'Europe/Berlin',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
})
export const formatDate = (iso) => `${berlin.format(new Date(iso))} Uhr`

const mdText = (s) => s.replace(/([\[\]])/g, '\\$1')

/** Eine Markdown-Zeile (mit Unterzeile) für ein Angebot. */
export function offerMarkdown(o) {
  const title = o.link ? `[${mdText(o.titel)}](${o.link})` : mdText(o.titel)
  const facts = []
  if (o.preis) facts.push(o.auktion ? `${o.preis} (Auktion, ${o.gebote} Gebot${o.gebote === 1 ? '' : 'e'})` : `${o.preis}${o.sofortkauf ? ' Sofort-Kaufen' : ''}`)
  facts.push(`Versand: ${o.versand ?? 'unbekannt'}`)
  if (o.ort) facts.push(`Ort: ${o.ort}`)
  if (o.verkaeufer) facts.push(`Verkäufer: ${o.verkaeufer}${o.bewertung ? ` (${o.bewertung})` : ''}`)
  if (o.auktion && o.ende) facts.push(`**endet ${formatDate(o.ende)}**`)
  if (o.zustand) facts.push(o.zustand)
  const lines = [`- ${title}`, `  ${facts.join(' · ')}`]
  if (o.foto) lines.push(`  Foto: ${o.foto}`)
  return lines.join('\n')
}
