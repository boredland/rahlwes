// Reine Logik für die Suche in der NSDAP-Mitgliederkartei (NARA, Serie 12044361): Namen
// falten und vergleichen, Seiten klassifizieren, Felder aus NARAs OCR-Text lesen und die
// alphabetische Ordnung der Filmrollen für eine Binärsuche nutzen. Kein Netz hier, damit
// die Tests ohne Netz laufen; Abrufe kommen als Funktion herein (siehe kartei.mjs).

// --- Namen -----------------------------------------------------------------------------

/** Kleinbuchstaben a–z, Umlaute wie in der Kartei abgelegt (ä wie a, DIN 5007-1). */
export function fold(s) {
  return String(s ?? '')
    .toLowerCase()
    .replace(/ä/g, 'a').replace(/ö/g, 'o').replace(/ü/g, 'u').replace(/ß/g, 'ss')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z]/g, '')
}

/**
 * Gefalteter Name mit berichtigtem Anlaut. NARA liest das Fraktur-I der Karten meist als F,
 * L oder J („Fsebarth“, „Lsebarth“, „Jsecke“ für Isebarth, Isecke; MFKL K0011). Vor einem
 * Konsonanten (außer l und r nach F) kommt keiner dieser Anlaute in deutschen Namen vor.
 */
export function nameKey(word) {
  const f = fold(word)
  if (/^[fl][^aeiouylr]/.test(f) || /^j[^aeiouy]/.test(f)) return `i${f.slice(1)}`
  return f
}

/**
 * Schreibweisen, unter denen ein Name in der Kartei stehen kann. „Mueller“ steht dort als
 * „Müller“ (gefaltet „muller“); „ph“/„f“, „th“/„t“, „ck“/„k“, „tz“/„z“ wechseln in alten
 * Schreibungen. Nur zum Vergleichen, nie als Lesung ausgeben.
 */
export function variants(name) {
  const base = fold(name)
  const out = new Set([base])
  const umlaut = String(name).toLowerCase().replace(/ae/g, 'a').replace(/oe/g, 'o').replace(/ue/g, 'u')
  if (fold(umlaut) !== base) out.add(fold(umlaut))
  for (const v of [...out]) {
    out.add(v.replace(/ph/g, 'f'))
    out.add(v.replace(/th/g, 't'))
    out.add(v.replace(/ck/g, 'k'))
    out.add(v.replace(/tz/g, 'z'))
    out.add(v.replace(/y/g, 'i'))
  }
  return [...out].filter(Boolean)
}

/** Kölner Phonetik: gleiche Codes für deutsch gleich klingende Namen (Meyer, Maier, Mayr). */
export function koelner(word) {
  const s = fold(word)
  if (!s) return ''
  const codes = []
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    const prev = s[i - 1] ?? ''
    const next = s[i + 1] ?? ''
    let code
    if ('aeijouy'.includes(c)) code = '0'
    else if (c === 'h') code = ''
    else if (c === 'b') code = '1'
    else if (c === 'p') code = next === 'h' ? '3' : '1'
    else if (c === 'd' || c === 't') code = 'csz'.includes(next) ? '8' : '2'
    else if ('fvw'.includes(c)) code = '3'
    else if ('gkq'.includes(c)) code = '4'
    else if (c === 'c') {
      if (i === 0) code = 'ahkloqrux'.includes(next) ? '4' : '8'
      else code = 'sz'.includes(prev) ? '8' : 'ahkoqux'.includes(next) ? '4' : '8'
    } else if (c === 'x') code = 'ckq'.includes(prev) ? '8' : '48'
    else if (c === 'l') code = '5'
    else if (c === 'm' || c === 'n') code = '6'
    else if (c === 'r') code = '7'
    else if (c === 's' || c === 'z') code = '8'
    else code = ''
    codes.push(code)
  }
  let out = ''
  for (const code of codes.join('')) if (out.at(-1) !== code) out += code
  return out[0] + out.slice(1).replace(/0/g, '')
}

