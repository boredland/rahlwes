/**
 * Collects Ausschreibungen — funding calls, stipends, prizes, residencies and
 * paid commissions — into the local file of the `ausschreibungen` skill
 * (`--datei`, default ~/.orca/bots/rahlbot/ausschreibungen/cfps.json). Run it
 * through `ausschreibungen.mjs sammeln`, which also reports what is new.
 *
 * Until 2026-12-19 a GitHub Action ran this nightly, committed src/data/cfps.json
 * and mailed a digest; the list is now kept on the bot's machine only.
 *
 * Deliberately NOT calls for papers or abstracts. Those ask for an unpaid
 * submission to somebody else's proceedings; she is a practitioner looking for
 * work and funding, so `IS_PAPER_CALL` filters that whole class out. That is
 * also why the arthist reader took the STIP (stipend/fellowship) stream rather
 * than the far larger CFP one.
 */
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { extractCallFromPdf } from './cfp-extract.mjs'

const fileFlag = process.argv.indexOf('--datei')
const OUT =
  fileFlag !== -1 ? process.argv[fileFlag + 1] : join(homedir(), '.orca/bots/rahlbot/ausschreibungen/cfps.json')

/** Identifies us honestly and points at a page explaining the traffic. */
const USER_AGENT = 'rahlwes-cfp-scraper/1.0 (+https://next.rahlwes.eu/)'

const REQUEST_TIMEOUT = 30_000

/**
 * arthist.net asks for `Crawl-delay: 10` and H-Net for 5. Reading an abstract
 * costs one request per call, so the highest of the two is honoured throughout
 * rather than tracked per host: this runs nightly and has all the time it needs.
 */
const CRAWL_DELAY = 10_000

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * What counts as an opportunity worth surfacing: something to be commissioned,
 * funded or engaged for. Ausschreibungen, Stipendien, Preise, Residenzen and
 * paid commissions.
 */
const CFP_PATTERN =
  /\b(ausschreibung|ausgeschrieben|bewerbungsfrist|bewerbungsschluss|einsendeschluss|einreichfrist|wettbewerb|stipendi\w*|fellowships?|residen[zc]\w*|residency|residencies|förderprogramm\w*|förderung\w*|preis\b|grants?|awards?|prizes?|projektaufruf|interessenbekundung|call for (proposals|projects|participation|expressions?|tenders?)|open call|auftrag|werkvertrag|werkauftrag|honorarvertrag|honorarverträge|honorar)\b/i

/**
 * Academic paper solicitations. She is a practitioner, not a conference author:
 * a call for papers asks for an unpaid submission to somebody else's
 * proceedings, which is not work.
 *
 * Checked before anything else, and independently of `CFP_PATTERN` — a call for
 * papers that also mentions a Preis or a Frist must still drop out.
 */
const IS_PAPER_CALL =
  /\b(cfp|cfa|call for (papers?|abstracts?|contributions?|submissions?|chapters?|articles?|panels?|sessions?)|papers? are invited|abstracts? are invited|beiträge werden erbeten|call for book reviews)\b/i

/**
 * Her subjects: history and the study of objects and sources, and the
 * curatorial/museum practice built on them.
 *
 * Vocabulary taken from her own project and journal pages, in both languages,
 * because the sources publish in German and English interchangeably.
 */
const TOPIC_PATTERN = new RegExp(
  [
    'kurat|curat|museum|museal|museen|ausstellung|exhibition|exhibit',
    'sammlung|collection|objekt|object|artefakt|artifact|exponat|schausammlung',
    'galerie|gallery|denkmal|heritage|kulturerbe|kulturgut|monument',
    'kunstgeschichte|art history|kunsthistor|visual culture|bildwissenschaft|material culture',
    'geschichte|history|historisch|historical|zeitgeschichte|erinnerungsort|erinnerungskultur|gedenkstaette|gedenkort|gedenkstätte',
    'quellen|archiv|archive|provenien|provenance|nachlass',
    'nationalsozial|holocaust|shoah|jüdisc|jewish|zwangsarbeit|verfolgung',
    'kulturvermittlung|public history|museumspädagog',
    // Art and its scholarship, which is where the curatorial calls sit even when
    // they never say "museum": journals and conferences of art theory.
    'kunst|\\bart\\b|\\barts\\b|kunstwissenschaft|art theory|kunsttheorie|fine art|bildende kunst',
    'visual art|performing art|contemporary art|art criticism|kunstkritik',
    // Scholarly framing: a call addressed to researchers is hers even when the
    // subject noun never appears.
    'forschung|forschen|research|scholarl|wissenschaftlich|humanities|geisteswissenschaft',
    // The cultural sector itself — funding, policy and institutional practice —
    // which is where the Kulturmanagement calls live.
    'kultur|cultural|kulturbetrieb|kulturpolitik|kulturfinanzierung|kultureinrichtung',
    // Gedenkstätten and remembrance culture — her strongest field, and one whose
    // calls rarely use the word "Museum" at all.
    'gedenkstätte|gedenkstaette|gedenkort|erinnerungsort|erinnerungskultur|memorial',
    'ns-unrecht|ns-geschichte|ns-zeit|zeitzeug|überlebende|remembrance|commemorat',
    'antisemitismus|antisemitism|antiziganismus|widerstand|deportation|lager\\b',
  ].join('|'),
  'i',
)

/**
 * Fields whose presence means the call belongs to someone else, however often it
 * says "history" in passing. Architectural history and urban studies cite the
 * word constantly; clinical education and public health are simply another
 * discipline. Checked only against a declared subject taxonomy, never free prose.
 */
const OFF_TOPIC_FIELDS =
  /health|medicine|clinical|nursing|social work|psychology|disability studies|teaching and learning|urban design|planning|architectur|engineering|economics|law\b|policy/i

const IS_FREELANCE =
  /\b(freie mitarbeit|freiberuflich|freelance|honorarbasis|honorarvertrag|honorarverträge|honorar|werkvertrag|auftrag|remote|homeoffice|home[- ]office|ortsunhängig|projektbasis)\b/i

const IS_STIPEND =
  /\b(stipendi(?:um|en|at)|residenz-?stipendi|stipends?|fellowships?|scholarships?|atelierstipendi)\b/i

const IS_RETROSPECTIVE =
  /\b(gewinner|preisträger|preistraeger|ausgezeichnet|verliehen|wurde vergeben|winners?\b|awarded|has been awarded|rückblick|nachbericht|bilanz|explored|reflected on|reflections|their experiences?|selection for|selected (?:artists|fellows|projects))\b/i

const IS_ROUNDUP =
  /\b(newsletter|round-?up|rückblick|monatsüberblick|im blick|überblick|in eigener sache)\b/i

const IS_WISS_MITARB = /\b(wiss\.\s*mitarb|projektmitarb|wissenschaftliche\s+mitarbeit)\b/i

const IS_PRIZE = /\b(prize|preis\b|award|auszeichnung)\b/i

const IS_ENTGELTGRUPPE = /\bentgeltgruppe\b/i

