/**
 * Checks the CfP topic + type filters against real announcements.
 *
 *   node .claude/skills/ausschreibungen/test-filter.mjs
 *
 * Two decisions are under test and they are independent:
 *
 *   IS_PAPER_CALL  is this an academic paper solicitation? Those are excluded —
 *                  she is a practitioner, and a call for papers asks for an
 *                  unpaid submission to somebody else's proceedings.
 *   IS_STIPEND     is this a personal award (Stipendium, fellowship) rather than
 *                  a commission or project grant? Excluded. Judged on the title
 *                  alone, so a funding call that merely lists a fellowship among
 *                  its schemes survives.
 *   isRelevant     is the subject hers (research / curation / remembrance)?
 *
 * Every case here is a real announcement that was once classified wrong. The
 * filter decides what she sees, and it is one regex away from either hiding her
 * field or refilling the digest with conference papers.
 */
import { readFile } from 'node:fs/promises'

const src = await readFile(new URL('./sammeln.mjs', import.meta.url), 'utf8')

// Lift the classifiers out of the script without running its top-level scrape.
const start = src.indexOf('/**\n * What counts as an opportunity')
const end = src.indexOf('async function fetchText')
const module = await import(
  `data:text/javascript,${encodeURIComponent(
    `${src.slice(start, end)}\nexport { isRelevant, subjectFields, CFP_PATTERN, IS_PAPER_CALL, IS_RETROSPECTIVE, IS_STIPEND, IS_PRIZE, IS_WISS_MITARB, IS_ENTGELTGRUPPE, IS_ENTRY_LEVEL, IS_JOB_AD, HSOZKULT_NON_JOB }`,
  )}`
)