export function levenshtein(a, b) {
  if (a === b) return 0
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const cur = [i]
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    }
    prev = cur
  }
  return prev[b.length]
}

/**
 * Wie gut ein gelesenes Wort zu einem gesuchten Namen passt, 0 bis 1. Die Stufen spiegeln
 * NARAs Fehlerbilder: der Anfangsbuchstabe ist oft falsch gelesen („Ywanzig“, „Iwanzig“
 * für „Zwanzig“), sonst ein oder zwei Buchstaben.
 */
export function similarity(query, word) {
  const w = fold(word)
  if (w.length < 2) return 0
  let best = 0
  for (const q of variants(query)) {
    if (!q) continue
    if (q === w) return 1
    const dist = levenshtein(q, w)
    const allowed = q.length >= 7 ? 2 : q.length >= 4 ? 1 : 0
    // Gleicher Anlaut nötig: die Kölner Phonetik übergeht h und Vokale, sonst wäre „Origon“ wie „Herrchen“.
    if (q.length >= 4 && q[0] === w[0] && koelner(q) === koelner(w) && Math.abs(q.length - w.length) <= 2) best = Math.max(best, 0.85)
    if (dist <= allowed) best = Math.max(best, dist === 1 ? 0.8 : 0.7)
    if (q.length >= 5 && w.length === q.length && w.slice(1) === q.slice(1)) best = Math.max(best, 0.75)
  }
  return best
}

// --- Seiten ----------------------------------------------------------------------------

// Aus nzs (transcribe_worker.py, classify_by_nara_text). Rückseiten erkannte nzs an
// Markern wie „Mitgliedskarte ausgef“; NARA liest sie aber auch richtig („ausgestellt“),
// daher hier umgekehrt: eine Vorderseite hat ein Namensfeld.
const AGENCY_MARKERS = [
  'Mikrofilm-Center', 'Mikrofilm - Center', 'Vorspann', 'PRÜFBOGEN', 'Arbeiten vor der Verfilmung',
  'BDC BLAUKARTEI',
]

/** 'front' (Karte mit Namen), 'back', 'agency' (Vor- und Nachspann der Verfilmung), 'blank'. */
export function classifyPage(text) {
  const t = String(text ?? '').trim()
  if (t.length < 10) return 'blank'
  if (AGENCY_MARKERS.some((m) => t.includes(m))) return 'agency'
  // Eine Vorderseite trägt immer ein Namensfeld; Rückseiten (Registratur, Ausweise) keins.
  if (!/\bName\b|Name:|Zu[nu]+ame/.test(t)) return 'back'
  return 'front'
}

// Vordruck-Wörter samt NARAs Lesefehlern (Mohnung, Beborene, Drtsgr, Bau …), damit sie
// nicht als Namen gelten.
const LABELS = new Set(`
name namen wohnung mohnung bohnung wohnort wobnung beruf seruf sccuf geborene beborene geboren geb beb ceb seb ocb
datum dat ort drt det dxt ortsgr drtsgr ortsgruppe gau bau cau gay monatsmeldg monatsmelog monatsmelbg monatsmeldung
mitglieds mitgl mitgliedskarte witgliebsfarte mitgliedsfarte vor und zuname nr mr rr tr aufn uufn ufn aufnahme ufnabme
verehlichte bereblidite bereblichte eblidte dereblidite ledig verheiratet verw eingetreten ausgetreten wiedereingetr
kartei berichtigt stand first date birth place ausgestellt ausgeftellt am lt rl vom bom beantragt mt bl sht ausgef buch
erstellt budh januar jan februar feb marz maerz april mai juni juli suli aug august sept september okt oktober nov november
dez dezember san str strasse kreis von der den van gest gestorben ausgeschlossen gestrichen siehe neu alt karte
`.split(/\s+/).filter(Boolean))

const LABEL_BEFORE = /^(name|zuname|namen)$/

