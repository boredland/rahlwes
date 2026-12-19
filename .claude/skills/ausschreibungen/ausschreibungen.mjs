#!/usr/bin/env node
// Ausschreibungen (Förderaufrufe, Preise, Residenzen, Aufträge, Stellen): sammeln,
// auflisten, als gesehen markieren. Gesammelt wird mit sammeln.mjs; dieses Skript ist die
// Kommandozeile davor und liest dieselbe Datei.

import { execFile, execFileSync } from 'node:child_process'
import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

const usage = `Aufruf:
  node ausschreibungen.mjs sammeln [--trocken] [--quelle a,b]   alle (oder diese) Quellen abfragen, Neues speichern
  node ausschreibungen.mjs liste [Filter]           Einträge anzeigen, nach Frist sortiert
  node ausschreibungen.mjs gesehen <id> [<id> …]    als gesehen markieren (--alle: alle)
  node ausschreibungen.mjs quellen                  Quellen und letzter Lauf

Filter für liste:
  --neu                nur, was der letzte Lauf gefunden hat
  --ungesehen          nur, was noch nicht als gesehen markiert ist
  --quelle h-soz-kult  nur diese Quelle (IDs aus "quellen")
  --stichwort Archiv   im Titel oder in der Beschreibung (ohne Groß-/Kleinschreibung)
  --frist-bis 2027-02-28   Frist spätestens an diesem Tag (Einträge ohne Frist fallen weg)
  --json               rohe Einträge statt Markdown

Gemeinsam:
  --datei <pfad>       Standard: ~/.orca/bots/rahlbot/ausschreibungen/cfps.json`

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    neu: { type: 'boolean' },
    ungesehen: { type: 'boolean' },
    quelle: { type: 'string' },
    stichwort: { type: 'string' },
    'frist-bis': { type: 'string' },
    json: { type: 'boolean' },
    alle: { type: 'boolean' },
    trocken: { type: 'boolean' },
    datei: { type: 'string' },
    help: { type: 'boolean', short: 'h' },
  },
})

const [command, ...rest] = positionals
if (values.help || !command) {
  console.log(usage)
  process.exit(values.help ? 0 : 2)
}

const file = values.datei ?? join(homedir(), '.orca/bots/rahlbot/ausschreibungen/cfps.json')
const here = dirname(fileURLToPath(import.meta.url))

/** Names for the `source` field, kept here so an entry from a retired source still has one. */
const SOURCE_NAMES = {
  arthist: 'ArtHist.net',
  secession: 'Secession Wien (Preis)',
  'h-soz-kult': 'H-Soz-Kult (Stellen, Feed)',
  'h-soz-kult-html': 'H-Soz-Kult (Werkverträge, Suche)',
  'h-net': 'H-Net Announcements',
  icom: 'ICOM Deutschland',
  'royal-historical-society': 'Royal Historical Society (London)',
  prohelvetia: 'Pro Helvetia (Schweiz)',
  'stadt-koeln-foerderung': 'Stadt Köln (Kulturförderung)',
  evz: 'Stiftung EVZ (Erinnerungskultur)',
  'remote-work': 'Kultur Management Network (Aufträge)',
  kulturmanagement: 'Kultur Management Network',
  'stadt-koeln': 'Stadt Köln (Presse)',
  museumsbund: 'Deutscher Museumsbund',
  'kulturstiftung-bund': 'Kulturstiftung des Bundes',
  'museumsverband-hessen': 'Hessischer Museumsverband',
}

function load() {
  try {
    const data = JSON.parse(readFileSync(file, 'utf8'))
    return Array.isArray(data) ? { version: 1, eintraege: data } : { version: 1, eintraege: [], ...data }
  } catch (error) {
    if (error.code === 'ENOENT') return { version: 1, eintraege: [] }
    console.error(`${file} ist nicht lesbar: ${error.message}`)
    process.exit(1)
  }
}

