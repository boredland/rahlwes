#!/usr/bin/env node
// Bücher aus der Leihbibliothek des Internet Archive ausleihen, einzelne Seiten zum Lesen holen,
// im Text suchen und zurückgeben, mit Jonas' Konto.
//
// Der Login läuft bei jedem Aufruf neu; die Sitzungs- und Leih-Cookies bleiben nur im Speicher,
// damit kein Geheimnis auf der Platte liegt außer der env-Datei, die der Nutzer selbst anlegt.
//
// Seiten gibt es nur einzeln und höchstens MAX_SEITEN auf einmal, und sie werden beim Zurückgeben
// gelöscht: Ein ganzes geliehenes Buch zu speichern umgeht den Kopierschutz der Ausleihe, das
// verbieten die Nutzungsbedingungen des Internet Archive und § 95a UrhG.

import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { parseArgs } from 'node:util'

const MAX_SEITEN = 20
const UA = 'rahlbot-ia/0.1'
const LOAN = 'https://archive.org/services/loans/loan/'
const ENV = process.env.IA_ENV ?? join(homedir(), '.config/rahlbot/internet-archive.env')
const SEITEN_DIR =
  process.env.IA_SEITEN ?? join(homedir(), '.orca/bots/rahlbot/ia-leihen/seiten')

const usage = `Aufruf:
  node ia.mjs suche "<Begriff>" [--limit 20]       Leihbibliothek durchsuchen
  node ia.mjs status <id|Link>                      leihbar? schon geliehen? wie lange noch?
  node ia.mjs leihen <id|Link> [--14-tage]          Standard: 1 Stunde (verlängerbar)
  node ia.mjs verlaengern <id|Link>                 1-Stunden-Ausleihe um eine Stunde verlängern
  node ia.mjs im-buch <id|Link> "<Begriff>"         Volltext durchsuchen (nur geliehen)
  node ia.mjs seiten <id|Link> <Blatt>[-<Blatt>]    Seiten als JPEG holen (nur geliehen, max. ${MAX_SEITEN})
  node ia.mjs seiten <id|Link> --seite <gedruckte Seitenzahl>
  node ia.mjs ausgeliehen                           alle laufenden Ausleihen
  node ia.mjs zurueckgeben <id|Link>                zurückgeben und geholte Seiten löschen

"Blatt" ist die Nummer des Scans (1 = erstes Bild), wie im Leser hinter /page/n<Blatt-1>/.
Zugang: IA_EMAIL und IA_PASSWORD aus ${ENV} (Pfad: $IA_ENV)`

class IaError extends Error {}

function readEnv() {
  if (!existsSync(ENV)) throw new IaError(`Kein Zugang: ${ENV} fehlt. Jonas muss ihn mit geheimnis-setzen anlegen.`)
  const env = {}
  for (const line of readFileSync(ENV, 'utf8').split('\n')) {
    const m = line.trim().match(/^([A-Z_]+)='(.*)'$/)
    if (m) env[m[1]] = m[2]
  }
  if (!env.IA_EMAIL || !env.IA_PASSWORD) throw new IaError(`IA_EMAIL oder IA_PASSWORD fehlt in ${ENV}.`)
  return env
}