// Häufige Vornamen der Jahrgänge um 1860–1930 (gefaltet). Nur zum Entscheiden, wenn in
// einem Block Vor- und Nachname gleich oft stehen („Name Wilhelm Kraus“ zwanzigmal): dann
// ist das Wort, das kein Vorname ist, der Nachname.
const FIRST_NAMES = new Set(`
adam adolf albert albrecht alfons alfred alois alwin andreas anton armin arno arnold arthur artur august bernhard
berthold bruno carl christian christoph conrad curt detlef dieter dietrich edgar eduard edmund egon emil engelbert erich
ernst erwin eugen ewald felix ferdinand franz friedrich fritz georg gerhard gerd gottfried gottlieb gunter gunther gustav
hans harald harry heinrich heinz helmut helmuth herbert hermann horst hubert hugo ignaz jakob jacob johann johannes josef
joseph julius jurgen karl kaspar klaus konrad kurt leo leonhard leopold lorenz lothar ludwig manfred martin matthias max
michael nikolaus oskar oscar oswald otto paul peter philipp reinhold richard robert rolf rudi rudolf rupert siegfried
simon theodor thomas ulrich valentin viktor walter walther werner wilhelm willi willy winfried wolfgang xaver
adele agnes alma amalie anna anne annemarie antonie auguste barbara berta bertha charlotte christa christine clara dora
dorothea edith elfriede elisabeth elise ella elsa else emma emilie erika erna ernestine eva frieda friederike gertrud
gertrude gisela grete gretel hanna hannelore hedwig helene helga henriette herta hertha hildegard hilde ida ilse inge
ingeborg irene irma johanna josefine julie juliane karoline katharina klara lina liesel lieselotte lisa lotte louise
luise lydia magdalena margarete margarethe margot maria marie marianne martha mathilde minna olga paula pauline rosa
rosina ruth sofie sophie susanne therese theresia toni ursula ulla waltraud wilhelmine
`.split(/\s+/).filter(Boolean))

/**
 * Wörter einer Seite, die Namen sein können, mit Gewicht. Der Nachname steht fast immer
 * zuerst: direkt hinter dem Namensfeld („Name: | Zwanzig | Karl“, „Vor- und Zuname Zwanzig
 * Ronal“) oder, wenn NARA die Felder vertauscht, als erstes Wort der Karte („Zwansig | Hugo
 * | … | Name:“). Das erste solche Wort wiegt 3, das zweite 2, weitere nahe Wörter 1. Das
 * Gewicht entscheidet, wenn in einem langen Lauf („Herrmann“) die Vornamen ebenso oft
 * gleich anfangen wie der Nachname („Hermann“).
 */
export function nameTokens(text) {
  const raw = String(text ?? '').match(/[A-Za-zÄÖÜäöüß]+/g) ?? []
  const tokens = raw.map((t) => ({ raw: t, fold: nameKey(t) }))
  const isName = (t) => t && t.fold.length >= 3 && !LABELS.has(t.fold) && /^[A-ZÄÖÜ]/.test(t.raw)
  const weights = new Map()
  const give = (i, w) => weights.set(i, Math.max(weights.get(i) ?? 0, w))
  tokens.forEach((t, i) => {
    if (!LABEL_BEFORE.test(t.fold)) return
    let rank = 0
    for (let k = i + 1; k < tokens.length && k <= i + 4 && rank < 3; k++) {
      if (isName(tokens[k])) give(k, 3 - rank++)
    }
  })
  let rank = 0
  tokens.forEach((t, i) => {
    if (rank < 6 && isName(t)) give(i, Math.max(1, 3 - rank++))
  })
  return [...weights].sort((x, y) => x[0] - y[0]).map(([i, w]) => ({ raw: tokens[i].raw, fold: tokens[i].fold, w, index: i }))
}