function save(data) {
  writeFileSync(`${file}.tmp`, `${JSON.stringify(data, null, 2)}\n`)
  renameSync(`${file}.tmp`, file)
}

/** "17.01.2027" → "2027-01-17"; empty when the source states no deadline. */
function isoDeadline(deadline) {
  const m = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(deadline ?? '')
  return m ? `${m[3]}-${m[2]}-${m[1]}` : ''
}

const oneLine = (text) => String(text ?? '').replace(/\s+/g, ' ').trim()

function line(entry) {
  const parts = [SOURCE_NAMES[entry.source] ?? entry.source]
  parts.push(entry.deadline ? `Frist ${entry.deadline}` : 'ohne Frist')
  if (entry.remote) parts.push('ortsunabhängig')
  if (entry.gesehen) parts.push('gesehen')
  const description = oneLine(entry.description)
  return `- [${oneLine(entry.title)}](${entry.url}) — ${parts.join(' · ')} · \`${entry.id}\`${description ? `\n  > ${description.slice(0, 240)}` : ''}`
}

const STATE_TEXT = {
  ok: (z) => `${z.passend} passend${z.neu ? `, ${z.neu} neu` : ''} (${z.gelesen} gelesen)`,
  'keine-passenden': (z) => `abgefragt, nichts Passendes (${z.gelesen} gelesen)`,
  leer: () => 'LEER: die Quelle lieferte keinen einzigen Eintrag (Seite umgebaut?)',
  'nicht-eingerichtet': (z) => `NICHT EINGERICHTET (${z.fehler})`,
  fehler: (z) => `NICHT ERREICHBAR (${oneLine(z.fehler)})`,
}

function printRun(run) {
  if (!run) return console.log('Noch kein Lauf.')
  console.log(`Letzter Lauf: ${run.zeit.slice(0, 16).replace('T', ' ')} UTC, ${run.neu} neu, ${run.entfernt} entfernt (abgelaufen oder aussortiert).`)
  if (run.zustaende?.length) {
    console.log('')
    for (const z of run.zustaende) console.log(`- ${SOURCE_NAMES[z.quelle] ?? z.quelle}: ${(STATE_TEXT[z.zustand] ?? (() => z.zustand))(z)}`)
  }
  const missing = run.zustaende?.filter((z) => !['ok', 'keine-passenden'].includes(z.zustand)) ?? run.fehler ?? []
  if (missing.length) {
    if (!run.zustaende) for (const f of missing) console.log(`- ${SOURCE_NAMES[f.quelle] ?? f.quelle}: ${oneLine(f.fehler)}`)
    console.log(`\n**Nicht abgefragt (${missing.length} von ${run.quellen} Quellen):** ${missing.map((z) => SOURCE_NAMES[z.quelle] ?? z.quelle).join(', ')}.`)
    console.log('Für diese Quellen heißt „nichts Neues“ nicht, dass es nichts gibt.')
  }
}

