#!/usr/bin/env node
// Durchsucht die Archive lokal (Code in ./ankai, über archivsuche.mjs) und gibt die
// Treffer als Markdown mit Links aus. Bis 2026-12-19 fragte dieses Skript eine API im
// Worker der Website ab; dort brach das 15-s-Limit jede Suche über den fetch-proxy ab.

import { parseArgs } from 'node:util'
import { readFileSync } from 'node:fs'
import { catalog, environment, importGedenkbuch, loadGedenkbuch, loadHmfDetailPages, rebuildHmfDetails, refreshHmf, search, wayback, entryPage, importSaarland, renewEpidat, renewRoseValland, renewAgorha, renewSchweiz, renewBundesarchiv } from './archivsuche.mjs'

/** Into a pipe, `process.exit` cuts off everything past the first 64 KB that is not written yet. */
const flushed = () => new Promise((done) => process.stdout.write('', done))

const usage = `Aufruf:
  node search.mjs --quellen                       verfügbare Quellen anzeigen
  node search.mjs "<Name>" [Optionen]             suchen
  node search.mjs gedenkbuch-laden <Begriff> …    Gedenkbuch-Treffer zu diesen Namen in die lokale Kopie laden
                  [--liste namen.txt]            (ein Begriff je Zeile; * erlaubt; 10 s Pause dazwischen)
  node search.mjs gedenkbuch-import <datei.csv>   CSV-Export des Gedenkbuchs einlesen
  node search.mjs hmf-aktualisieren               Objektliste des Historischen Museums neu laden
  node search.mjs bundesarchiv-aktualisieren      Findbücher des Bundesarchivs neu laden (rund 800 MB, 1 Minute)
  node search.mjs schweiz-aktualisieren           Kopie der Flüchtlingslisten aus der Schweiz neu laden
  node search.mjs rose-valland-aktualisieren      Liste der nach Frankreich zurückgeführten Kunstwerke (MNR) neu laden
  node search.mjs agorha-aktualisieren            AGORHA (Kunstmarkt in Frankreich 1940-1945, Sammler asiatischer Kunst) neu laden
  node search.mjs epidat-aktualisieren            Kopie der jüdischen Grabinschriften (Epidat) neu laden
  node search.mjs saarland-import <datei.xml>     Findbuch des Landesarchivs Saarland (Entnazifizierung) einlesen
  node search.mjs hmf-details-laden               Angaben zu den Objekten aus Common Crawl nachladen (fortsetzbar)
                  [--minuten 100] [--muenzen]    --muenzen: auch die Münzen
                  [--wayback]                    was überall fehlt, aus dem Internet Archive (30 s je Seite)
                  [--freigegeben]                nach einer Ablehnung, wenn sie mit dem Archiv geklärt ist
  node search.mjs hmf-details-lesen               schon geladene Objektseiten neu auswerten, ohne Netz
  node search.mjs wayback <adresse> [--limit 20]  Kopien einer Webseite im Internet Archive
  node search.mjs seite <adresse> [--name "X"]    einen Eintrag lesen (Arcinsys, APERTUS, LAGIS, Epidat, Bundesarchiv, DDB, Zeitungsportal, holocaust.cz, Österreichisches Staatsarchiv, hessische Zeitungen, US Holocaust Memorial Museum, Open Archives, Rose Valland, AGORHA, The Gazette, Dodis, AJR Journal, Center for Jewish History, Mémorial de la Shoah, National Library of Israel, Verlustlisten, Adressbücher, ANNO,
                                                 Personenlexikon, Proveana, Lost Art, Jüdisches Museum Berlin,
                                                 Hessen Kassel Heritage, Museen Hanau, UB Frankfurt):
                                                 nur für einen Treffer, der interessiert, nie in Schleifen.
                                                 Bei einer UB- oder Zeitungsseite: der OCR-Text, mit --name
                                                 nur die Stellen um den Namen

Optionen:
  --sources ehri,arolsen   nur diese Quellen (IDs aus --quellen); ohne: alle
  --keywords "Frankfurt"   weitere Begriffe, beeinflussen nur die Sortierung
  --expand                 Namensvarianten über die GND erweitern
  --birth 1901 --death 1942  Lebensdaten, schärfen die Sortierung
  --limit 20               Treffer pro Quelle
  --cursor <c>             nächste Seite (steht unter den Treffern)
  --timeout 60             Sekunden je Quelle (Standard 60)
  --hebraeisch "שם"        hebräische Schreibweise des Namens (NLI); mehrere mit Komma.
                           Ohne: das Skript rät einfache Schreibweisen
  --mediatyp texts         Internet Archive nur: texts, image, audio, movies
  --archiv ISG             Arcinsys nur: Treffer eines Archivs (ISG oder ein Teil des Namens, „Stadtarchiv
                           Hanau“); ohne --sources werden dann nur die Arcinsys-Quellen gefragt
  --jahre 1933-1945        Zeitungen nur aus diesen Jahren (auch ein einzelnes Jahr)
  --ort Frankfurt          Zeitungen nur mit diesem Erscheinungsort (Anfang des Namens genügt);
                           bei openarchieven und memorial-shoah der Geburtsort der Person, bei verlustlisten und adressbuecher der Ort in der Liste
                           ohne --sources werden mit --jahre oder --ort nur die Zeitungen gefragt (zeitungen, hebis, anno)
  --je-quelle              Treffer nach Quelle gruppiert statt gemeinsam sortiert
  --kartei                 zusätzlich die NSDAP-Kartei durchsuchen (läuft sonst nie mit;
                           gleich wie nsdap-kartei in --sources)
  --json                   rohe Antwort statt Markdown
  --daten <ordner>         Standard: $ARCHIVSUCHE_DATEN oder ~/.orca/bots/rahlbot/archivsuche`

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    quellen: { type: 'boolean' },
    sources: { type: 'string' },
    keywords: { type: 'string' },
    expand: { type: 'boolean' },
    birth: { type: 'string' },
    death: { type: 'string' },
    limit: { type: 'string' },
    cursor: { type: 'string' },
    timeout: { type: 'string' },
    json: { type: 'boolean' },
    hebraeisch: { type: 'string' },
    mediatyp: { type: 'string' },
    archiv: { type: 'string' },
    jahre: { type: 'string' },
    ort: { type: 'string' },
    'je-quelle': { type: 'boolean' },
    kartei: { type: 'boolean' },
    daten: { type: 'string' },
    liste: { type: 'string' },
    minuten: { type: 'string' },
    muenzen: { type: 'boolean' },
    wayback: { type: 'boolean' },
    freigegeben: { type: 'boolean' },
    name: { type: 'string' },
    help: { type: 'boolean', short: 'h' },
  },
})