/**
 * Das längste Präfix, das die Mehrheit der Seiten teilt (gewichtete Stimmen je Seite).
 * Endet die Mehrheit vor einem ganzen Wort, steht ein `*` am Ende.
 */
function majorityPrefix(pages) {
  if (pages.length < 2) return null
  const total = pages.length
  let prefix = ''
  let alive = pages
  for (;;) {
    const next = new Map()
    const tie = new Map()
    let ends = 0
    for (const words of alive) {
      const chars = new Map()
      let end = 0
      for (const [w, weight] of words) {
        if (!w.startsWith(prefix)) continue
        if (w.length === prefix.length) end = Math.max(end, weight)
        else chars.set(w[prefix.length], Math.max(chars.get(w[prefix.length]) ?? 0, weight))
      }
      ends += end
      for (const [c, weight] of chars) {
        next.set(c, (next.get(c) ?? 0) + 1)
        tie.set(c, (tie.get(c) ?? 0) + weight)
      }
    }
    // Gezählt werden Seiten; bei (fast) Gleichstand entscheidet die Stellung am Namensfeld.
    // Läuft ein Vorname über den ganzen Block („Herrmann, Günter“), stehen beide auf jeder
    // Karte, und ein falsch gelesener Nachname („Horomann“) darf den Ausschlag nicht geben.
    const ranked = [...next].sort((x, y) => y[1] - x[1])
    const top = ranked[0]?.[1] ?? 0
    const near = ranked.filter(([, n]) => n >= top * 0.85).sort((x, y) => tie.get(y[0]) - tie.get(x[0]))
    if (near.length > 1) ranked.splice(0, ranked.length, ...near, ...ranked.filter((r) => !near.includes(r)))
    let [best, score] = ranked[0] ?? ['', 0]
    const second = ranked[1]?.[1] ?? 0
    if (prefix && ends >= 2 && ends >= score) return prefix
    // Halten sich zwei Buchstaben fast die Waage, gilt der frühere. Für die Suche ist das der
    // sichere Fehler (sie liest eher etwas zu früh), und es hält Variantengruppen zusammen:
    // die Ortsgruppenkartei legt Hermann und Herrmann gemischt an der Stelle von „Hermann“ ab.
    if (prefix && ranked[1] && second >= 0.6 * score && ranked[1][0] < best) [best, score] = [ranked[1][0], score + second]
    // Mehrheit oder deutlicher Vorsprung: NARA liest „Heun“ auch als „Hein“ und „Henn“.
    const clear = score >= total / 2 || (score >= 3 && score >= 1.5 * second && score >= total * 0.25)
    if (!clear) return prefix.length >= 2 ? `${prefix}*` : null
    prefix += best
    alive = alive.filter((words) => [...words.keys()].some((w) => w.startsWith(prefix)))
  }
}

/**
 * Sortierschlüssel eines Blocks benachbarter Seiten: „nachname|vorname“, jeweils das
 * längste Präfix, das die Mehrheit der Karten teilt. Einzelne Seiten sind zu unsicher
 * (Anfangsbuchstabe falsch, Felder vertauscht), aber alphabetisch abgelegte Karten teilen
 * fast alle den Nachnamen. Ein Median der Wörter genügte nicht: Vornamen mit gleichem
 * Anfang („Hermann“ zwischen „Herrmann“) zogen ihn ins Falsche. `*` heißt, die Mehrheit
 * endet vor einem ganzen Wort („herr*“: lauter verschiedene Herr…-Namen). Der Vorname
 * kommt dazu, weil ein häufiger Name (Müller) über viele Rollen läuft, nach Vornamen sortiert.
 */