if (command === 'sammeln') {
  const args = [join(here, 'sammeln.mjs'), '--datei', file]
  if (values.trocken) args.push('--dry-run')
  if (values.quelle) args.push('--quelle', values.quelle)
  // The AI proxy reads deadlines out of PDF-only calls. Its URL carries its token, so it
  // is fetched from the museumsufer repo's variables into this process only, never shown.
  let aiProxyUrl = process.env.AI_PROXY_URL
  if (!aiProxyUrl) {
    try {
      aiProxyUrl = execFileSync('gh', ['variable', 'get', 'AI_PROXY_URL', '-R', 'boredland/museumsufer'], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      }).trim()
    } catch {
      console.error('Hinweis: AI_PROXY_URL nicht verfügbar; Fristen, die nur in einem PDF stehen, fehlen.')
    }
  }
  // The scraper honours crawl delays of 10 s per request, so a run takes minutes.
  const env = { ...process.env, ...(aiProxyUrl ? { AI_PROXY_URL: aiProxyUrl } : {}) }
  const child = execFile(process.execPath, args, { env, maxBuffer: 64 * 1024 * 1024 }, (error, stdout, stderr) => {
    if (error) {
      console.error(stderr.trim().split('\n').slice(-5).join('\n'))
      console.error(`Sammeln fehlgeschlagen (${error.code ?? error.message}). Die Datei ist unverändert.`)
      process.exit(1)
    }
    if (values.trocken) {
      const { found, states } = JSON.parse(stdout || '{"found":[],"states":[]}')
      printRun({ zeit: new Date().toISOString(), neu: found.length, entfernt: 0, quellen: states.length, zustaende: states })
      console.log(`\nProbelauf, nichts gespeichert: ${found.length} neu.`)
      for (const entry of found) console.log(line(entry))
      return
    }
    const data = load()
    printRun(data.letzterLauf)
    const fresh = data.eintraege.filter((e) => e.gefunden === data.letzterLauf?.zeit)
    if (fresh.length) {
      console.log(`\n## Neu (${fresh.length})\n`)
      for (const entry of fresh) console.log(line(entry))
    }
  })
  child.stderr.on('data', (chunk) => process.stderr.write(chunk))
} else if (command === 'liste') {
  const data = load()
  let entries = data.eintraege
  if (values.neu) entries = entries.filter((e) => data.letzterLauf && e.gefunden === data.letzterLauf.zeit)
  if (values.ungesehen) entries = entries.filter((e) => !e.gesehen)
  if (values.quelle) entries = entries.filter((e) => e.source === values.quelle)
  if (values.stichwort) {
    const needle = values.stichwort.toLowerCase()
    entries = entries.filter((e) => `${e.title} ${e.description}`.toLowerCase().includes(needle))
  }
  if (values['frist-bis']) {
    const until = values['frist-bis']
    entries = entries.filter((e) => isoDeadline(e.deadline) && isoDeadline(e.deadline) <= until)
  }
  // Soonest deadline first; entries without one at the end, newest first.
  entries = [...entries].sort((a, b) => {
    const da = isoDeadline(a.deadline)
    const db = isoDeadline(b.deadline)
    if (da && db) return da.localeCompare(db)
    if (da || db) return da ? -1 : 1
    return (b.date ?? '').localeCompare(a.date ?? '')
  })
  if (values.json) {
    console.log(JSON.stringify(entries, null, 2))
  } else {
    printRun(data.letzterLauf)
    console.log(`\n## Ausschreibungen (${entries.length} von ${data.eintraege.length})\n`)
    if (entries.length === 0) console.log('Keine Einträge zu diesem Filter.')
    for (const entry of entries) console.log(line(entry))
  }
} else if (command === 'gesehen') {
  const data = load()
  const ids = new Set(rest)
  if (!values.alle && ids.size === 0) {
    console.error('gesehen braucht IDs (stehen in `liste` hinter jedem Eintrag) oder --alle.')
    process.exit(2)
  }
  let marked = 0
  for (const entry of data.eintraege) {
    if ((values.alle || ids.has(entry.id)) && !entry.gesehen) {
      entry.gesehen = new Date().toISOString().slice(0, 10)
      marked++
    }
  }
  const missing = [...ids].filter((id) => !data.eintraege.some((e) => e.id === id))
  save(data)
  console.log(`${marked} als gesehen markiert.${missing.length ? ` Unbekannt: ${missing.join(', ')}.` : ''}`)
  if (missing.length) process.exitCode = 2
} else if (command === 'quellen') {
  const data = load()
  for (const [id, name] of Object.entries(SOURCE_NAMES)) {
    const count = data.eintraege.filter((e) => e.source === id).length
    console.log(`- \`${id}\` ${name}: ${count} Einträge`)
  }
  console.log('')
  printRun(data.letzterLauf)
} else {
  console.error(`Unbekannter Befehl „${command}“.\n\n${usage}`)
  process.exit(2)
}