if (values.help || (!values.quellen && positionals.length === 0)) {
  console.log(usage)
  process.exit(values.help ? 0 : 2)
}

const sources = catalog()

if (values.quellen) {
  if (values.json) console.log(JSON.stringify(sources, null, 2))
  else for (const s of sources) console.log(`- \`${s.id}\` ${s.label}${s.onRequestOnly ? ' — läuft nur mit --sources ' + s.id + ' oder --kartei' : ''}`)
  process.exit(0)
}

const env = environment({ dataDir: values.daten })

if (positionals[0] === 'gedenkbuch-import') {
  const file = positionals[1]
  if (!file) {
    console.error('gedenkbuch-import braucht die CSV-Datei als Argument.')
    process.exit(2)
  }
  const count = importGedenkbuch(file, env)
  console.log(`${count} Einträge eingelesen; die lokale Kopie hält jetzt ${env.store.count('gedenkbuch')}.`)
  process.exit(count ? 0 : 1)
}

if (positionals[0] === 'gedenkbuch-laden') {
  const terms = [
    ...positionals.slice(1),
    ...(values.liste ? readFileSync(values.liste, 'utf8').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#')) : []),
  ]
  if (!terms.length) {
    console.error('gedenkbuch-laden braucht Suchbegriffe oder --liste <datei>.')
    process.exit(2)
  }
  const before = env.store.count('gedenkbuch')
  const report = await loadGedenkbuch(terms, env, {
    onTerm: (l) => console.log(`- ${l.term}: ${l.error ? `${l.kept} geladen, ${l.error}` : `${l.kept} geladen`}`),
  })
  const now = env.store.count('gedenkbuch')
  console.log(`Die lokale Kopie hält jetzt ${now} Einträge (${now - before} neu).`)
  process.exit(report.some((l) => l.error) ? 1 : 0)
}

if (positionals[0] === 'hmf-aktualisieren') {
  const count = await refreshHmf(env)
  console.log(`${count} Objekte des Historischen Museums Frankfurt eingelesen.`)
  process.exit(count ? 0 : 1)
}

if (positionals[0] === 'saarland-import') {
  const file = positionals[1]
  if (!file) {
    console.error('saarland-import braucht die XML-Datei des Findbuchs als Argument.')
    process.exit(2)
  }
  console.log(`${importSaarland(file, env)} Akten aus dem Findbuch StKpolS des Landesarchivs Saarland eingelesen.`)
  process.exit(0)
}

if (positionals[0] === 'bundesarchiv-aktualisieren') {
  const { holdings, files } = await renewBundesarchiv(env, (holding) => console.error(`eingelesen: ${holding}`))
  console.log(`${files} Akten aus ${holdings} Findbüchern des Bundesarchivs eingelesen.`)
  process.exit(0)
}

if (positionals[0] === 'schweiz-aktualisieren') {
  const { files, geneva } = await renewSchweiz(env)
  console.log(`${files} Dossiers des Schweizerischen Bundesarchivs und ${geneva} Namen von der Genfer Grenze eingelesen.`)
  process.exit(0)
}

if (positionals[0] === 'rose-valland-aktualisieren') {
  console.log(`${await renewRoseValland(env)} Werke aus der Liste der MNR (base Rose Valland) eingelesen.`)
  process.exit(0)
}

if (positionals[0] === 'agorha-aktualisieren') {
  console.log(`${await renewAgorha(env)} Einträge aus AGORHA (INHA) eingelesen.`)
  process.exit(0)
}

if (positionals[0] === 'epidat-aktualisieren') {
  const { graves, broken } = await renewEpidat(env)
  console.log(`${graves} Grabsteine aus Epidat eingelesen; ${broken} Einträge sind im Export des Instituts defekt und fehlen.`)
  process.exit(0)
}

if (positionals[0] === 'hmf-details-laden') {
  const r = await loadHmfDetailPages(
    {
      minutes: Number(values.minuten) || 100,
      coins: values.muenzen,
      wayback: values.wayback,
      cleared: values.freigegeben,
      onProgress: (line) => console.log(`${new Date().toISOString()} ${line}`),
    },
    env,
  )
  console.log(`${r.loaded} Seiten geladen, ${r.failed} Versuche fehlgeschlagen.`)
  if (values.wayback) console.log(`${r.remaining} Objekte offen, ${r.givenUp} aufgegeben.`)
  else console.log(`${r.missing} Objekte gibt es bei Common Crawl nicht.${r.unanswered.length ? ` Ohne Antwort: ${r.unanswered.join(', ')}.` : ''}`)
  if (r.lists) console.log(`${r.lists} Übersichtslisten gelesen.`)
  if (r.manuscript.loaded) console.log(`${r.manuscript.loaded} Bände von Reiffensteins Manuskript geladen.`)
  if (r.manuscript.failed.length) console.log(`Nicht geladen: Manuskript Band ${r.manuscript.failed.join(', ')}.`)
  if (r.stopped) console.log(`Angehalten: ${r.stopped}. Derselbe Befehl macht dort weiter.`)
  if (r.refused) console.log(`Antwort des Internet Archive: ${r.refused}\nNicht erneut versuchen, erst mit dem Archiv klären.`)
  console.log(`Angaben zu ${r.details} Objekten durchsuchbar, ${r.open} Nicht-Münzen offen (hmf-offen.json).`)
  process.exit(r.stopped && r.stopped !== 'zeit' ? 1 : 0)
}

if (positionals[0] === 'hmf-details-lesen') {
  const r = await rebuildHmfDetails(env)
  console.log(`Angaben zu ${r.details} Objekten durchsuchbar, ${r.open} Nicht-Münzen offen (hmf-offen.json).${r.unreadable.length ? ` Nicht lesbar: ${r.unreadable.join(', ')}` : ''}`)
  process.exit(0)
}

if (positionals[0] === 'seite') {
  const address = positionals[1]
  if (!address || positionals.length > 2) {
    console.error('seite braucht genau eine Adresse: einen Eintrag, der interessiert.')
    process.exit(2)
  }
  let page
  try {
    page = await entryPage(address, values.name, env)
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    process.exit(1)
  }
  if (values.json) console.log(JSON.stringify(page, null, 2))
  else {
    console.log(`# ${page.title ?? 'Eintrag'}\n\n${page.url}${page.route === 'FlareSolverr' ? ' (über FlareSolverr)' : ''}\n`)
    if (page.passages?.length) {
      console.log(`## Stellen ${values.name ? `mit „${values.name}“ ` : ''}(OCR-Text, mit Lesefehlern)\n`)
      for (const p of page.passages) console.log(`> ${p}\n`)
    } else {
      if (page.passages) console.log(`„${values.name}“ steht nicht wörtlich im OCR-Text; hier die ganze Seite (Lesefehler möglich).\n`)
      console.log(page.text)
      if (page.truncated) console.log('\n(gekürzt)')
    }
  }
  await flushed()
  process.exit(0)
}

if (positionals[0] === 'wayback') {
  const address = positionals[1]
  if (!address) {
    console.error('wayback braucht die Adresse einer Webseite als Argument.')
    process.exit(2)
  }
  const snapshots = await wayback(address, Number(values.limit) || 20)
  if (values.json) console.log(JSON.stringify(snapshots, null, 2))
  else {
    console.log(`# Internet Archive, Kopien von ${address}\n`)
    if (!snapshots.length) console.log('Keine Kopien gefunden.')
    for (const s of snapshots) console.log(`- [${s.date}](${s.url}) — HTTP ${s.status}, ${s.mimetype}`)
  }
  process.exit(0)
}

const mediaTypes = ['texts', 'image', 'audio', 'movies']
if (values.mediatyp && !mediaTypes.includes(values.mediatyp)) {
  console.error(`Unbekannter Medientyp: ${values.mediatyp}. Möglich: ${mediaTypes.join(', ')}`)
  process.exit(2)
}

if (values.jahre && !/^\d{4}(\s*[-–]\s*\d{4})?$/.test(values.jahre.trim())) {
  console.error(`--jahre braucht 1933-1945 oder 1938, nicht „${values.jahre}“.`)
  process.exit(2)
}

const known = new Set(sources.filter((s) => s.kind !== 'linkout').map((s) => s.id))
let chosen = values.sources?.split(',').map((s) => s.trim()).filter(Boolean)
if (values.archiv && !chosen) chosen = [...known].filter((id) => id.startsWith('arcinsys'))
if ((values.jahre || values.ort) && !chosen) chosen = ['zeitungen', 'hebis', 'anno']
// --kartei adds the membership file to what would run anyway; it never runs unasked.
if (values.kartei) {
  chosen = [...new Set([...(chosen ?? sources.filter((s) => s.kind !== 'linkout' && !s.onRequestOnly).map((s) => s.id)), 'nsdap-kartei'])]
}
const unknown = chosen?.filter((id) => !known.has(id)) ?? []
if (unknown.length) {
  console.error(`Unbekannte Quelle(n): ${unknown.join(', ')}. Verfügbar: ${[...known].join(', ')}`)
  process.exit(2)
}

const number = (v) => (v === undefined ? undefined : Number(v))
const data = await search(
  {
    name: positionals.join(' '),
    sources: chosen?.join(','),
    keywords: values.keywords,
    expandNames: values.expand,
    birthYear: number(values.birth),
    deathYear: number(values.death),
    limit: number(values.limit),
    cursor: values.cursor,
    timeoutMs: values.timeout ? Number(values.timeout) * 1000 : undefined,
    hebrewNames: values.hebraeisch?.split(',').map((s) => s.trim()).filter(Boolean),
    mediaType: values.mediatyp,
    archive: values.archiv,
    years: values.jahre,
    place: values.ort,
  },
  env,
)

if (values.json) {
  // The field the calling agent fills with its translation of `original`.
  for (const r of data.results) if (r.original) r.original.uebersetzung = null
  console.log(JSON.stringify(data, null, 2))
  await flushed()
  process.exit(0)
}

// Only "ok" and "no-hits" are answers. Everything else must read as a failure, never as
// "nothing found".
function sourceLine(s) {
  const why = s.error ? ` (${oneLine(s.error)})` : ''
  switch (s.state ?? (s.ok ? 'ok' : 'unreachable')) {
    case 'ok':
      return `${s.total ?? s.returned ?? 0} Treffer${s.route && s.route !== 'direkt' ? ` (über ${s.route})` : ''}${s.note ? `; ${oneLine(s.note)}` : ''}`
    case 'no-hits':
      return `durchsucht, keine Treffer${s.note ? `; ${oneLine(s.note)}` : ''}`
    case 'not-configured':
      return `NICHT EINGERICHTET${why}`
    case 'empty':
      return `LEER, die lokale Kopie enthält keine Einträge${why}`
    default:
      return `NICHT ERREICHBAR${why}`
  }
}

const label = Object.fromEntries(sources.map((s) => [s.id, s.label]))
const oneLine = (text) => text.replace(/\s+/g, ' ').trim()

console.log(`# Archivsuche: ${data.query.name}${data.query.keywords ? ` (+ ${data.query.keywords})` : ''}\n`)
if (data.query.hebrewNames?.length && data.perSource.nli) {
  console.log(
    data.query.hebrewGiven
      ? `Hebräisch gesucht als: ${data.query.hebrewNames.join(', ')}\n`
      : `Hebräisch zusätzlich gesucht als: ${data.query.hebrewNames.join(', ')} (GERATEN, aus der lateinischen Schreibung abgeleitet)\n`,
  )
}
if (data.query.nameVariants?.length > 1) console.log(`Namensvarianten: ${data.query.nameVariants.join(', ')}\n`)

console.log('## Quellen\n')
const failed = []
for (const [id, s] of Object.entries(data.perSource)) {
  const line = sourceLine(s)
  if (!s.ok) failed.push(label[id] ?? id)
  console.log(`- ${label[id] ?? id}: ${line}`)
}
if (failed.length) {
  console.log(`\n**Nicht durchsucht: ${failed.join(', ')}.** Für diese Quellen heißt das Ergebnis nicht „nichts gefunden“.`)
}

function printRecord(r) {
  console.log(`- [${oneLine(r.personName ?? r.title ?? r.sourceId)}](${r.landingUrl}) — ${label[r.source] ?? r.source}`)
  const meta = [
    r.personName && r.title && r.title !== r.personName && r.title,
    r.date && `datiert ${r.date}`,
    r.documentType,
    r.holdingInstitution,
    r.reference && `Signatur ${r.reference}`,
    (r.birth?.date || r.birth?.place) && `* ${[r.birth.date, r.birth.place].filter(Boolean).join(' ')}`,
    (r.death?.date || r.death?.place) && `† ${[r.death.date, r.death.place].filter(Boolean).join(' ')}`,
  ].filter(Boolean)
  if (meta.length) console.log(`  ${meta.map(oneLine).join(' · ')}`)
  if (r.facts?.length) console.log(`  ${r.facts.map((f) => `${f.label}: ${oneLine(f.value)}`).join(' · ')}`)
  if (r.image) console.log(`  [Bild](${r.image.url}), Rechteangabe: ${r.image.rights ? oneLine(r.image.rights) : 'keine'}`)
  const text = r.preview ?? r.accessNote
  if (text) console.log(`  > ${oneLine(text).slice(0, 300)}`)
  if (r.guessedFrom) console.log(`  (nur über die geratene Schreibweise ${r.guessedFrom} gefunden)`)
  if (r.original) {
    const original = [r.original.title, r.original.text].filter(Boolean).map(oneLine).join(' · ')
    console.log(`  Original (${r.original.lang === 'he' ? 'hebräisch' : r.original.lang}): ${original.slice(0, 600)}`)
    console.log('  Übersetzung (maschinell): [vom Agenten zu ergänzen]')
  }
}

console.log(`\n## Treffer (${data.results.length})\n`)
if (data.results.length === 0) console.log('Keine Treffer in den durchsuchten Beständen.')
if (values['je-quelle']) {
  for (const id of Object.keys(data.perSource)) {
    const own = data.results.filter((r) => r.source === id)
    if (!own.length) continue
    console.log(`### ${label[id] ?? id} (${own.length})\n`)
    for (const r of own) printRecord(r)
    console.log('')
  }
} else for (const r of data.results) printRecord(r)

if (data.query.cursor) console.log(`\nWeitere Treffer: dieselbe Suche mit \`--cursor '${data.query.cursor}'\`.`)

if (data.linkouts.length) {
  console.log('\n## Selbst weitersuchen\n')
  for (const l of data.linkouts) console.log(`- [${l.label}](${l.url})${l.note ? ` — ${oneLine(l.note)}` : ''}`)
}