export function blockKey(texts) {
  const pages = []
  for (const text of texts) {
    if (classifyPage(text) !== 'front') continue
    for (const card of splitCards(text)) {
      const words = new Map()
      for (const t of nameTokens(card)) if (t.w >= 2) words.set(t.fold, FIRST_NAMES.has(t.fold) ? t.w * 0.3 : t.w)
      if (words.size) pages.push(words)
    }
  }
  // Abgestimmt wird über die Wortenden: NARA liest den Anlaut oft falsch („Krebs“ als
  // Hrebs, Trebs, Frebs), den Rest meist richtig. Den Anlaut wählt danach die Mehrheit.
  const tails = pages.map((words) => new Map([...words].filter(([w]) => w.length > 2).map(([w, weight]) => [w.slice(1), weight])))
  const tail = majorityPrefix(tails)
  if (!tail) return null
  const stem = tail.replace('*', '')
  const initials = new Map()
  for (const words of pages) {
    const seen = new Set([...words.keys()].filter((w) => w.slice(1).startsWith(stem)).map((w) => w[0]))
    for (const c of seen) initials.set(c, (initials.get(c) ?? 0) + 1)
  }
  const initial = [...initials].sort((x, y) => y[1] - x[1])[0]?.[0]
  if (!initial) return null
  const surname = initial + tail
  if (surname.endsWith('*')) return surname
  const rest = pages
    .filter((words) => [...words.keys()].some((w) => w.slice(1) === tail))
    .map((words) => new Map([...words].filter(([w]) => w.slice(1) !== tail)))
    .filter((words) => words.size)
  const first = rest.length >= 3 ? majorityPrefix(rest) : null
  // „karl|muller“: der Vorname hat gewonnen, weil NARA den Nachnamen uneinheitlich liest
  // (Müller als Muller und Miller). Ist nur das erste Wort ein Vorname, gehören sie getauscht.
  if (first && !first.endsWith('*') && FIRST_NAMES.has(surname) && !FIRST_NAMES.has(first)) return `${first}|${surname}`
  return first ? `${surname}|${first}` : surname
}

const comparePart = (q, key) => {
  if (key.endsWith('*')) {
    const p = key.slice(0, -1)
    if (q.startsWith(p)) return 0
    return p < q ? -1 : 1
  }
  if (key === q) return 0
  return key < q ? -1 : 1
}

/** Suchschlüssel wie die Blockschlüssel: „nachname“ oder „nachname|vorname“. */
export function queryKey(query) {
  const surname = nameKey(query.nachname.split(' ').at(-1))
  return query.vorname ? `${surname}|${fold(query.vorname.split(' ')[0])}` : surname
}

/**
 * Wo liegt ein Blockschlüssel relativ zur Suche: -1 davor, 0 hier, 1 danach. „herr*“ trifft
 * jeden Namen, der mit herr beginnt; „herr“ (der Name Herr) liegt vor „herrchen“. Der Vorname
 * zählt nur, wenn beide einen haben und der Nachname gleich ist.
 */
export function compareKey(query, key, { group } = {}) {
  const [qs, qf] = query.split('|')
  const [ks, kf] = key.split('|')
  // Die Ortsgruppenkartei legt verbreitete Schreibvarianten zusammen ab: Hermann und Herrmann
  // stehen gemischt an der Stelle von „Hermann“, „Herrchen“ erst hinter der ganzen Gruppe.
  // Im zweiten Durchgang gilt jeder Block dieser Gruppe (gleicher Kölner Code) als „davor“.
  if (group && koelner(ks.replace('*', '')) === group && koelner(qs) !== group) return -1
  const bySurname = comparePart(qs, ks)
  if (bySurname !== 0 || !qf || !kf || ks.endsWith('*')) return bySurname
  return comparePart(qf, kf)
}

// --- Felder ----------------------------------------------------------------------------

const DATE = String.raw`\d{1,2}\s?[.,:]\s?\d{1,2}\s?[.,:]\s?\d{2,4}`

function firstMatch(text, patterns) {
  for (const re of patterns) {
    const m = text.match(re)
    if (m) return m[1].trim()
  }
  return undefined
}

const clean = (v) => v?.replace(/\s+/g, ' ').replace(/^[|:.,\s]+|[|:.,\s]+$/g, '') || undefined