// H-Soz-Kult encodes the record type in the slug: only "job-" is a commission.
// "event-" and "fdkn-" are conference announcements, "z6ann-" journal issues and
// "fdl-" forum threads — all of which read like calls but cannot be worked.
const HSOZKULT_NON_JOB = /hsozkult\.de\/job\/id\/(?!job-)/i

const IS_ENTRY_LEVEL =
  /(tourguide|besucherführer|museumsführer|besucherbegleitung|führungen|fuehrungen|gruppenführung|stadtführung|kartenverkauf|einlasskasse|werkstudent|hilfskraft|hilfsarbeiter|aushilfe)/i

const IS_JOB_AD =
  /\b(stelle|stellenangebot|stellenausschreibung|vollzeit|teilzeit|\(w\/m\/d\)|\(m\/w\/d\)|m\/w\/d|w\/m\/d|vacancy|job vacancy|wir suchen|bewerbungsfrist für die stelle|praktik|praktikant|aushilfe|trainee)\b/i

/**
 * H-Net tags every announcement with a curated "Subject Fields" list. That
 * taxonomy is a far better signal than the prose around it, so when it is
 * present the decision rests on it alone.
 */
function subjectFields(text) {
  // H-Net entries follow one of two formats for the taxonomy line:
  //   "Subject Fields: Architecture, Teaching and Learning, ..."
  //   "Subject Fields Architecture and Architectural History, ..."
  // Both must match. The colon is optional; the fields always start after "Fields"
  // with a space or colon + space.
  const match = text.match(
    /Subject Fields?\s*:?\s+([\s\S]{5,300}?)(?:\s+(?:Session Call|STRAND CALL|Call for|Contact|Date|Announcement)|\s*$)/i,
  )
  return match?.[1]?.trim() ?? ''
}

/**
 * Titles alone are too thin: "Dispozitiv Journal" and "Eje 4: Maintain, Continue
 * and Repair" name no subject at all, so the abstract has to carry the decision.
 */
function isRelevant(title, abstract = '') {
  const fields = subjectFields(abstract)

  if (fields) {
    // A declared taxonomy is authoritative: an off-topic field disqualifies the
    // call even when the abstract elsewhere mentions history or collections.
    if (OFF_TOPIC_FIELDS.test(fields)) return false
    return TOPIC_PATTERN.test(fields) || TOPIC_PATTERN.test(title)
  }

  return TOPIC_PATTERN.test(`${title} ${abstract}`)
}

/**
 * Cookies per host, kept for the run. H-Net answers its first request with a 302 to the
 * same URL and a cookie, and fetch follows redirects without cookies, so it looped until
 * "fetch failed" (found 2026-12-19). Redirects are therefore followed here, by hand, and
 * with a pause when they set a cookie.
 */
const cookieJar = new Map()

async function fetchText(url, { accept = 'application/xml, text/xml, text/html' } = {}) {
  let current = url
  let response
  for (let hop = 0; ; hop++) {
    const host = new URL(current).host
    const cookies = cookieJar.get(host)
    response = await fetch(current, {
      headers: {
        'user-agent': USER_AGENT,
        accept,
        ...(cookies?.size ? { cookie: [...cookies].map(([k, v]) => `${k}=${v}`).join('; ') } : {}),
      },
      redirect: 'manual',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT),
    })
    const setCookies = response.headers.getSetCookie?.() ?? []
    for (const header of setCookies) {
      const [pair] = header.split(';')
      const at = pair.indexOf('=')
      if (at < 1) continue
      if (!cookieJar.has(host)) cookieJar.set(host, new Map())
      cookieJar.get(host).set(pair.slice(0, at).trim(), pair.slice(at + 1).trim())
    }
    const location = response.headers.get('location')
    if (response.status < 300 || response.status >= 400 || !location) break
    if (hop === 5) throw new Error(`too many redirects (${current})`)
    await response.body?.cancel()
    // Following H-Net's cookie redirect at once is answered 429; after its crawl-delay of
    // 5 s it is answered 200 (tried 2026-12-19).
    if (setCookies.length) await sleep(6_000)
    current = new URL(location, current).href
  }
  if (!response.ok) throw new Error(`HTTP ${response.status}${current === url ? "" : ` (${current})`}`)

  // Kulturmanagement serves windows-1252 and says so in the XML declaration only;
  // decoding as UTF-8 turns every umlaut into a replacement character.
  const buffer = Buffer.from(await response.arrayBuffer())
  const declared = buffer.subarray(0, 200).toString('latin1').match(/encoding="([^"]+)"/i)?.[1]
  const charset = declared ?? response.headers.get('content-type')?.match(/charset=([^;]+)/i)?.[1]
  const encoding = /1252|latin1|iso-8859-1/i.test(charset ?? '') ? 'latin1' : 'utf8'
  return buffer.toString(encoding)
}

function decodeEntities(value) {
  return value
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCharCode(parseInt(code, 16)))
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    // German sources spell umlauts as named entities; without these the digest
    // shows "F&ouml;rderstipendien" verbatim.
    .replace(/&([aouAOU])uml;/g, (_, v) => ({ a: 'ä', o: 'ö', u: 'ü', A: 'Ä', O: 'Ö', U: 'Ü' })[v])
    .replace(/&szlig;/g, 'ß')
    .replace(/&([eaiou])acute;/gi, (_, v) => ({ e: 'é', a: 'á', i: 'í', o: 'ó', u: 'ú' })[v.toLowerCase()])
    .replace(/&(ndash|mdash);/g, '–')
    .replace(/&(lsquo|rsquo);/g, "'")
    .replace(/&(ldquo|rdquo);/g, '"')
    .replace(/&copy;/g, '©')
    .replace(/&(bull|middot);/g, '·')
    .replace(/&hellip;/g, '…')
    .replace(/&amp;/g, '&')
}