/** [label, title, abstract, expectPaperCall, expectRelevant, expectRetrospective?, expectStipend?, expectWissMitarb?, expectPrize?] */
const cases = [
  // — Paper solicitations: excluded whatever their subject —
  [
    'CFP session at RSA',
    'CFP: 1 Session at RSA (Philadelphia, 11-13 Mar 27)',
    'Call for Papers for a session on art and patronage in early modern Rome.',
    true,
    true,
  ],
  [
    'Call for Abstracts (Kulturfinanzierung)',
    'Call for Abstracts - Kultur Management Network Magazin Nr. 192: Kulturfinanzierung',
    'Für die 192. Ausgabe unseres KMN Magazins suchen wir Beiträge, die Kulturfinanzierung als strategische Gestaltungsaufgabe beleuchten.',
    true,
    true,
  ],
  [
    'Call for Contributions',
    'Call for Contributions - Special Issue, Policy and Society',
    'Announcement Subject Fields: Political Science, Public Policy Call for contributions on governance.',
    true,
    false,
  ],
  [
    'German history workshop CFP',
    'Call For Papers: Nineteenth Southeast German Studies Workshop',
    'Subject Fields: Cultural History / Studies, German History / Studies, Modern European History / Studies',
    true,
    true,
  ],

  // — Real opportunities: kept —
  [
    'EVZ remembrance funding call',
    'Shared Civic Futures - German-Israeli Cooperation on Remembrance, Antisemitism and Democratic Resilience',
    'Das Programm unterstützt deutsch-israelische Partnerschaften zu demokratischer Resilienz und Antisemitismus. Gefördert werden Projekte in den Handlungsfeldern Bilden und Handeln.',
    false,
    true,
  ],
  [
    'Gedenkstätte commission',
    'Ausschreibung: Vermittlungskonzept für die KZ-Gedenkstätte',
    'Die Gedenkstätte sucht ein Konzept für die Vermittlung der NS-Geschichte des Ortes. Grundlage sind die Biografien der Zwangsarbeiterinnen und Zwangsarbeiter.',
    false,
    true,
  ],
  [
    'stipend — excluded',
    'Ausschreibung Dr. Dormagen-Guffanti-Stipendium 2027',
    'Die Stadt Köln vergibt das Stipendium für Bildende Kunst. Die Bewerbungsfrist endet am 31. August 2026.',
    false,
    true,
    false,
    true,
  ],
  [
    'fellowship — excluded',
    'National Humanities Center Residential Fellowships 2027–28',
    'The Center offers residential fellowships for advanced study in the humanities, including art history.',
    false,
    true,
    false,
    true,
  ],
  [
    'Residenz-Stipendium — excluded',
    'Residenz-Stipendien für das "Atelier Galata" in Istanbul',
    'Das Atelier Galata ist ein von der Kunststiftung NRW getragenes Residenzprogramm für Künstler*innen.',
    false,
    true,
    false,
    true,
  ],
  [
    'research funding that merely lists fellowships — kept',
    'Calls for research funding from the Royal Historical Society: September 2026 deadlines',
    'The Society invites applications for three schemes with closing dates of 4 September 2026. Early Career Fellowship Grants offering funds of up to £2,000 to support career-building research.',
    false,
    true,
    false,
    false,
  ],
  [
    'freelance commission (remote)',
    'Ensemblemanager*in CONTINUUM',
    'Region: Bundesweit Anstellungsart: Honorarbasis Bewerbungsende: 15.09.2026. Auftrag für die Organisation eines Ensembles im Bereich Kulturvermittlung.',
    false,
    true,
  ],
  [
    'Zeitzeugen documentation project',
    'Projektaufruf Erinnerungskultur: Zeitzeug:innen-Interviews digital erschließen',
    'Gesucht werden Projekte, die Interviews mit Überlebenden erschließen und für die Bildungsarbeit zugänglich machen.',
    false,
    true,
  ],

  // — Already decided: reports about a closed call —
  [
    'prize winners announced',
    'Gewinner ZukunftsGut Preis für institutionelle Kulturvermittlung 2026',
    'Am 24. Juni 2026 wurde zum fünften Mal der ZukunftsGut-Preis verliehen. Preisträger der Kategorie urbaner Raum ist das Theater Magdeburg.',
    false,
    true,
    true,
   false, // wantStipend
    false, // wantWissMitarb
    true,  // wantPrize
  ],
  [
    'residency write-up',
    'Connections in practice: diaspora, mobility, and cultural exchange in Switzerland',
    "Supported by Pro Helvetia's residency programme, three cultural practitioners explored Switzerland through research and exchange. Their experiences are documented here.",
    false,
    true,
    true,
  ],

  // — Price / Wiss. Mitarb. excluded —
  [
    "preis excluded",
    "Ausschreibung: Gerhard und Birgit Gmoser-Preis für Gegenwartskunst",
    "Der Preis wird an Künstler*innen vergeben.",
    false, // wantPaper
    true,  // wantRelevant
    false, // wantOld
    false, // wantStipend
    false, // wantWissMitarb
    true,  // wantPrize ← fixed
  ],
  [
    "DigAMus award excluded",
    "DigAMus Award 2026: Einreichungen bis zum 31. August 2026 möglich",
    "Museen und Archive sind eingeladen, digitale Projekte einzureichen.",
    false, // wantPaper
    true,  // wantRelevant
    false, // wantOld
    false, // wantStipend
    false, // wantWissMitarb
    true,  // wantPrize ← fixed
  ],
  [
    "Wiss. Mitarb. excluded",
    "2 Wiss. Mitarb. (w/m/d) Gesellschaft für xx",
    "Die Stiftung Luthergedenkstätten sucht wissenschaftliche Mitarbeiter für die Forschung.",
    false, // wantPaper
    true,  // wantRelevant
    false, // wantOld
    false, // wantStipend
    true,  // wantWissMitarb ← fixed
    false, // wantPrize
  ],
  [
    "Projektmitarb. excluded",
    "1 Projektmitarb. (m/w/d) Staatsarchiv Nürnberg",
    "Projektmitarbeiter für die Erschließung.",
    false, // wantPaper
    true,  // wantRelevant
    false, // wantOld
    false, // wantStipend
    true,  // wantWissMitarb ← fixed
    false, // wantPrize
  ],

  [
    "Entgeltgruppe excluded",
    "Wiss. Mitarb. (w/m/d) Gesellschaft für Somefield",
    "Entgeltgruppe TVöD E 13. Vergütung nach dem Tarifvertrag.",
    false, // wantPaper
    false, // wantRelevant
    false, // wantOld
    false, // wantStipend
    true,  // wantWissMitarb
    false, // wantPrize
  ],

  // — Off-topic, regardless of type —
  // — Off-topic, regardless of type —
  [
    'clinical education (H-Net taxonomy)',
    'Learning to Care Together: Teams, Patients and Clinical Education',
    'Subject Fields: Disability Studies, Health and Health Care, Psychology, Public Health, Social Work',
    false,
    false,
  ],
  [
    'design pedagogy (H-Net taxonomy)',
    'DESIGN LEARNING AND COMMUNITIES',
    'Subject Fields: Architecture and Architectural History , Teaching and Learning , Urban Design and Planning',
    false,
    false,
  ],
]