function labelValue(lines, labelRe, sameLine = false) {
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(labelRe)
    if (!m) continue
    const rest = lines[i].slice(m.index + m[0].length).replace(/^[\s:.]+/, '')
      .split(/\s(?=(?:Gau|Bau|Cau|Beruf|Seruf|Geb|Beb|Ceb|Drt|Ort|Ortsgr|Drtsgr|Name|Mohnung|Wohnung)\b)/)[0]
    if (sameLine && !rest) continue
    const candidate = rest || lines[i + 1] || ''
    const f = fold(candidate.split(/\s/)[0])
    if (candidate && !LABELS.has(f) && !/:\s*$/.test(candidate)) return clean(candidate)
  }
  return undefined
}

/**
 * Felder einer Karte aus NARAs OCR-Text, so gut es ohne Bild geht. Jedes Feld ist eine
 * Vermutung: die Reihenfolge im Text folgt nicht dem Vordruck. `sicher` sagt nur, ob der
 * Wert direkt an seinem Vordruck-Wort stand.
 */
export function readFields(text) {
  const t = String(text ?? '')
  const lines = t.split('\n').map((l) => l.trim()).filter(Boolean)
  const flat = lines.join(' | ')

  const labelledNr = firstMatch(flat, [
    /(?:Mitglieds|Mitgl\.?-?)\s*(?:Nr|Mr|Rr)\.?\s*:?\s*\|?\s*(\d{4,8})\b/,
    /\b(?:Nr|Mr|Rr|9tr)\.?\s*:\s*\|?\s*(\d{4,8})\b/,
  ])
  const looseNr = flat.match(/(?<![\d.,:])\b(\d{5,8})\b(?![.,:]\d)/)?.[1]
  const labelledBirth = firstMatch(flat, [
    new RegExp(String.raw`(?:Geb\.?-?\s?Dat(?:um|\.)?|[BCSO]e[bc]\.?-?\s?Dat(?:um|\.)?|Ocb\.?-?Datum|G\.\s?D\.|Geboren|Geb\.:)\s*:?\s*\|?\s*(${DATE})`),
  ])
  const looseBirth = flat.match(new RegExp(`(${DATE})`))?.[1]
  const occupation = labelValue(lines, /\b(?:Beruf|Seruf|Stand)\b/)
  const place = labelValue(lines, /\b(?:Wohnung|Mohnung|Bohnung|Wohnort)\b/)
  const group = labelValue(lines, /\b(?:Ortsgr|Drtsgr)\b\.?/)
  const birthPlace = labelValue(lines, /\b(?:Geb|Beb|Ceb)\.?-?\s?(?:Ort|Drt)\b/)
  const gau = labelValue(lines, /\b(?:Gau|Bau|Cau)\s*:?/, true)

  return {
    mitgliedsnummer: labelledNr ? { wert: labelledNr, sicher: true } : looseNr ? { wert: looseNr, sicher: false } : undefined,
    geburtsdatum: labelledBirth ? { wert: clean(labelledBirth), sicher: true } : looseBirth ? { wert: clean(looseBirth), sicher: false } : undefined,
    beruf: occupation ? { wert: occupation, sicher: false } : undefined,
    wohnung: place ? { wert: place, sicher: false } : undefined,
    ortsgruppe: group ? { wert: group, sicher: false } : undefined,
    geburtsort: birthPlace ? { wert: birthPlace, sicher: false } : undefined,
    gau: gau ? { wert: gau, sicher: false } : undefined,
  }
}

/** Ein Feld für die Ausgabe: unsichere Zuordnung mit [?] davor. */
export function show(field) {
  if (!field) return '–'
  return field.sicher ? field.wert : `[?] ${field.wert}`
}

// --- Treffer ---------------------------------------------------------------------------