/** CDATA is unwrapped before tags are stripped: `<![CDATA[…]]>` itself matches the tag pattern. */
function stripTags(value) {
  const unwrapped = value.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  return decodeEntities(unwrapped.replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * A teaser for the digest: the opening of the call with the title removed, since
 * the digest already shows it directly above.
 */
function summarise(abstract, title) {
  // "Vorlesen lassen" is Köln's read-aloud button, not part of the call.
  const cleaned = abstract.replace(/\bVorlesen lassen\b/g, '').replace(/\s+/g, ' ').trim()
  // The headline can lead the body more than once — Köln renders it as both a
  // breadcrumb and a heading — so strip it repeatedly rather than once.
  let withoutTitle = cleaned
  if (title) {
    const lead = title.slice(0, 18).toLowerCase()
    for (let i = 0; i < 3; i++) {
      const trimmedStart = withoutTitle.replace(/^[\s:–—-]+/, '')
      if (!trimmedStart.toLowerCase().startsWith(lead)) break
      withoutTitle = trimmedStart.slice(title.length)
    }
  }
  const trimmed = withoutTitle.replace(/^[\s:–—-]+/, '').trim()

  // Cut on a sentence boundary so the teaser does not end mid-word.
  const clipped = trimmed.slice(0, 400)
  const lastStop = clipped.lastIndexOf('. ')
  return lastStop > 150 ? clipped.slice(0, lastStop + 1) : clipped
}

/**
 * Pulls the abstract off an announcement page.
 *
 * Both arthist.net and H-Net render the call as plain prose with no consistent
 * content wrapper, so the page is flattened and the boilerplate navigation
 * trimmed off the front rather than selected by container.
 */
async function fetchAbstract(url, marker) {
  const html = await fetchText(url)
  const text = stripTags(
    html.replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<style[\s\S]*?<\/style>/gi, ''),
  )

  // Skip the masthead: the call itself starts at the second mention of its title.
  const start = marker ? text.indexOf(marker, 200) : -1
  const body = start === -1 ? text : text.slice(start)

  return {
    abstract: body.slice(0, 1200),
    // German announcement pages state the submission deadline in words; it is
    // more useful in the digest than the date we happened to harvest on.
    deadline:
      body.match(/(?:Eingabeschluss|Einsendeschluss|Bewerbungsschluss|Deadline)\s*:?\s*([0-9]{1,2}\.[0-9]{1,2}\.[0-9]{4})/i)?.[1] ?? '',
  }
}

function tag(block, name) {
  const match = block.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`, 'i'))
  return match ? stripTags(match[1]) : ''
}

function toIsoDate(value) {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '' : date.toISOString().slice(0, 10)
}

const MONTHS_DE = [
  'januar', 'februar', 'märz', 'april', 'mai', 'juni',
  'juli', 'august', 'september', 'oktober', 'november', 'dezember',
]

/** "31. August 2026" and "31.08.2026" both become "31.08.2026". */
function normaliseGermanDate(value) {
  const named = value.match(/^(\d{1,2})\.\s*([A-Za-zäöüÄÖÜ]+)\s*(\d{4})$/)
  if (named) {
    const month = MONTHS_DE.indexOf(named[2].toLowerCase()) + 1
    if (!month) return ''
    return `${named[1].padStart(2, '0')}.${String(month).padStart(2, '0')}.${named[3]}`
  }

  const numeric = value.match(/^(\d{1,2})\.\s*(\d{1,2})\.\s*(\d{4})$/)
  if (!numeric) return ''
  return `${numeric[1].padStart(2, '0')}.${numeric[2].padStart(2, '0')}.${numeric[3]}`
}

/** A URL identifies a call across runs; the hash keeps it short and filename-safe. */
function idFor(url) {
  let hash = 0
  for (let i = 0; i < url.length; i++) hash = (Math.imul(31, hash) + url.charCodeAt(i)) | 0
  return (hash >>> 0).toString(36)
}

/**
 * How many entries the current source offered before any filter. A source whose markup
 * changed parses to nothing and would otherwise read as "nothing relevant today".
 */
let readCount = 0
function gelesen(list) {
  readCount += list.length
  return list
}

/** Splits an RSS/Atom document into items without a DOM. */
function items(xml, element) {
  return xml.match(new RegExp(`<${element}[\\s>][\\s\\S]*?</${element}>`, 'gi')) ?? []
}

/**
 * Fetches each call's abstract and keeps only those in Ann-Kathrin's fields.
 *
 * One extra request per candidate, spaced out: arthist.net asks for a 10s
 * crawl-delay and H-Net for 5s, and this is a nightly job with no deadline, so
 * it waits rather than hurrying. Candidates are already few — a dozen or so per
 * run — because the CFP filter runs first.
 */
async function withAbstracts(calls) {
  const kept = []

  for (const call of calls) {
    try {
      await sleep(CRAWL_DELAY)
      const { abstract, deadline } = await fetchAbstract(call.url, call.title.slice(0, 30))
      if (IS_PAPER_CALL.test(`${call.title} ${abstract}`)) continue
      if (IS_STIPEND.test(call.title)) continue
      if (!isRelevant(call.title, abstract)) continue

      kept.push({
        ...call,
        description: summarise(abstract, call.title),
        deadline,
      })
    } catch (error) {
      // A detail page that will not load should not silently drop a call that
      // the title already shows to be relevant.
      console.error(`    detail failed for ${call.url}: ${error.message}`)
      if (!IS_STIPEND.test(call.title) && isRelevant(call.title)) kept.push(call)
    }
  }

  return kept
}

/**
 * Reads a plain RSS or Atom feed whose items already carry a usable teaser.
 *
 * Sources handled here publish calls alongside ordinary news, so both the title
 * and the teaser are searched, and no detail page is fetched: the teaser is
 * enough to judge relevance and one request per source keeps us light.
 */
function feedScraper(url) {
  return async () => {
    const xml = await fetchText(url)

    return gelesen(items(xml, 'item').concat(items(xml, 'entry')))
      .map((item) => ({
        title: tag(item, 'title'),
        url: tag(item, 'link') || item.match(/<link[^>]*href="([^"]+)"/i)?.[1] || '',
        date: toIsoDate(tag(item, 'pubDate') || tag(item, 'published') || tag(item, 'updated')),
        description: tag(item, 'description').slice(0, 400),
      }))
      .map((item) => ({
        ...item,
        // Job and call teasers print the closing date inline, as a label ("Bewerbungsfrist:
        // 15.12.2026") or in a sentence ("können sich … bis zum 15. Dezember 2026 bewerben").
        deadline: normaliseGermanDate(
          (
            item.description.match(
              /(?:Bewerbungsende|Bewerbungsschluss|Bewerbungsfrist|Einsendeschluss|Frist)\s*:?\s*(\d{1,2}\.\s*(?:\d{1,2}\.|[A-Za-zäöü]+)\s*\d{4})/i,
            ) ??
            item.description.match(
              /(?:bewerben|bewerbung|einreichen|einreichung|anmelden|anmeldung|einsendung)\w*[^.]{0,60}?\bbis\s+(?:zum\s+)?(\d{1,2}\.\s*(?:\d{1,2}\.|[A-Za-zäöü]+)\s*\d{4})/i,
            ) ??
            item.description.match(
              /\bbis\s+(?:zum\s+)?(\d{1,2}\.\s*(?:\d{1,2}\.|[A-Za-zäöü]+)\s*\d{4})[^.]{0,60}?(?:bewerben|einreichen|anmelden|einsenden)/i,
            )
          )?.[1] ?? '',
        ),
      }))
      .filter((item) => item.url && CFP_PATTERN.test(`${item.title} ${item.description}`))
      // A newsletter mentions "Förderprogramme" without being one.
      .filter((item) => !IS_ROUNDUP.test(item.title))
      .filter((item) => !IS_PAPER_CALL.test(`${item.title} ${item.description}`))
      .filter((item) => !IS_JOB_AD.test(`${item.title} ${item.description}`))
      .filter((item) => !IS_ENTRY_LEVEL.test(`${item.title} ${item.description}`))
      .filter((item) => !IS_ENTGELTGRUPPE.test(`${item.title} ${item.description}`))
      .filter((item) => !IS_PRIZE.test(item.title))
      .filter((item) => !IS_RETROSPECTIVE.test(`${item.title} ${item.description}`))
      .filter((item) => isRelevant(item.title, item.description))
  }
}

/**
 * H-Soz-Kult: rolling feed of academic job postings. The /searching/rss
 * endpoint ignores query parameters, so we read every Job entry and check
 * the employer and description against Ann-Kathrin's fields.
 *
 * Summary format: "Ort, Zeitraum, Arbeitgeber, Bewerbungsschluss: DD.MM.JJJJ"
 * — the Bewerbungsschluss is the deadline, the employer is the institution.
 */
async function scrapeHSozKult() {
  const xml = await fetchText('https://www.hsozkult.de/searching/rss')

  return gelesen(items(xml, 'entry'))
    .filter((item) => /^Job:/i.test(tag(item, 'title')))
    .map((item) => {
      const title = tag(item, 'title').replace(/^Job:\s*/i, '')
      const summary = tag(item, 'summary')
      const url = tag(item, 'link') || item.match(/<link[^>]*href="([^"]+)"/i)?.[1] || ''
      const deadlineMatch = summary.match(
        /Bewerbungsschluss:\s*(\d{1,2}\.\d{1,2}\.\d{4})/,
      )
      return {
        title,
        url,
        date: toIsoDate(tag(item, 'updated')),
        deadline: deadlineMatch ? normaliseGermanDate(deadlineMatch[1]) : '',
        description: summary.slice(0, 400),
      }
    })
    .filter((item) => !/praktik|aushilfe|trainee/i.test(item.title))
    .filter((item) => !IS_PRIZE.test(item.title))
    .filter((item) => !IS_WISS_MITARB.test(item.title))
    .filter((item) => !IS_JOB_AD.test(`${item.title} ${item.description}`))
    .filter((item) => !IS_ENTRY_LEVEL.test(item.title))
    .filter((item) => !IS_ENTGELTGRUPPE.test(`${item.title} ${item.description}`))
    .filter((item) => isRelevant(item.title, item.description))
}

/**
 * Kultur Management Network publishes calls for its magazine in the same feed as
 * its articles, so the title has to carry the filter.
 */

/**
 * H-Soz-Kult HTML search — the RSS feed is a rolling window that misses older
 * Werkverträge. This parser reads the search results page directly, which
 * exposes the full archive with titles, institutions, and descriptions.
 *
 * Searches for Auftrag, Werkvertrag, freiberuflich, Honorar — the terms that
 * indicate she could actually take the commission.
 *
 * The results page is accessible to our scraper UA (Anubis allows it), unlike
 * the detail pages. Each result is in an .hfn-list-itemtitle div with an
 * anchor tag containing the slug and title.
 */
async function scrapeHSozKultHtml() {
  const queries = ['Werkvertrag', 'Honorarvertrag', 'Honorar freiberuflich', 'Auftrag Honorar', 'freiberuflich Museum']
  const seen = new Set()
  const results = []

  for (const q of queries) {
    await sleep(CRAWL_DELAY)

    const url = `https://www.hsozkult.de/searching/page?q=${encodeURIComponent(q)}&sort=newestPublished`
    const html = await fetchText(url)

    // Each result is wrapped in an <a> tag inside .hfn-list-itemtitle
    const re = /<a href="\/searching\/id\/([^"]+)"[^>]*>\s*([\s\S]*?)\s*<\/a>/g
    let m
    while ((m = re.exec(html)) !== null) {
      const slug = m[1]
      const title = stripTags(m[2])
      if (!title || title.length < 8 || seen.has(slug)) continue
      seen.add(slug)

      const itemUrl = `https://www.hsozkult.de/job/id/${slug.split('?')[0]}`

      const nextItem = html.indexOf('/searching/id/', m.index + m[0].length)
      const afterTitle = html.slice(m.index, nextItem === -1 ? m.index + 4000 : nextItem)

      // Description from hfn-list-reviewed div
      const descMatch = afterTitle.match(/<div class="hfn-list-reviewed">\s*([\s\S]*?)<\/div>/i)
      const description = descMatch ? stripTags(descMatch[1]).slice(0, 400) : ''

      // Deadline from hfn-list-itemrel div
      const relMatch = afterTitle.match(/<div class="hfn-list-itemrel">\s*([\s\S]*?)<\/div>/i)
      const relText = relMatch ? stripTags(relMatch[1]) : ''
      const deadlineMatch = relText.match(/(?:Bewerbungsfrist|Bewerbungsschluss|Einsendeschluss|Frist)\s*:?\s*(\d{1,2}\.\s*(?:\d{1,2}\.|[A-Za-zäöü]+)\s*\d{4})/i)
      const deadline = deadlineMatch ? normaliseGermanDate(deadlineMatch[1]) : ''

      results.push({
        title: title.replace(/\s*\(\d+\s*\)\s*$/, '').trim(),
        url: itemUrl,
        date: '',
        description,
        deadline,
        slug: slug.split('?')[0],
      })
    }
  }

  // Filter for entries in her fields. The slug prefix is the only reliable type
  // signal the search page carries: "job-" is a commission, while "event-",
  // "fdkn-", "z6ann-" and "fdl-" are conference announcements, journal issues and
  // forum threads that read like calls but cannot be worked.
  const candidates = gelesen(results)
    .filter((item) => item.slug.startsWith('job-'))
    .filter((item) => !IS_PAPER_CALL.test(`${item.title} ${item.description}`))
    .filter((item) => !IS_STIPEND.test(item.title))
    .filter((item) => !IS_RETROSPECTIVE.test(`${item.title} ${item.description}`))
    .filter((item) => !IS_WISS_MITARB.test(item.title))
    .filter((item) => !IS_ENTGELTGRUPPE.test(`${item.title} ${item.description}`))
    .filter((item) => !IS_JOB_AD.test(`${item.title} ${item.description}`))
    .filter((item) => !IS_ENTRY_LEVEL.test(item.title))

  // The teaser only exists on the detail page, and isRelevant needs it: with an empty
  // description every entry is judged on its title alone.
  const enriched = await enrichFromDetail(candidates)

  return enriched
    .filter((item) => !IS_PAPER_CALL.test(`${item.title} ${item.description}`))
    .filter((item) => !IS_RETROSPECTIVE.test(`${item.title} ${item.description}`))
    .filter((item) => !IS_ENTGELTGRUPPE.test(`${item.title} ${item.description}`))
    .filter((item) => !IS_JOB_AD.test(`${item.title} ${item.description}`))
    .filter((item) => isRelevant(item.title, item.description))
}