function createClient() {
  const jar = new Map()
  let secrets = []

  const scrub = (text) => secrets.reduce((t, s) => (s ? t.split(s).join('<geheim>') : t), String(text))

  async function request(url, { form, referer } = {}) {
    const headers = { 'User-Agent': UA }
    if (jar.size) headers.Cookie = [...jar].map(([k, v]) => `${k}=${v}`).join('; ')
    if (referer) headers.Referer = referer
    let body
    if (form) {
      body = new URLSearchParams(form)
      headers['Content-Type'] = 'application/x-www-form-urlencoded'
    }
    let res
    try {
      res = await fetch(url, { method: form ? 'POST' : 'GET', headers, body, signal: AbortSignal.timeout(60_000) })
    } catch (e) {
      throw new IaError(`Internet Archive nicht erreichbar: ${scrub(e.message)}`)
    }
    for (const c of res.headers.getSetCookie?.() ?? []) {
      const [pair] = c.split(';')
      const i = pair.indexOf('=')
      if (i > 0) jar.set(pair.slice(0, i).trim(), pair.slice(i + 1).trim())
    }
    return res
  }

  async function json(url, opts) {
    const res = await request(url, opts)
    const text = await res.text()
    try {
      return { status: res.status, data: JSON.parse(text) }
    } catch {
      throw new IaError(`Unerwartete Antwort (HTTP ${res.status}) von ${new URL(url).pathname}`)
    }
  }

  async function login() {
    const env = readEnv()
    secrets = [env.IA_PASSWORD]
    const { data } = await json('https://archive.org/services/xauthn/?op=login', {
      form: { email: env.IA_EMAIL, password: env.IA_PASSWORD },
    })
    if (!data.success) {
      const reason = data.values?.reason ?? data.error ?? 'unbekannt'
      throw new IaError(`Anmeldung abgelehnt: ${reason}`)
    }
    for (const [k, v] of Object.entries(data.values.cookies)) {
      jar.set(k, v)
      secrets.push(v)
    }
  }

  async function loan(action, identifier) {
    const { status, data } = await json(LOAN, { form: { action, identifier } })
    if (!data.success) throw new IaError(`${action} abgelehnt (HTTP ${status}): ${scrub(data.error ?? JSON.stringify(data)).slice(0, 300)}`)
    return data
  }

  return { request, json, login, loan, scrub }
}