/** Zerlegt die Eingabe: „Nachname, Vorname“ oder „Vorname Nachname“. */
export function parseQuery(input) {
  const s = String(input).trim().replace(/\s+/g, ' ')
  if (s.includes(',')) {
    const [last, first] = s.split(',').map((x) => x.trim())
    return { nachname: last, vorname: first || undefined }
  }
  const parts = s.split(' ')
  if (parts.length === 1) return { nachname: parts[0] }
  const particles = /^(von|van|de|der|den|zu|vom|zum)$/i
  let i = parts.length - 1
  while (i > 1 && particles.test(parts[i - 1])) i--
  return { nachname: parts.slice(i).join(' '), vorname: parts.slice(0, i).join(' ') }
}

/**
 * Teilt den Text einer Filmseite in Karten. Ein Bild zeigt oft zwei Karten verschiedener
 * Personen (Z0097 S. 20: zwei „Karl Zwanzig“ mit anderen Geburtsdaten); ihre Felder dürfen
 * nie zusammengelesen werden. Grenzen: das Ende einer Ortsgruppenkarte („Bemerkungen“ und
 * die Leerfelder danach), ein zweites „Vor- und Zuname“ oder ein zweites Namensfeld.
 */
export function splitCards(text) {
  const lines = String(text ?? '').split('\n').map((l) => l.trim()).filter(Boolean)
  const isLabelOnly = (l) => (l.match(/[A-Za-zÄÖÜäöüß]+/g) ?? []).every((w) => LABELS.has(fold(w)) || fold(w).length < 3)
  const cards = []
  let cur = []
  let hasName = false
  let ended = false
  const flush = () => { if (cur.length) cards.push(cur); cur = []; hasName = false; ended = false }
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]
    const zuname = /Vor-?\s*und\s*Zu/i.test(l)
    const nameLabel = /^Name\b/.test(l)
    if (ended && !isLabelOnly(l)) flush()
    if ((zuname || nameLabel) && hasName) {
      // Name und Anschrift stehen im OCR-Text oft vor dem Namensfeld; sie gehören zur neuen Karte.
      const carry = []
      if (zuname) {
        if (/^Mitglieds/.test(cur.at(-1) ?? '')) carry.unshift(cur.pop())
      } else {
        while (cur.length && carry.length < 3 && !isLabelOnly(cur.at(-1)) && !/:\s*$/.test(cur.at(-1))) carry.unshift(cur.pop())
      }
      flush()
      cur.push(...carry)
    }
    cur.push(l)
    if (zuname || nameLabel) hasName = true
    if (/Beme[a-zA-Z]*ungen/.test(l)) ended = true
  }
  flush()
  return cards.map((c) => c.join('\n'))
}

/** Der gelesene Name: das passende Wort und das nächste, das kein Vordruck-Wort ist. */
function readName(tokens, i) {
  const near = [i + 1, i + 2, i - 1, i - 2, i - 3].map((k) => tokens[k]).find((t) => t && fold(t).length >= 2 && !LABELS.has(fold(t)) && /^[A-ZÄÖÜ]/.test(t))
  return near ? `${tokens[i]} ${near}` : tokens[i]
}

/**
 * Wie gut eine Karte zur Suche passt. Der Nachname muss passen; der Vorname hebt oder
 * senkt nur, denn NARA liest ihn oft falsch („Zwanzig Knol“). Null, wenn der Nachname fehlt.
 */
export function scoreCard(text, query) {
  const tokens = String(text).match(/[A-Za-zÄÖÜäöüß]+/g) ?? []
  const surname = fold(query.nachname.split(' ').at(-1))
  let sn = 0
  let snIndex = -1
  tokens.forEach((t, i) => {
    if (LABELS.has(fold(t))) return
    const s = similarity(surname, t)
    if (s > sn) { sn = s; snIndex = i }
  })
  if (sn < 0.7) return null
  let fn
  if (query.vorname) {
    const first = query.vorname.split(' ')[0]
    fn = 0
    tokens.forEach((t, i) => {
      if (i === snIndex || LABELS.has(fold(t))) return
      fn = Math.max(fn, similarity(first, t))
    })
  }
  const score = fn === undefined ? sn : sn * 0.6 + fn * 0.4
  return { score, nachname: sn, vorname: fn, gelesen: readName(tokens, snIndex) }
}