async function scrapeKulturmanagement() {
  const xml = await fetchText('https://www.kulturmanagement.net/Themen/rss')

  return gelesen(items(xml, 'item'))
    .map((item) => ({
      title: tag(item, 'title'),
      url: tag(item, 'link'),
      date: toIsoDate(tag(item, 'pubDate')),
      description: tag(item, 'description').slice(0, 400),
    }))
    .filter((item) => item.url && CFP_PATTERN.test(item.title))
    .filter((item) => !IS_PAPER_CALL.test(`${item.title} ${item.description}`))
    .filter((item) => !IS_RETROSPECTIVE.test(`${item.title} ${item.description}`))
    .filter((item) => isRelevant(item.title, item.description))
}

/**
 * Stadt Köln's official press feed. Cultural funding rounds are announced here
 * alongside everything else the city publishes, so both title and teaser are
 * searched — the deadline often sits only in the teaser.
 */
async function scrapeStadtKoeln() {
  const xml = await fetchText('https://www.stadt-koeln.de/externe-dienste/rss/pressemeldungen.xml')

  return gelesen(items(xml, 'item'))
    .map((item) => ({
      title: tag(item, 'title'),
      url: tag(item, 'link'),
      date: toIsoDate(tag(item, 'pubDate')),
      description: tag(item, 'description').slice(0, 400),
    }))
    .filter((item) => item.url && CFP_PATTERN.test(`${item.title} ${item.description}`))
    .filter((item) => !IS_PAPER_CALL.test(`${item.title} ${item.description}`))
    .filter((item) => !IS_RETROSPECTIVE.test(`${item.title} ${item.description}`))
    .filter((item) => isRelevant(item.title, item.description))
}