let failed = 0
for (const [label, title, abstract, wantPaper, wantRelevant, wantOld = false, wantStipend = false, wantWissMitarb = false, wantPrize = false] of cases) {
  const isPaper = module.IS_PAPER_CALL.test(`${title} ${abstract}`)
  const relevant = module.isRelevant(title, abstract)
  const old = module.IS_RETROSPECTIVE.test(`${title} ${abstract}`)
  // Title only: a funding call that lists a fellowship among its schemes stays.
  const stipend = module.IS_STIPEND.test(title)
  const wissMitarb = module.IS_WISS_MITARB.test(title)
  const prize = module.IS_PRIZE.test(title)
  const ok = isPaper === wantPaper && relevant === wantRelevant && old === wantOld && stipend === wantStipend && wissMitarb === wantWissMitarb && prize === wantPrize
  if (!ok) failed++

  const verdict = isPaper ? 'EXCLUDED (paper)' : stipend ? 'EXCLUDED (stipend)' : prize ? 'EXCLUDED (prize)' : wissMitarb ? 'EXCLUDED (wiss. Mitarb.)' : old ? 'EXCLUDED (closed)' : relevant ? 'kept' : 'EXCLUDED (off-topic)'
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${verdict.padEnd(26)} ${label}`)
  if (!ok) {
    console.log(
      `        paper=${isPaper}/${wantPaper} relevant=${relevant}/${wantRelevant} closed=${old}/${wantOld} stipend=${stipend}/${wantStipend} prize=${prize}/${wantPrize} wiss=${wissMitarb}/${wantWissMitarb}`,
    )
  }
}

// Umlauts are not word characters in JavaScript, so a \b next to one never
// matches: "Museumsführer:innen" slipped past an IS_ENTRY_LEVEL that was anchored
// that way, and reached the digest as an entry-level guiding post.
const entryLevel = [
  ['Museumsführer:innen (Militärhistorisches Museum der Bundeswehr)', true],
  ['1 Tourguide "Wissenschaftshistorische Stadtführungen" (MPG, Berlin)', true],
  ['Bildungsreferent:innen "Gruppenführungen" (Stiftung Denkmal)', true],
  ['Werkvertrag "Recherche zum Thema Zwangsarbeit" (Topographie des Terrors)', false],
  ['Honorarvertrag "Co-Kuration für die Dauerausstellung" (Bezirksmuseum)', false],
]

// Only "job-" records are commissions; the other H-Soz-Kult record types read
// like calls but cannot be worked.
const slugTypes = [
  ['https://www.hsozkult.de/job/id/event-158171', true],
  ['https://www.hsozkult.de/job/id/fdkn-159804', true],
  ['https://www.hsozkult.de/job/id/z6ann-139008', true],
  ['https://www.hsozkult.de/job/id/fdl-136871', true],
  ['https://www.hsozkult.de/job/id/job-163863', false],
]

let extraFailed = 0
for (const [title, want] of entryLevel) {
  const got = module.IS_ENTRY_LEVEL.test(title)
  if (got !== want) extraFailed++
  console.log(`${got === want ? 'PASS' : 'FAIL'}  entry-level=${got}/${want}  ${title.slice(0, 62)}`)
}
for (const [url, want] of slugTypes) {
  const got = module.HSOZKULT_NON_JOB.test(url)
  if (got !== want) extraFailed++
  console.log(`${got === want ? 'PASS' : 'FAIL'}  non-job=${got}/${want}  ${url.slice(-24)}`)
}

// The deadline sits in a div roughly 1300-1450 characters after the title link. A
// 1200-character window silently found none of them, so every H-Soz-Kult entry was stored
// with an empty deadline and isExpired could never fire — expired calls stayed in the
// digest indefinitely. Bounding the window by the next result is what makes it robust.
const listingRow = [
  '<a href="/searching/id/job-154150?recno=1">Werkverträge "Liste der jüdischen Einwohner"</a>',
  '<div class="hfn-list-reviewed">Beschreibung</div>',
  `<span>${'x'.repeat(1200)}</span>`,
  '<div class="hfn-list-itemrel"> Koblenz &ndash; 23.11.2025, <span>Bewerbungsschluss: 23.04.2025</span> </div>',
  '<a href="/searching/id/job-999999?recno=2">Nächster Eintrag</a>',
  '<div class="hfn-list-itemrel"> <span>Bewerbungsschluss: 31.12.2099</span> </div>',
].join('\n')

const titleMatch = /<a href="\/searching\/id\/([^"]+)"[^>]*>\s*([\s\S]*?)\s*<\/a>/.exec(listingRow)
const nextItem = listingRow.indexOf('/searching/id/', titleMatch.index + titleMatch[0].length)
const window = listingRow.slice(titleMatch.index, nextItem === -1 ? titleMatch.index + 4000 : nextItem)
const relText = (window.match(/<div class="hfn-list-itemrel">\s*([\s\S]*?)<\/div>/i) ?? ['', ''])[1].replace(/<[^>]+>/g, '')
const deadlineFound = (relText.match(/Bewerbungsschluss\s*:?\s*(\d{1,2}\.\s*\d{1,2}\.\s*\d{4})/i) ?? [])[1] ?? null

const deadlineChecks = [
  ['deadline is found beyond a 1200-char offset', deadlineFound, '23.04.2025'],
  ['window stops before the next result', /31\.12\.2099/.test(window), false],
]

let deadlineFailed = 0
for (const [label, got, want] of deadlineChecks) {
  const ok = got === want
  if (!ok) deadlineFailed++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${String(got).padEnd(12)} want ${String(want).padEnd(12)} ${label}`)
}

const total = cases.length + entryLevel.length + slugTypes.length + deadlineChecks.length
const passed = total - failed - extraFailed - deadlineFailed
console.log(`\n${passed}/${total} passed`)
process.exit(failed + extraFailed + deadlineFailed ? 1 : 0)