/** Alle passenden Karten einer Filmseite, mit ihrer Nummer auf der Seite. */
export function scorePage(text, query) {
  if (classifyPage(text) !== 'front') return []
  const cards = splitCards(text)
  return cards.flatMap((card, k) => {
    const m = scoreCard(card, query)
    return m ? [{ ...m, karte: k + 1, karten: cards.length, text: card }] : []
  })
}

/** Sicherheitsstufe der Lesung aus NARA-Text (eine Bildlesung bewertet der Bot selbst). */
export function confidence(m) {
  if (m.nachname === 1 && (m.vorname === undefined || m.vorname === 1)) return 'mittel'
  return 'niedrig'
}

// --- Rollen ----------------------------------------------------------------------------

/** „A3340-MFOK: Number Z0097“ → { serie: 'MFOK', nummer: 'Z0097' } */
export function parseRollTitle(title) {
  const m = String(title).match(/A3340-(MF[A-Z]+):\s*Number\s+(\S+)/)
  return m ? { serie: m[1], nummer: m[2].replace(/[^A-Z0-9]/g, '') } : null
}

/** Reihenfolge auf dem Film: Buchstabe, dann Nummer (A0001 … A0101, B0001 …). */
export function rollOrder(a, b) {
  const pa = a.nummer.match(/^([A-Z])(\d+)(.*)$/)
  const pb = b.nummer.match(/^([A-Z])(\d+)(.*)$/)
  return pa[1].localeCompare(pb[1]) || Number(pa[2]) - Number(pb[2]) || pa[3].localeCompare(pb[3])
}

export const SERIES = {
  MFOK: 'Ortsgruppenkartei (MFOK)',
  MFKL: 'Zentralkartei (MFKL)',
}

export function catalogLink(rollNaId, page) {
  return `https://catalog.archives.gov/id/${rollNaId}?objectPage=${page}`
}

export function imageUrl(roll, page) {
  const name = `A3340-${roll.serie}-${roll.nummer}`
  return `https://catalog.archives.gov/medialz/dc-metro/rg-242/12044361/A3340-${roll.serie}/${name}/${name}-${String(page).padStart(5, '0')}.tif`
}

/**
 * Index der letzten Rolle, deren Anfang nicht hinter dem Namen liegt. `keyAt(i)` liefert
 * den Schlüssel am Rollenanfang oder null (nicht lesbar); dann wird die Nachbarrolle
 * gefragt. Setzt voraus, dass die Serie über alle Rollen alphabetisch ist (stichprobenhaft
 * geprüft: MFOK A0001 „Aa“ … Z0097 „Zwanzig“, MFKL A0001 „Aab“ … T0163 „Ziehe“).
 */
export async function findRoll(count, keyAt, query, options) {
  let lo = 0
  let hi = count - 1
  let found = 0
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    let probe = mid
    let key = await keyAt(probe)
    while (key === null && probe < hi) key = await keyAt(++probe)
    if (key === null) { hi = mid - 1; continue }
    if (compareKey(query, key, options) <= 0) { found = probe; lo = probe + 1 } else hi = mid - 1
  }
  return found
}

/** Erster Block, dessen Schlüssel nicht vor dem Namen liegt (Untergrenze in einer Rolle). */
export async function findBlock(count, keyAt, query, options) {
  let lo = 0
  let hi = count - 1
  let result = count - 1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    let probe = mid
    let key = await keyAt(probe)
    while (key === null && probe < hi) key = await keyAt(++probe)
    if (key === null) { hi = mid - 1; continue }
    if (compareKey(query, key, options) >= 0) { result = mid; hi = mid - 1 } else lo = probe + 1
  }
  return result
}