/**
 * H-Net's announcement channel, which carries the calls its lists circulate —
 * H-Soz-Kult among them. Read here rather than from hsozkult.de because this
 * host permits automated access and that one refuses it.
 *
 * No feed is offered, so the listing markup is parsed. Each teaser already carries the
 * announcement's kind ("Call for Papers", "Seminar"), its subject fields and the opening
 * of its text, so only the few that pass are opened. Two pages of ten, ten seconds apart;
 * the second is often refused with 429 and then left out.
 *
 * The first request is answered with a cookie and a redirect to itself; see `fetchText`.
 */
async function scrapeHNet() {
  const seen = new Set()
  const results = []

  for (const page of [0, 1]) {
    if (page) await sleep(CRAWL_DELAY)
    let html
    try {
      html = await fetchText(`https://networks.h-net.org/h-announce${page ? `?page=${page}` : ''}`)
    } catch (error) {
      // The second page was answered 429 even ten seconds after the first (2026-12-19);
      // the first page alone is still an answer.
      if (!page) throw error
      console.error(`    h-net page ${page + 1}: ${error.message}, first page only`)
      break
    }
    for (const article of html.match(/<article class="node node--type-announcement[\s\S]*?<\/article>/g) ?? []) {
      const heading = article.match(/content-item__header-title">([\s\S]*?)<\/h3>/)?.[1] ?? ''
      const url = heading.match(/href="([^"]+)"/)?.[1] ?? ''
      if (!url || seen.has(url)) continue
      seen.add(url)
      const kind = stripTags(article.match(/class="date-title">([\s\S]*?)<\/div>/)?.[1] ?? '')
      const fields = [...(article.match(/field--name-field-subject-fields[\s\S]*?<\/div>\s*<\/div>/)?.[0] ?? '').matchAll(/class="field__item">([\s\S]*?)<\/span>/g)]
        .map((m) => stripTags(m[1]))
        .join(', ')
      const body = stripTags(article.match(/field--name-body[^>]*>([\s\S]*?)<\/div>/)?.[1] ?? '')
      results.push({ title: stripTags(heading), url, kind, fields, body, date: toIsoDate(article.match(/datetime="([^"]+)"/)?.[1] ?? '') })
    }
  }

  return withAbstracts(
    gelesen(results)
      .filter((item) => !/call for (papers|volunteers|participants)|conference|seminar|workshop|lecture/i.test(item.kind))
      .filter((item) => CFP_PATTERN.test(`${item.title} ${item.body}`) && !IS_PAPER_CALL.test(`${item.title} ${item.body}`))
      .filter((item) => isRelevant(item.title, item.fields ? `Subject Fields: ${item.fields}` : item.body))
      .map(({ title, url }) => ({ title, url, date: '', description: '' })),
  )
}

/**
 * Stadt Köln's Kulturförderung index, which lists the city's open calls as
 * ordinary pages — no feed, and the press feed carries them only occasionally.
 *
 * Each linked page is read for its deadline and teaser; where the conditions
 * hang off an attached PDF, the URL is recorded so `enrichFromPdfs` can read it.
 */
async function scrapeKoelnFoerderung() {
  const index = 'https://www.stadt-koeln.de/leben-in-koeln/kultur/kulturfoerderung'
  const html = await fetchText(index)

  const slugs = [
    ...new Set(
      [...html.matchAll(/href="(\/leben-in-koeln\/kultur\/kulturfoerderung\/[^"#?]+)"/g)].map((m) => m[1]),
    ),
  ].filter((p) => /ausschreib|stipendi|preis|residen|wettbewerb|foerderstipendien/i.test(p))

  const calls = []

  for (const slug of slugs.slice(0, 12)) {
    try {
      await sleep(CRAWL_DELAY)
      const url = `https://www.stadt-koeln.de${slug}`
      const page = await fetchText(url)
      const text = stripTags(
        page.replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<style[\s\S]*?<\/style>/gi, ''),
      )

      const title = stripTags(page.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)?.[1] ?? '')
      if (!title) continue

      // The body repeats the masthead; start at the headline's second mention.
      const at = text.indexOf(title, 200)
      const body = (at === -1 ? text : text.slice(at)).slice(0, 1500)

      const deadline = body.match(
        /(?:Bewerbungsfrist|Bewerbungsschluss|Einsendeschluss|Frist)[^.]{0,40}?(\d{1,2}\.\s*(?:\d{1,2}\.|[A-Za-zäöü]+)\s*\d{4})/i,
      )?.[1]

      const pdf = page.match(/href="([^"]+\.pdf[^"]*)"/i)?.[1]

      calls.push({
        title,
        url,
        date: '',
        description: summarise(body, title),
        deadline: deadline ? normaliseGermanDate(deadline) : '',
        pdfUrl: pdf ? new URL(pdf, url).href : '',
      })
    } catch (error) {
      console.error(`    koeln page failed ${slug}: ${error.message}`)
    }
  }

  return gelesen(calls)
    .filter((c) => !IS_PAPER_CALL.test(`${c.title} ${c.description}`))
    .filter((c) => !IS_STIPEND.test(c.title))
    .filter((c) => !IS_PRIZE.test(c.title))
    .filter((c) => !IS_WISS_MITARB.test(c.title))
    .filter((c) => !IS_ENTGELTGRUPPE.test(`${c.title} ${c.description}`))
    .filter((c) => !IS_RETROSPECTIVE.test(`${c.title} ${c.description}`))
    .filter((c) => isRelevant(c.title, c.description))
}

/**
 * Kultur Management Network's job board, filtered to work she could actually
 * take on: the feed states the engagement type in the title, so "freie
 * Mitarbeit" and "Honorar" are a structural signal rather than a keyword guess.
 * Permanent `Anstellung` posts are somebody else's job.
 */
async function scrapeRemoteWork() {
  const xml = await fetchText('https://www.kulturmanagement.net/Stellenmarkt/rss')

  return gelesen(items(xml, 'item'))
    .map((item) => {
      const raw = tag(item, 'title')
      return {
        // Titles read "Top - freie Mitarbeit - Ensemblemanager*in"; the leading
        // ranking and engagement labels are noise once they have been read.
        title: raw.replace(/^(Top\s*-\s*)?[^-]*-\s*/, '').trim() || raw,
        engagement: raw,
        url: tag(item, 'link'),
        date: toIsoDate(tag(item, 'pubDate')),
        description: tag(item, 'description').slice(0, 400),
      }
    })
    .filter((item) => item.url && IS_FREELANCE.test(item.engagement))
    .filter((item) => !/ensemble|orchester|chor|musik|ballett|tanz|concert|opern/i.test(item.title))
    .filter((item) => isRelevant(item.title, item.description))
    .map(({ engagement, ...item }) => ({ ...item, remote: true }))
}

/**
 * Stiftung EVZ — Erinnerung, Verantwortung und Zukunft. The major funder for
 * NS-remembrance work, and the closest thing to a client pool for Gedenkstätten
 * projects: its calls fund exactly the research-and-mediation work she does.
 *
 * Both pages are TYPO3 news lists: one `news-list__item` per call, with its own link, its
 * deadline in `<time>` and a teaser. Until 2026-12-19 the page was flattened and read by
 * the AI proxy, which stored the listing page as the link of every call, gave "Würde &
 * Teilhabe" the deadline of the call next to it (15.02. instead of 01.02.2027), and
 * yielded nothing once the proxy answered 401. The markup is enough.
 */
async function scrapeEvz() {
  const pages = [
    'https://www.stiftung-evz.de/was-wir-foerdern/ausschreibungen-fuer-projekte/',
    'https://www.stiftung-evz.de/wer-wir-sind/oeffentliche-ausschreibungen/',
  ]

  const calls = []
  for (const [i, page] of pages.entries()) {
    if (i) await sleep(CRAWL_DELAY)
    const html = await fetchText(page)
    for (const item of html.match(/class="news-list__item">[\s\S]*?<\/article>/g) ?? []) {
      const href = decodeEntities(item.match(/href="([^"]+)"/)?.[1] ?? '')
      const title = stripTags(item.match(/class="news-list__title">([\s\S]*?)<\/h3>/)?.[1] ?? '')
      if (!href || !title) continue
      calls.push({
        title,
        url: new URL(href, page).href,
        date: '',
        description: stripTags(item.match(/<\/header>\s*<p>([\s\S]*?)<\/p>/)?.[1] ?? '').slice(0, 400),
        deadline: normaliseGermanDate(item.match(/<time datetime="([^"]+)"/)?.[1] ?? ''),
      })
    }
  }

  return gelesen(calls)
    .filter((c) => !IS_PAPER_CALL.test(`${c.title} ${c.description}`))
    .filter((c) => !IS_RETROSPECTIVE.test(`${c.title} ${c.description}`))
    .filter((c) => isRelevant(c.title, c.description))
}

/**
 * Museumsbund — German Museums Association. WP REST API carries DigAMus Award
 * and other calls. Deadline is in the title or content.
 *
 * Its pattern read `s*:?` for `\s*:?` until 2026-12-19, so "Bewerbungsfrist: 12. …"
 * never matched, and `date` was not among the requested fields.
 */
async function scrapeMuseumsbund() {
  const res = await fetchText(
    'https://www.museumsbund.de/wp-json/wp/v2/posts?per_page=20&_fields=title,link,content,date',
  )
  let posts
  try { posts = JSON.parse(res) } catch { return [] }
  return gelesen(posts)
    .map((p) => {
      const title = stripTags(p.title?.rendered ?? '')
      const content = stripTags(p.content?.rendered ?? '')
      const blob = title + ' ' + content
      const dl = blob.match(/(?:Bewerbungsfrist|Bewerbungsschluss|Einsendeschluss|Anmeldeschluss|Einreichungen bis|Anmeldung bis|bis zum|bis Ende)\s*:?\s*(\d{1,2}\.\s*(?:\d{1,2}\.|[A-Za-zäöü]+)\s*\d{4})/i)
      return { title, url: p.link ?? '', date: p.date?.slice(0, 10) ?? '', description: content.slice(0, 400), deadline: dl ? normaliseGermanDate(dl[1]) : '' }
    })
    .filter((item) => item.url && item.deadline && isRelevant(item.title, item.description))
}

/**
 * Kulturstiftung des Bundes — federal cultural foundation. The page lists each open scheme
 * under its own h3 with an "Antragsfrist" (a date) or an "Einreichfrist" that recurs
 * ("immer am 31. Januar und 31. Juli").
 *
 * Until 2026-12-19 this read 0 entries every night: its patterns said `[sS]*?` and `s*`
 * where `[\s\S]*?` and `\s*` were meant, and the deadline was never matched.
 */
async function scrapeKulturstiftungBund() {
  const page = 'https://www.kulturstiftung-des-bundes.de/de/foerder_check_antrag/aktuelle_antragsmoeglichkeiten.html'
  const html = await fetchText(page)
  const start = html.indexOf('Welche Antragsm')
  const end = html.indexOf('<h2', start)
  const region = start === -1 ? '' : html.slice(start, end === -1 ? undefined : end)
  const sections = region.split(/(?=<h3[\s>])/).filter((part) => part.startsWith('<h3'))

  return gelesen(sections)
    .map((section) => {
      const heading = stripTags(section.match(/<h3[^>]*>([\s\S]*?)<\/h3>/)?.[1] ?? '')
      const text = stripTags(section)
      // "Programmförderung" is the kind; the programme's own name stands in quotes.
      const programme = text.match(/[“"„]\s*([^”"“]{3,60}?)\s*[”"“]/)?.[1]
      const href = section.match(/<a[^>]+href="([^"]+)"[^>]*>\s*Zu[rm]?\b/i)?.[1]
      const fixed = text.match(/(?:Antragsfrist|Einreichfrist|Bewerbungsfrist|Frist)\s*:?\s*(\d{1,2}\.\s*(?:\d{1,2}\.|[A-Za-zäöü]+)\s*\d{4})/i)
      const recurring = text.match(/(?:Antragsfrist|Einreichfrist)\s*:?\s*immer am ((?:\d{1,2}\.\s*[A-Za-zäöü]+(?:\s*(?:und|,)\s*)?)+)/i)
      return {
        title: `Kulturstiftung des Bundes: ${heading}${programme ? ` „${programme}“` : ''}`,
        url: href ? new URL(href, page).href : page,
        date: '',
        description: summarise(text, heading),
        deadline: fixed ? normaliseGermanDate(fixed[1]) : recurring ? nextRecurringDeadline(recurring[1]) : '',
      }
    })
    .filter((c) => c.deadline)
}

/** "31. Januar und 31. Juli" → the next of these days from today, as DD.MM.YYYY. */
function nextRecurringDeadline(days, now = new Date()) {
  const candidates = [...days.matchAll(/(\d{1,2})\.\s*([A-Za-zäöüÄÖÜ]+)/g)]
    .map(([, day, month]) => [Number(day), MONTHS_DE.indexOf(month.toLowerCase())])
    .filter(([, month]) => month !== -1)
    .flatMap(([day, month]) => [0, 1].map((y) => new Date(Date.UTC(now.getUTCFullYear() + y, month, day))))
    .filter((date) => date.getTime() >= now.getTime() - 86_400_000)
    .sort((a, b) => a - b)
  const next = candidates[0]
  if (!next) return ''
  return `${String(next.getUTCDate()).padStart(2, '0')}.${String(next.getUTCMonth() + 1).padStart(2, '0')}.${next.getUTCFullYear()}`
}

/**
 * Secession Wien — the Austrian art society. Publishes the Gmoser-Preis
 * für Gegenwartskunst as a dated call on a fixed URL pattern:
 *   secession.at/ausschreibung_gmoser-preis_<year>
 *
 * The page body contains "bis DD. Monat YYYY" as the deadline. No feed,
 * no API — just the annual page.
 */
async function scrapeSecession() {
  const year = new Date().getFullYear()
  const calls = []
  // Next year's call appears while this year's is still listed, and an unknown year is not
  // a 404 but a bare page titled "Secession", so both years are read and checked by title.
  for (const y of [year + 1, year]) {
    const url = `https://secession.at/ausschreibung_gmoser-preis_${y}`
    const html = await fetchText(url)
    const pageTitle = stripTags(html.match(/<title>([\s\S]*?)<\/title>/i)?.[1] ?? '')
    if (!/Ausschreibung/i.test(pageTitle)) continue
    const text = stripTags(html.replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<style[\s\S]*?<\/style>/gi, ''))
    const dl = text.match(/bis\s+(?:zum\s+)?(\d{1,2}\.\s*[A-Za-zäöü]+\s*\d{4})/)
    calls.push({
      title: pageTitle.replace(/^Secession\s*-\s*/, ''),
      url,
      date: '',
      description: summarise(text.slice(text.search(/AUSSCHREIBUNG/) + 1 || 0), ''),
      deadline: dl ? normaliseGermanDate(dl[1]) : '',
    })
  }
  return gelesen(calls)
}
/** Sources that yield nothing structured without the AI proxy (none since 2026-12-19). */
const NEEDS_AI_PROXY = {}

const SOURCES = {
  museumsbund: scrapeMuseumsbund,
  'kulturstiftung-bund': scrapeKulturstiftungBund,
  secession: scrapeSecession,
  'h-soz-kult': scrapeHSozKult,
  'h-soz-kult-html': scrapeHSozKultHtml,
  'h-net': scrapeHNet,
  icom: feedScraper('https://icom-deutschland.de/feed'),
  'royal-historical-society': feedScraper('https://royalhistsoc.org/feed/'),
  prohelvetia: feedScraper('https://prohelvetia.ch/de/feed/'),
  // Hessian museums' association: its calls (Museum des Monats, Förderaufrufe, Seminare)
  // come out in the same feed as its news. Added 2026-12-19 for her region.
  'museumsverband-hessen': feedScraper('https://museumsverband-hessen.de/feed/'),
  'stadt-koeln-foerderung': scrapeKoelnFoerderung,
  evz: scrapeEvz,
  'remote-work': scrapeRemoteWork,
  kulturmanagement: scrapeKulturmanagement,
  'stadt-koeln': scrapeStadtKoeln,
}

/**
 * Some calls state their conditions and deadline only in an attached PDF, which
 * no amount of feed parsing reaches. Where a detail page links one, the PDF is
 * read and structured through the AI proxy.
 *
 * Strictly an enrichment: it fills a missing deadline and sharpens the teaser on
 * a call the deterministic pass already found and judged relevant. It can never
 * add or remove an entry, so a proxy outage costs detail, never coverage — and
 * with AI_PROXY_URL unset the scraper behaves exactly as before.
 */
async function enrichFromPdfs(calls) {
  const aiProxyUrl = process.env.AI_PROXY_URL
  if (!aiProxyUrl) return calls

  for (const call of calls) {
    if (call.deadline || !call.pdfUrl) continue

    try {
      await sleep(CRAWL_DELAY)
      const { call: extracted } = await extractCallFromPdf(call.pdfUrl, { aiProxyUrl })
      if (!extracted) continue

      call.deadline = extracted.deadline || call.deadline
      call.description = extracted.description || call.description
      if (extracted.remote) call.remote = true
    } catch (error) {
      console.error(`    pdf enrich failed for ${call.pdfUrl}: ${error.message}`)
    }
  }

  return calls
}

/**
 * Read the deadline and the teaser from an H-Soz-Kult detail page.
 *
 * Both in one request: the listing carries neither reliably. Its Bewerbungsschluss is
 * absent once an entry drops off every results page, and its `hfn-list-reviewed` div is
 * a subtitle that merely restates the title, which is why descriptions were empty.
 */
async function fetchDetail(url) {
  const html = await fetchText(url)

  const deadlineMatch = stripTags(html).match(
    /(?:Bewerbungsschluss|Bewerbungsfrist|Einsendeschluss)\s*:?\s*(\d{1,2}\.\s*(?:\d{1,2}\.|[A-Za-zäöü]+)\s*\d{4})/i,
  )

  // The fulltext container is followed by a donation modal in the same parent, so the
  // slice ends there — otherwise every teaser trails into "Wissen ist das einzige Gut …".
  const bodyMatch = html.match(/<div class="hfn-item-fulltext">([\s\S]*?)<div id="donateModal"/)
  const teaser = bodyMatch ? excerpt(stripTags(bodyMatch[1])) : ''

  return { deadline: deadlineMatch ? normaliseGermanDate(deadlineMatch[1]) : '', teaser }
}

/** Trim to a readable teaser: whole sentences where possible, hard cap otherwise. */
function excerpt(text, max = 300) {
  const clean = text.trim()
  if (clean.length <= max) return clean
  const cut = clean.slice(0, max)
  const lastStop = cut.lastIndexOf('. ')
  return lastStop > max / 2 ? cut.slice(0, lastStop + 1) : `${cut.trimEnd()}…`
}

function isExpired(item) { if (!item.deadline) return false; const d = new Date(item.deadline.split(".").reverse().join("-")); const today = new Date(); return d.getTime() < today.getTime() }

/**
 * Why an entry does not belong in the digest, or null if it does.
 *
 * Applied to stored entries as well as fresh ones: matching on URL alone would
 * freeze every entry a filter accepted before that filter existed, so a rule
 * added today would never reach the backlog it was written for.
 */
function rejectReason(item) {
  const blob = `${item.title} ${item.description ?? ''}`
  // The URL lands in an href on the admin page, where a javascript: link from a
  // hostile feed would run with the editor's GitHub token in reach.
  if (!/^https?:\/\//i.test(item.url)) return 'not an http(s) link'
  if (isExpired(item)) return `expired ${item.deadline}`
  if (HSOZKULT_NON_JOB.test(item.url)) return 'not a commission'
  if (IS_PAPER_CALL.test(blob)) return 'call for papers'
  if (IS_STIPEND.test(item.title)) return 'stipend'
  if (IS_RETROSPECTIVE.test(blob)) return 'retrospective'
  if (IS_WISS_MITARB.test(item.title)) return 'wiss. Mitarb.'
  if (IS_ENTGELTGRUPPE.test(blob)) return 'Entgeltgruppe'
  if (IS_JOB_AD.test(blob)) return 'salaried post'
  if (IS_ENTRY_LEVEL.test(item.title)) return 'entry level'
  return null
}

/**
 * Give H-Soz-Kult results the teaser and deadline only their detail pages carry.
 *
 * Runs before the filters, because `isRelevant` reads the description: judging an entry
 * on its title alone is what an empty description forces.
 */
async function enrichFromDetail(items) {
  for (const item of items) {
    if (!item.url.includes('hsozkult.de/job/id/')) continue
    if (item.description && item.deadline) continue

    try {
      await sleep(CRAWL_DELAY)
      const detail = await fetchDetail(item.url)
      if (detail.teaser && !item.description) item.description = detail.teaser
      if (detail.deadline && !item.deadline) item.deadline = detail.deadline
    } catch (error) {
      console.error(`    detail failed for ${item.url}: ${error.message}`)
    }
  }
  return items
}

const today = new Date().toISOString().slice(0, 10)
const runAt = new Date().toISOString()
// The store was a bare list while it lived in the repo; an object since it holds the runs too.
const stored = JSON.parse(await readFile(OUT, 'utf8').catch(() => '{}'))
const store = Array.isArray(stored) ? { version: 1, eintraege: stored } : { version: 1, eintraege: [], ...stored }
/** Feeds append `utm_*` tracking parameters (Royal Historical Society), which made the same call a new URL. */
function canonicalUrl(url) {
  try {
    const parsed = new URL(url)
    for (const key of [...parsed.searchParams.keys()]) if (/^utm_/i.test(key)) parsed.searchParams.delete(key)
    return parsed.href
  } catch {
    return url
  }
}

const existing = store.eintraege
for (const cfp of existing) cfp.url = canonicalUrl(cfp.url)
const known = new Set(existing.map((cfp) => cfp.url))
const storedByUrl = new Map(existing.map((cfp) => [cfp.url, cfp]))
// The backfill below mutates these objects in place, so remember their prior state:
// a run that only fills in a missing teaser or deadline changes no counts at all.
const before = JSON.stringify(existing)

const found = []
let failures = 0
const failedSources = []
/**
 * One line per source and run: `ok` (something matched), `keine-passenden` (entries read,
 * none hers), `leer` (the source offered nothing, which usually means its markup changed),
 * `nicht-eingerichtet` (needs a setting this run lacks), `fehler` (did not answer).
 */
const sourceStates = []

const onlyFlag = process.argv.indexOf('--quelle')
const only = onlyFlag === -1 ? null : new Set(process.argv[onlyFlag + 1].split(','))
const selected = Object.entries(SOURCES).filter(([source]) => !only || only.has(source))
if (only && selected.length !== only.size) {
  console.error(`unknown source; known: ${Object.keys(SOURCES).join(', ')}`)
  process.exit(2)
}

// Sequential rather than parallel: a handful of requests a day needs no
// concurrency, and one source at a time keeps us inside every crawl-delay.
for (const [source, scrape] of selected) {
  readCount = 0
  const state = { quelle: source, zustand: 'ok', gelesen: 0, passend: 0, neu: 0 }
  sourceStates.push(state)
  if (NEEDS_AI_PROXY[source] && !process.env.AI_PROXY_URL) {
    state.zustand = 'nicht-eingerichtet'
    state.fehler = 'AI_PROXY_URL fehlt'
    console.error(`  ${source}: not configured (AI_PROXY_URL)`)
    continue
  }
  try {
    const results = await enrichFromPdfs(await scrape())
    state.gelesen = readCount
    console.error(`  ${source}: ${readCount} read, ${results.length} matching`)

    for (const item of results) {
      item.url = canonicalUrl(item.url)
      const reason = rejectReason(item)
      if (known.has(item.url)) {
        const stored = storedByUrl.get(item.url)
        if (stored && item.deadline && stored.deadline !== item.deadline) {
          console.error(`    deadline: ${stored.deadline || '(none)'} -> ${item.deadline}  ${item.title.slice(0, 50)}`)
          stored.deadline = item.deadline
        }
        if (!reason) state.passend++
        continue
      }
      known.add(item.url)

      if (reason) {
        console.error(`    skipped (${reason}): ${item.title.slice(0, 60)}`)
        continue
      }
      state.passend++

      found.push({
        id: idFor(item.url),
        title: item.title,
        source,
        url: item.url,
        date: item.date || today,
        deadline: item.deadline ?? '',
        remote: item.remote === true,
        description: item.description,
        first_seen: today,
        // Which run found it, so `liste --neu` can show exactly the last run's finds.
        gefunden: runAt,
      })
      state.neu++
    }
    state.zustand = state.passend ? 'ok' : readCount ? 'keine-passenden' : 'leer'
  } catch (error) {
    // One portal changing its markup must not cost the whole digest.
    failures++
    state.zustand = 'fehler'
    state.fehler = error.cause?.message ? `${error.message} (${error.cause.message})` : error.message
    failedSources.push({ quelle: source, fehler: state.fehler })
    console.error(`  ${source}: FAILED — ${error.message}`)
  }
}

if (failures === selected.length) {
  console.error('every source failed; leaving the file untouched')
  process.exit(1)
}

// Entries that have scrolled off every results page never get refreshed above, so a
// deadline missing since before the extraction worked would keep them alive forever.
// Ask the detail page directly; one request per affected entry, once.
for (const cfp of existing) {
  if (!cfp.url.includes('hsozkult.de/job/id/')) continue
  if (cfp.deadline && cfp.description) continue
  try {
    await sleep(CRAWL_DELAY)
    const detail = await fetchDetail(cfp.url)
    if (detail.deadline && !cfp.deadline) {
      console.error(`  detail deadline: ${detail.deadline}  ${cfp.title.slice(0, 55)}`)
      cfp.deadline = detail.deadline
    }
    if (detail.teaser && !cfp.description) {
      console.error(`  detail teaser:   ${detail.teaser.slice(0, 60)}…`)
      cfp.description = detail.teaser
    }
  } catch (error) {
    console.error(`  detail fetch failed for ${cfp.url}: ${error.message}`)
  }
}

const kept = existing.filter((cfp) => {
  const reason = rejectReason(cfp)
  if (reason) console.error(`  dropped (${reason}): ${cfp.title.slice(0, 60)}`)
  return !reason
})
const dropped = existing.length - kept.length

const updated = JSON.stringify(existing) !== before

if (!process.argv.includes('--dry-run')) {
  store.eintraege = [...found, ...kept].sort((a, b) => b.date.localeCompare(a.date))
  // Recorded even when nothing is new, so "nothing new" and "every source failed" differ.
  store.letzterLauf = { zeit: runAt, neu: found.length, entfernt: dropped, quellen: selected.length, fehler: failedSources, zustaende: sourceStates }
  await mkdir(dirname(OUT), { recursive: true })
  await writeFile(`${OUT}.tmp`, `${JSON.stringify(store, null, 2)}\n`)
  await rename(`${OUT}.tmp`, OUT)
}

console.error(`${found.length} new, ${dropped} dropped, ${kept.length} kept${updated ? ', entries updated' : ''}`)
process.stdout.write(JSON.stringify({ found, states: sourceStates }))