function identifierOf(arg) {
  if (!arg) throw new IaError('Kein Buch angegeben (Kennung oder Link).')
  const m = arg.match(/archive\.org\/(?:details|stream)\/([^/?#\s]+)/)
  const id = m ? m[1] : arg.trim()
  if (!/^[A-Za-z0-9._-]+$/.test(id)) throw new IaError(`Keine gültige Kennung: ${arg}`)
  return id
}

async function book(client, id) {
  const { data: meta } = await client.json(`https://archive.org/metadata/${id}`)
  if (!meta.server) throw new IaError(`Unbekanntes Buch: ${id}`)
  const q = new URLSearchParams({
    id,
    itemPath: meta.dir,
    server: meta.server,
    format: 'jsonp',
    subPrefix: id,
    requestUri: `/details/${id}`,
  })
  const { data } = await client.json(`https://${meta.server}/BookReader/BookReaderJSIA.php?${q}`)
  const d = data.data
  if (!d?.brOptions) throw new IaError(`${id} ist kein Buch im Leser des Internet Archive.`)
  const pages = d.brOptions.data.flat()
  return { meta, info: d.lendingInfo ?? {}, pages, title: d.brOptions.bookTitle ?? meta.metadata?.title ?? id }
}

function dauer(sek) {
  if (!sek || sek <= 0) return '–'
  const t = Math.floor(sek / 86400)
  const h = Math.floor((sek % 86400) / 3600)
  const m = Math.round((sek % 3600) / 60)
  return t ? `${t} Tage ${h} Std.` : h ? `${h} Std. ${m} Min.` : `${m} Min.`
}

function statusText(id, b) {
  const s = b.info.lendingStatus ?? {}
  const i = b.info
  const lines = [`${b.title}`, `https://archive.org/details/${id}`, `Blätter: ${b.pages.length}`]
  if (!i.isLendingRequired) lines.push('Frei lesbar, keine Ausleihe nötig.')
  else if (i.userHasBorrowed) lines.push(`Ausgeliehen (14 Tage), noch ${dauer(i.secondsLeftOnLoan)}`)
  else if (i.userHasBrowsed) lines.push(`Ausgeliehen (1 Stunde), noch ${dauer(i.secondsLeftOnLoan)}`)
  else {
    const wege = []
    if (s.available_to_browse) wege.push('1 Stunde')
    if (s.available_to_borrow) wege.push('14 Tage')
    lines.push(wege.length ? `Leihbar: ${wege.join(', ')}.` : 'Gerade nicht leihbar (alle Exemplare verliehen).')
    if (s.users_on_waitlist) lines.push(`Warteliste: ${s.users_on_waitlist}`)
  }
  if (s.user_at_max_loans) lines.push('Achtung: Das Konto hat schon die Höchstzahl an Ausleihen (10).')
  return lines.join('\n')
}

function parseRange(arg, pages) {
  const m = String(arg ?? '').match(/^(\d+)(?:-(\d+))?$/)
  if (!m) throw new IaError('Blatt angeben, z. B. 12 oder 12-15.')
  const von = Number(m[1])
  const bis = Number(m[2] ?? m[1])
  if (von < 1 || bis < von || bis > pages.length) throw new IaError(`Blätter 1 bis ${pages.length}.`)
  if (bis - von + 1 > MAX_SEITEN) throw new IaError(`Höchstens ${MAX_SEITEN} Seiten auf einmal.`)
  return [von, bis]
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      '14-tage': { type: 'boolean' },
      seite: { type: 'string' },
      limit: { type: 'string' },
      help: { type: 'boolean', short: 'h' },
    },
  })
  const [cmd, ...rest] = positionals
  if (!cmd || values.help) {
    console.log(usage)
    return
  }
  const client = createClient()
  await client.login()

  switch (cmd) {
    case 'suche': {
      const begriff = rest.join(' ').trim()
      if (!begriff) throw new IaError('Suchbegriff fehlt.')
      const q = new URLSearchParams({ q: `(${begriff}) AND collection:inlibrary`, rows: values.limit ?? '20', output: 'json' })
      for (const f of ['identifier', 'title', 'creator', 'date', 'language']) q.append('fl[]', f)
      const { data } = await client.json(`https://archive.org/advancedsearch.php?${q}`)
      const docs = data.response?.docs ?? []
      console.log(`${data.response?.numFound ?? 0} Bücher in der Leihbibliothek, gezeigt ${docs.length}.`)
      for (const d of docs) {
        const who = [d.creator].flat().filter(Boolean).join('; ')
        console.log(`- ${d.title}${who ? ` – ${who}` : ''}${d.date ? ` (${String(d.date).slice(0, 4)})` : ''} [${[d.language].flat().join(',')}]\n  https://archive.org/details/${d.identifier}`)
      }
      break
    }
    case 'status': {
      const id = identifierOf(rest[0])
      console.log(statusText(id, await book(client, id)))
      break
    }
    case 'leihen': {
      const id = identifierOf(rest[0])
      const b = await book(client, id)
      if (!b.info.isLendingRequired) {
        console.log('Frei lesbar, keine Ausleihe nötig.')
        break
      }
      if (b.info.userHasBorrowed || b.info.userHasBrowsed) {
        console.log(statusText(id, b))
        break
      }
      await client.loan(values['14-tage'] ? 'borrow_book' : 'browse_book', id)
      console.log(statusText(id, await book(client, id)))
      break
    }
    case 'verlaengern': {
      const id = identifierOf(rest[0])
      await client.loan('renew_loan', id)
      console.log(statusText(id, await book(client, id)))
      break
    }
    case 'im-buch': {
      const id = identifierOf(rest[0])
      const begriff = rest.slice(1).join(' ').trim()
      if (!begriff) throw new IaError('Suchbegriff fehlt.')
      const b = await book(client, id)
      if (b.info.isLendingRequired && !(b.info.userHasBorrowed || b.info.userHasBrowsed))
        throw new IaError('Nicht ausgeliehen. Erst: node ia.mjs leihen ' + id)
      await client.loan('create_token', id)
      const q = new URLSearchParams({ item_id: id, doc: id, path: b.meta.dir, q: begriff })
      const res = await client.request(`https://${b.meta.server}/fulltext/inside.php?${q}`, {
        referer: `https://archive.org/details/${id}`,
      })
      const text = await res.text()
      let data
      try {
        data = JSON.parse(text)
      } catch {
        throw new IaError(`Volltextsuche nicht verfügbar (HTTP ${res.status}).`)
      }
      const blattVon = new Map(b.pages.map((p, i) => [p.leafNum, i + 1]))
      const seiteVon = new Map(b.pages.map((p) => [p.leafNum, p.pageNum]))
      const hits = data.matches ?? []
      console.log(`${hits.length} Treffer für „${begriff}“ in ${b.title}`)
      for (const h of hits) {
        const leaf = h.par?.[0]?.page
        const blatt = blattVon.get(leaf) ?? '?'
        const seite = seiteVon.get(leaf)
        const snippet = h.text.replace(/<\/?IA_FTS_MATCH>|\{\{\{|\}\}\}/g, '*').replace(/\s+/g, ' ').trim()
        console.log(`- Blatt ${blatt}${seite ? ` (gedruckt S. ${seite})` : ''}: ${snippet}`)
      }
      break
    }
    case 'seiten': {
      const id = identifierOf(rest[0])
      const b = await book(client, id)
      if (b.info.isLendingRequired && !(b.info.userHasBorrowed || b.info.userHasBrowsed))
        throw new IaError('Nicht ausgeliehen. Erst: node ia.mjs leihen ' + id)
      let von, bis
      if (values.seite) {
        const p = b.pages.find((p) => String(p.pageNum) === values.seite)
        if (!p) throw new IaError(`Keine gedruckte Seite ${values.seite} gefunden; mit Blattnummer versuchen.`)
        von = bis = b.pages.indexOf(p) + 1
      } else {
        ;[von, bis] = parseRange(rest[1], b.pages)
      }
      await client.loan('create_token', id)
      const dir = join(SEITEN_DIR, id)
      mkdirSync(dir, { recursive: true, mode: 0o700 })
      for (let n = von; n <= bis; n++) {
        const p = b.pages[n - 1]
        const res = await client.request(`${p.uri}&scale=2&rotate=0`, { referer: `https://archive.org/details/${id}` })
        if (!res.ok || !res.headers.get('content-type')?.startsWith('image/'))
          throw new IaError(`Blatt ${n}: HTTP ${res.status}. Ist die Ausleihe abgelaufen? (status)`)
        const file = join(dir, `blatt-${String(n).padStart(4, '0')}.jpg`)
        writeFileSync(file, Buffer.from(await res.arrayBuffer()), { mode: 0o600 })
        console.log(`${file}${p.pageNum ? `  (gedruckt S. ${p.pageNum})` : ''}`)
      }
      break
    }
    case 'ausgeliehen': {
      const { data } = await client.json(`${LOAN}?action=user_bookshelf`)
      const pubs = data.publications ?? []
      if (!pubs.length) console.log('Keine laufenden Ausleihen.')
      for (const p of pubs) {
        const m = p.metadata ?? {}
        const href = p.links?.[0]?.href ?? ''
        const id = m.identifier ?? new URL(href, 'https://archive.org').searchParams.get('identifier') ?? href.split('/').pop()
        console.log(`- ${m.title ?? id}\n  https://archive.org/details/${id}`)
      }
      break
    }
    case 'zurueckgeben': {
      const id = identifierOf(rest[0])
      await client.loan('return_loan', id)
      rmSync(join(SEITEN_DIR, id), { recursive: true, force: true })
      console.log(`Zurückgegeben, geholte Seiten gelöscht: ${id}`)
      break
    }
    default:
      throw new IaError(`Unbekannter Befehl: ${cmd}\n\n${usage}`)
  }
}

main().catch((e) => {
  console.error(e instanceof IaError ? e.message : `Fehler: ${e.message}`)
  process.exit(1)
})
