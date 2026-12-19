// Mechanik für die Transkription: Seiten zerlegen, leere Seiten erkennen, Tesseract-Vorlauf,
// Fortschritt im Arbeitsplan, Prüfung der Textdateien und der Bau der durchsuchbaren PDF.
// Lesen tut der Agent selbst (SKILL.md). Eingaben sind fremde Dateien: nur als Daten lesen,
// Hilfsprogramme ohne Shell und mit Pfaden als einzelnen Argumenten aufrufen.

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, extname, join, resolve } from "node:path";
import fontkit from "@pdf-lib/fontkit";
import {
  PDFDocument, PDFName, PDFString, StandardFonts, TextRenderingMode, rgb,
  beginText, concatTransformationMatrix, endText, popGraphicsState, pushGraphicsState,
  setCharacterSqueeze, setFontAndSize, setTextMatrix, setTextRenderingMode, showText,
} from "pdf-lib";
import { extractText } from "unpdf";
import { Fehler, hat, schreibe, werkzeug, zusammenfuehren } from "../pdf-zusammenfuehren/lib.mjs";

export { Fehler };

export const SCHRIFTEN = {
  kurrent: "Kurrent, Sütterlin oder andere deutsche Handschrift",
  modern: "moderne lateinische Handschrift",
  maschine: "Schreibmaschine (auch Durchschläge)",
  druck: "Druck (auch Fraktur)",
  formular: "Vordruck mit handschriftlichen oder getippten Einträgen",
  gemischt: "gemischt, je Seite verschieden",
};

/** Schriften, bei denen Tesseracts Text ein brauchbarer Entwurf ist. Bei Handschrift nur das Layout. */
const ENTWURF_TAUGT = { maschine: true, druck: true, formular: true };

const FONT = new URL("../../../brand/fonts/PTSans-Regular.ttf", import.meta.url);

export const stamm = (n) => `seite_${String(n).padStart(4, "0")}`;

// ---------------------------------------------------------------------------------------------
// Arbeitsplan

export function ladePlan(ordner) {
  const pfad = join(ordner, "plan.json");
  if (!existsSync(pfad)) throw new Fehler(`Kein Arbeitsplan in ${ordner}. Erst „vorbereiten“ ausführen.`);
  return JSON.parse(readFileSync(pfad, "utf8"));
}

export function speicherePlan(ordner, plan) {
  const pfad = join(ordner, "plan.json");
  writeFileSync(`${pfad}.tmp`, `${JSON.stringify(plan, null, 1)}\n`);
  renameSync(`${pfad}.tmp`, pfad);
}

/** Zählt Marken in einer Transkription. Wörter ohne die Marken selbst. */
export function zaehle(text) {
  const fragezeichen = (text.match(/\[\?\]/g) ?? []).length;
  const unleserlich = (text.match(/\[unleserlich[^\]]*\]/g) ?? []).length;
  const auslassungen = (text.match(/\[\.\.\]/g) ?? []).length;
  const woerter = text
    .replace(/\[unleserlich[^\]]*\]/g, " ")
    .replace(/\[\?\]|\[\.\.\]/g, " ")
    .split(/\s+/)
    .filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
  const anteil = (fragezeichen + unleserlich) / Math.max(1, woerter + unleserlich);
  return { woerter, fragezeichen, unleserlich, auslassungen, anteil: Math.round(anteil * 1000) / 1000 };
}

/** Typische Spuren, dass statt der Transkription etwas anderes in der Datei steht. */
export function auffaelligkeiten(text) {
  const h = [];
  if (/```/.test(text)) h.push("enthält ``` (Codeblock statt reinem Text)");
  if (/^\s*(hier ist|transkription|here is|gerne)\b/i.test(text)) h.push("beginnt mit einer Vorrede statt mit dem Text der Seite");
  if (/\[(?!\?\]|\.\.\]|unleserlich|Stempel|Unterschrift|Randnotiz|gestrichen|hs\.|Zeichnung|Foto|leere Seite|Lochung|Siegel|Vordruck|hebr|kyrill)[^\]]*\]/i.test(text)) {
    h.push("enthält eine Klammer-Marke, die nicht in den Konventionen steht");
  }
  return h;
}

/** Status jeder Seite aus den Dateien im Ordner neu bestimmen; der Plan merkt sich das. */
export function aktualisiere(ordner, plan) {
  for (const s of plan.seiten) {
    const pfad = join(ordner, s.text);
    const text = existsSync(pfad) ? readFileSync(pfad, "utf8") : null;
    if (text !== null && text.trim()) {
      const mtime = statSync(pfad).mtimeMs;
      if (s.geprueft && s.geprueftStand !== mtime) s.geprueft = false;
      s.status = s.geprueft ? "geprüft" : "transkribiert";
      s.marken = zaehle(text);
      s.hinweise = auffaelligkeiten(text);
    } else {
      s.status = s.leer ? "leer" : "offen";
      delete s.marken;
      delete s.hinweise;
    }
  }
  plan.stand = new Date().toISOString();
  return plan;
}

export function zusammenfassung(plan) {
  const z = { offen: 0, leer: 0, transkribiert: 0, geprüft: 0 };
  for (const s of plan.seiten) z[s.status]++;
  return z;
}

export function naechste(plan, anzahl = 3) {
  return plan.seiten.filter((s) => s.status === "offen").slice(0, anzahl);
}

// ---------------------------------------------------------------------------------------------
// Bildanalyse (Graustufen-PGM von mutool)

export function lesePgm(buf) {
  let pos = 0;
  const token = () => {
    for (;;) {
      while (/\s/.test(String.fromCharCode(buf[pos]))) pos++;
      if (buf[pos] === 0x23) while (buf[pos] !== 0x0a) pos++;
      else break;
    }
    const start = pos;
    while (!/\s/.test(String.fromCharCode(buf[pos]))) pos++;
    return buf.subarray(start, pos).toString("latin1");
  };
  if (token() !== "P5") throw new Error("kein binäres PGM");
  const w = Number(token());
  const h = Number(token());
  const max = Number(token());
  if (max !== 255) throw new Error("nur 8-Bit-PGM");
  return { w, h, px: buf.subarray(pos + 1, pos + 1 + w * h) };
}

const RAND = 0.05;

/**
 * Tintenanteil und Zeilenbänder einer Seite, in Bruchteilen der Seite (0 bis 1, y von oben).
 * Der Rand bleibt außen vor: Scannerkanten, Lochungen und Schatten sind keine Schrift.
 * Tinte ist, was deutlich dunkler ist als das Papier; das Papier ist der helle Großteil
 * der Seite, so geht auch vergilbtes Papier.
 */
export function analysiere({ w, h, px }) {
  const x0 = Math.floor(w * RAND), x1 = Math.ceil(w * (1 - RAND));
  const y0 = Math.floor(h * RAND), y1 = Math.ceil(h * (1 - RAND));
  const hist = new Uint32Array(256);
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) hist[px[y * w + x]]++;
  const flaeche = (x1 - x0) * (y1 - y0);
  let acc = 0, papier = 255;
  for (let v = 0; v < 256; v++) {
    acc += hist[v];
    if (acc >= flaeche * 0.6) { papier = v; break; }
  }
  const schwelle = papier - Math.max(40, papier * 0.25);
  const zeile = new Float64Array(h);
  let tinte = 0;
  for (let y = y0; y < y1; y++) {
    let n = 0;
    for (let x = x0; x < x1; x++) if (px[y * w + x] < schwelle) n++;
    zeile[y] = n / (x1 - x0);
    tinte += n;
  }
  const anteil = tinte / flaeche;

  const sortiert = [...zeile.subarray(y0, y1)].sort((a, b) => a - b);
  const p95 = sortiert[Math.floor(sortiert.length * 0.95)] ?? 0;
  const zs = Math.max(0.004, p95 * 0.15);
  let baender = [];
  for (let y = y0, start = -1; y <= y1; y++) {
    const an = y < y1 && zeile[y] > zs;
    if (an && start < 0) start = y;
    if (!an && start >= 0) { baender.push([start, y]); start = -1; }
  }
  const median = (a) => [...a].sort((p, q) => p - q)[Math.floor(a.length / 2)] ?? 0;
  if (baender.length) {
    const mh = median(baender.map(([a, b]) => b - a));
    const verbunden = [];
    for (const b of baender) {
      const letzt = verbunden.at(-1);
      if (letzt && b[0] - letzt[1] < Math.max(2, mh * 0.35)) letzt[1] = b[1];
      else verbunden.push([...b]);
    }
    const mh2 = median(verbunden.map(([a, b]) => b - a));
    baender = verbunden.filter(([a, b]) => b - a >= Math.max(3, mh2 * 0.3));
  }
  const zeilen = baender.map(([a, b]) => {
    let lx = x1, rx = x0;
    for (let x = x0; x < x1; x++) {
      let n = 0;
      for (let y = a; y < b && n < 2; y++) if (px[y * w + x] < schwelle) n++;
      if (n >= 2) { lx = Math.min(lx, x); rx = Math.max(rx, x); }
    }
    return { x0: lx / w, y0: a / h, x1: (rx + 1) / w, y1: b / h };
  }).filter((z) => z.x1 > z.x0);
  const rahmen = zeilen.length
    ? { x0: Math.min(...zeilen.map((z) => z.x0)), y0: zeilen[0].y0, x1: Math.max(...zeilen.map((z) => z.x1)), y1: zeilen.at(-1).y1 }
    : null;
  return { tinte: Math.round(anteil * 100000) / 100000, zeilen: zeilen.map(runde), rahmen: rahmen && runde(rahmen) };
}

const runde = (r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, Math.round(v * 10000) / 10000]));

// ---------------------------------------------------------------------------------------------
// Tesseract-Vorlauf

/** TSV von Tesseract → Zeilen mit Text, Rahmen (Bruchteile) und mittlerer Konfidenz. */
export function leseTsv(tsv) {
  const zeilen = new Map();
  let w = 1, h = 1;
  for (const l of tsv.split("\n").slice(1)) {
    const f = l.split("\t");
    if (f.length < 12) continue;
    const [level, , block, par, line, , left, top, width, height, conf, ...rest] = f;
    if (level === "1") { w = Number(width); h = Number(height); continue; }
    if (level !== "5") continue;
    const text = rest.join("\t").trim();
    if (!text || Number(conf) < 0) continue;
    const key = `${block}.${par}.${line}`;
    const z = zeilen.get(key) ?? { woerter: [], x0: Infinity, y0: Infinity, x1: 0, y1: 0 };
    z.woerter.push({ text, conf: Number(conf) });
    z.x0 = Math.min(z.x0, Number(left));
    z.y0 = Math.min(z.y0, Number(top));
    z.x1 = Math.max(z.x1, Number(left) + Number(width));
    z.y1 = Math.max(z.y1, Number(top) + Number(height));
    zeilen.set(key, z);
  }
  const out = [...zeilen.values()].sort((a, b) => a.y0 - b.y0);
  const alle = out.flatMap((z) => z.woerter);
  const konfidenz = alle.length ? Math.round(alle.reduce((s, x) => s + x.conf * x.text.length, 0) / alle.reduce((s, x) => s + x.text.length, 0)) : 0;
  return {
    konfidenz,
    woerter: alle.length,
    text: out.map((z) => z.woerter.map((x) => x.text).join(" ")).join("\n"),
    zeilen: out.map((z) => runde({ x0: z.x0 / w, y0: z.y0 / h, x1: z.x1 / w, y1: z.y1 / h })),
  };
}

async function tesseract(bild, sprache) {
  const args = [bild, "stdout", "-l", sprache, "--psm", "3"];
  if (process.env.HANDSCHRIFT_OCR_TESSDATA) args.push("--tessdata-dir", process.env.HANDSCHRIFT_OCR_TESSDATA);
  args.push("tsv");
  const { stdout } = await werkzeug("tesseract", args, { timeout: 180_000 });
  return leseTsv(stdout);
}

async function parallel(items, n, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) await fn(items[i++]);
  }));
}

// ---------------------------------------------------------------------------------------------
// vorbereiten

/**
 * eingaben: [{ name, bytes, seiten? }]. Legt im Ordner an: quelle.pdf (alle Eingaben als eine PDF),
 * seite_0001.png … (lange Kante höchstens maxKante), seite_0001.tesseract.txt (falls Tesseract da
 * ist), leerseiten_1.png (Kontaktabzug der als leer erkannten Seiten), notizen.md, plan.json.
 */
export async function vorbereiten(eingaben, { ordner, schrift = "gemischt", sprache = "deu", maxKante = 2000, dpi = 300, leerSchwelle = 0.002, mitTesseract = true, melde = () => {} }) {
  if (!SCHRIFTEN[schrift]) throw new Fehler(`--schrift muss eins von ${Object.keys(SCHRIFTEN).join(", ")} sein`);
  if (existsSync(join(ordner, "plan.json"))) throw new Fehler(`${ordner} hat schon einen Arbeitsplan. Mit „stand“ weitermachen oder einen neuen Ordner wählen.`);
  if (!(await hat("mutool"))) throw new Fehler("mutool fehlt (zum Zerlegen der Seiten). Bereitstellen mit: mise use -g conda:mupdf");
  mkdirSync(ordner, { recursive: true });

  const { doc, lesezeichen, hinweise } = await zusammenfuehren(eingaben, { lesezeichen: eingaben.length > 1 });
  hinweise.forEach((h) => melde(`Hinweis: ${h}`));
  const quelle = join(ordner, "quelle.pdf");
  writeFileSync(quelle, await doc.save());
  const n = doc.getPageCount();
  const herkunft = [];
  lesezeichen.length
    ? lesezeichen.forEach((l, i) => herkunft.push({ name: l.titel, ab: l.seite, bis: (lesezeichen[i + 1]?.seite ?? n) - 1 }))
    : herkunft.push({ name: eingaben[0].name, ab: 0, bis: n - 1 });

  melde(`Zerlege ${n} Seite${n === 1 ? "" : "n"} …`);
  await werkzeug("mutool", ["draw", "-q", "-r", String(dpi), "-w", String(maxKante), "-h", String(maxKante), "-o", join(ordner, "seite_%04d.png"), quelle], { timeout: 60_000 + n * 20_000 });
  const ana = join(ordner, ".analyse");
  mkdirSync(ana, { recursive: true });
  await werkzeug("mutool", ["draw", "-q", "-c", "gray", "-r", "150", "-w", "1000", "-h", "1000", "-o", join(ana, "%04d.pgm"), quelle], { timeout: 60_000 + n * 10_000 });

  // Eine Vorlage mit eigener Textebene ist kein Scan, oder schon einmal durch eine OCR gelaufen.
  const vorhanden = (await extractText(new Uint8Array(readFileSync(quelle)), { mergePages: false })).text.map((t) => t.replace(/\s+/g, "").length);
  /** @type {any[]} */
  const seiten = [];
  for (let i = 1; i <= n; i++) {
    const a = analysiere(lesePgm(readFileSync(join(ana, `${String(i).padStart(4, "0")}.pgm`))));
    const q = herkunft.find((h) => i - 1 >= h.ab && i - 1 <= h.bis);
    seiten.push({
      nr: i,
      bild: `${stamm(i)}.png`,
      text: `${stamm(i)}.txt`,
      quelle: q.name,
      quellseite: eingaben.find((e) => e.name === q.name)?.seiten ? null : i - q.ab,
      vorhandenerText: vorhanden[i - 1] ?? 0,
      tinte: a.tinte,
      leer: a.tinte < leerSchwelle,
      zeilen: a.zeilen,
      rahmen: a.rahmen,
      status: "offen",
    });
  }
  rmSync(ana, { recursive: true, force: true });

  let tess = false;
  if (mitTesseract && (await hat("tesseract"))) {
    tess = true;
    const zuLesen = seiten.filter((s) => !s.leer);
    melde(`Tesseract-Vorlauf (${sprache}) für ${zuLesen.length} Seite${zuLesen.length === 1 ? "" : "n"} …`);
    let fertig = 0;
    await parallel(zuLesen, 3, async (s) => {
      try {
        const t = await tesseract(join(ordner, s.bild), sprache);
        writeFileSync(join(ordner, `${stamm(s.nr)}.tesseract.txt`), `${t.text}\n`);
        s.tesseract = { konfidenz: t.konfidenz, woerter: t.woerter, zeilen: t.zeilen };
      } catch (e) {
        s.tesseract = { fehler: String(e.message ?? e).split("\n")[0] };
      }
      if (++fertig % 10 === 0) melde(`  ${fertig}/${zuLesen.length}`);
    });
  } else if (mitTesseract) {
    melde("Tesseract fehlt, kein Vorlauf (mise use -g conda:tesseract). Die Transkription geht trotzdem.");
  }

  const leere = seiten.filter((s) => s.leer);
  const abzuege = leere.length ? await kontaktabzug(ordner, leere.map((s) => s.nr)) : [];

  if (!existsSync(join(ordner, "notizen.md"))) {
    writeFileSync(join(ordner, "notizen.md"), NOTIZEN);
  }
  const plan = {
    version: 1,
    erstellt: new Date().toISOString(),
    schrift,
    schriftText: SCHRIFTEN[schrift],
    sprache,
    tesseract: tess,
    quellen: eingaben.map((e) => ({ name: e.name, seiten: e.seiten ?? null, sha256: createHash("sha256").update(e.bytes).digest("hex") })),
    seitenzahl: n,
    leerSchwelle,
    leerseitenBilder: abzuege,
    leerseitenGesehen: leere.length === 0,
    seiten,
  };
  speicherePlan(ordner, aktualisiere(ordner, plan));
  return plan;
}

const NOTIZEN = `# Notizen zur Transkription

Was über mehrere Seiten gleich gelesen werden muss. Vor jedem Stapel lesen, danach ergänzen.

## Personen und Namen (wie im Dokument geschrieben, mit Seite)

## Orte

## Abkürzungen und ihre Auflösung (nur im Kommentar hier, nicht im Text)

## Schreiberhände und Besonderheiten

## Offene Fragen
`;

/**
 * Ein Bild mit Vorschauen der als leer erkannten Seiten, damit eine einzige Ansicht sie bestätigt.
 * Aus den schon gerenderten Seitenbildern: eine wirklich leere PDF-Seite hat oft gar keinen
 * Inhalt, und pdf-lib kann sie dann nicht einbetten.
 */
async function kontaktabzug(ordner, nummern) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const SP = 4, ZE = 3, B = 200, H = 280, PAD = 20;
  for (let start = 0; start < nummern.length; start += SP * ZE) {
    const blatt = doc.addPage([SP * (B + PAD) + PAD, ZE * (H + PAD + 20) + PAD]);
    const gruppe = nummern.slice(start, start + SP * ZE);
    for (const [i, n] of gruppe.entries()) {
      const e = await doc.embedPng(readFileSync(join(ordner, `${stamm(n)}.png`)));
      const f = Math.min(B / e.width, H / e.height);
      const x = PAD + (i % SP) * (B + PAD);
      const y = blatt.getHeight() - (Math.floor(i / SP) + 1) * (H + PAD + 20);
      blatt.drawRectangle({ x, y, width: B, height: H, borderColor: rgb(0.6, 0.6, 0.6), borderWidth: 1 });
      blatt.drawImage(e, { x: x + (B - e.width * f) / 2, y: y + (H - e.height * f) / 2, width: e.width * f, height: e.height * f });
      blatt.drawText(`Seite ${n}`, { x, y: y + H + 5, size: 12, font });
    }
  }
  const tmp = join(ordner, ".leerseiten.pdf");
  writeFileSync(tmp, await doc.save());
  await werkzeug("mutool", ["draw", "-q", "-r", "110", "-o", join(ordner, "leerseiten_%d.png"), tmp]);
  rmSync(tmp);
  return Array.from({ length: doc.getPageCount() }, (_, i) => `leerseiten_${i + 1}.png`);
}

// ---------------------------------------------------------------------------------------------
// Geometrie: sichtbare Seite (wie gerendert, Ursprung unten links) → PDF-Benutzerraum

/** Sichtbare Breite/Höhe und die Matrix, die sichtbare Koordinaten in den Benutzerraum bringt. */
export function sichtbar(seite) {
  const { x, y, width: W, height: H } = seite.getCropBox();
  const r = ((seite.getRotation().angle % 360) + 360) % 360;
  const x1 = x + W, y1 = y + H;
  switch (r) {
    case 90: return { w: H, h: W, cm: [0, 1, -1, 0, x1, y] };
    case 180: return { w: W, h: H, cm: [-1, 0, 0, -1, x1, y1] };
    case 270: return { w: H, h: W, cm: [0, -1, 1, 0, x, y1] };
    default: return { w: W, h: H, cm: [1, 0, 0, 1, x, y] };
  }
}

const anwenden = ([a, b, c, d, e, f], [vx, vy]) => [a * vx + c * vy + e, b * vx + d * vy + f];

// ---------------------------------------------------------------------------------------------
// lupe: Ausschnitte in höherer Auflösung für die zweite Lesung

export async function lupe(ordner, nr, { teile = 2, spalten = 1, maxKante = 2000 } = {}) {
  const plan = ladePlan(ordner);
  const s = plan.seiten.find((x) => x.nr === nr);
  if (!s) throw new Fehler(`Seite ${nr} gibt es nicht (1–${plan.seitenzahl}).`);
  const src = await PDFDocument.load(readFileSync(join(ordner, "quelle.pdf")));
  const r = s.rahmen ?? { x0: 0, y0: 0, x1: 1, y1: 1 };
  const oben = Math.max(0, r.y0 - 0.02), unten = Math.min(1, r.y1 + 0.02);
  const links = Math.max(0, r.x0 - 0.02), rechts = Math.min(1, r.x1 + 0.02);
  const hz = (unten - oben) / teile, bz = (rechts - links) / spalten;
  const doc = await PDFDocument.create();
  const namen = [];
  for (let t = 0; t < teile; t++) {
    for (let c = 0; c < spalten; c++) {
      const [seite] = await doc.copyPages(src, [nr - 1]);
      const { w, h, cm } = sichtbar(seite);
      // Überlappung, damit keine Zeile genau an der Schnittkante nur halb zu sehen ist
      const fy0 = Math.max(0, oben + t * hz - hz * 0.12), fy1 = Math.min(1, oben + (t + 1) * hz + hz * 0.12);
      const fx0 = spalten > 1 ? Math.max(0, links + c * bz - bz * 0.08) : 0;
      const fx1 = spalten > 1 ? Math.min(1, links + (c + 1) * bz + bz * 0.08) : 1;
      const a = anwenden(cm, [fx0 * w, (1 - fy1) * h]);
      const b = anwenden(cm, [fx1 * w, (1 - fy0) * h]);
      seite.setCropBox(Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]));
      doc.addPage(seite);
      namen.push(spalten > 1 ? `${stamm(nr)}_teil${t + 1}_${c + 1}.png` : `${stamm(nr)}_teil${t + 1}.png`);
    }
  }
  const dir = join(ordner, "lupe");
  mkdirSync(dir, { recursive: true });
  const tmp = join(dir, ".lupe.pdf");
  writeFileSync(tmp, await doc.save());
  await werkzeug("mutool", ["draw", "-q", "-r", "600", "-w", String(maxKante), "-h", String(maxKante), "-o", join(dir, ".lupe_%d.png"), tmp]);
  rmSync(tmp);
  return namen.map((n, i) => {
    renameSync(join(dir, `.lupe_${i + 1}.png`), join(dir, n));
    return join(dir, n);
  });
}

// ---------------------------------------------------------------------------------------------
// zusammenbauen

/**
 * Wo jede Zeile der Transkription auf der Seite liegt (Bruchteile, y von oben). Am genauesten
 * sind Tesseracts Zeilen, dann die Zeilenbänder aus dem Bild; nur wenn ihre Zahl zur
 * Transkription passt. Sonst gleichmäßig über den beschriebenen Bereich verteilt: dann findet
 * die Suche die Seite und ungefähr die Stelle, nicht die genaue Zeile.
 */
export function zeilenRahmen(seite, n) {
  if (seite.tesseract?.zeilen?.length === n) return { quelle: "tesseract", rahmen: seite.tesseract.zeilen };
  if (seite.zeilen?.length === n) return { quelle: "bild", rahmen: seite.zeilen };
  const r = seite.rahmen ?? { x0: 0.08, y0: 0.08, x1: 0.92, y1: 0.92 };
  const hz = (r.y1 - r.y0) / n;
  return {
    quelle: "verteilt",
    rahmen: Array.from({ length: n }, (_, i) => ({ x0: r.x0, x1: r.x1, y0: r.y0 + i * hz, y1: r.y0 + (i + 1) * hz })),
  };
}

/** Zeilen, die Markdown als Überschrift, Zitat oder Liste läse („1. Januar“), werden maskiert. */
export function markdownZeile(z) {
  return z
    .replace(/^(\s*)([#>*+-]|=+$)/, (_, sp, m) => `${sp}\\${m}`)
    .replace(/^(\s*\d+)([.)])(\s|$)/, (_, n, p, r) => `${n}\\${p}${r}`);
}

/** Textebene einer Seite: unsichtbar (Render-Modus 3), eine Zeile je Zeile der Transkription. */
function textebene(doc, seite, font, fontKey, zeilen, rahmen) {
  const { w, h, cm } = sichtbar(seite);
  const ops = [pushGraphicsState(), concatTransformationMatrix(...cm), beginText(), setTextRenderingMode(TextRenderingMode.Invisible)];
  zeilen.forEach((z, i) => {
    const r = rahmen[i];
    const hoehe = Math.max(1, (r.y1 - r.y0) * h);
    const groesse = Math.max(2, Math.min(hoehe * 0.8, 72));
    const breite = Math.max(1, (r.x1 - r.x0) * w);
    const natuerlich = font.widthOfTextAtSize(z, groesse) || 1;
    const quetschen = Math.max(5, Math.min(1000, (breite / natuerlich) * 100));
    ops.push(
      setFontAndSize(fontKey, groesse),
      setCharacterSqueeze(quetschen),
      setTextMatrix(1, 0, 0, 1, r.x0 * w, (1 - r.y1) * h + hoehe * 0.22),
      showText(font.encodeText(z)),
    );
  });
  ops.push(endText(), popGraphicsState());
  seite.pushOperators(...ops);
}

const normal = (s) => s.normalize("NFC").replace(/\s+/g, "");

/** @param {{ ausgabe?: string, titel?: string, ueberschreiben?: boolean, unvollstaendig?: boolean }} [optionen] */
export async function zusammenbauen(ordner, optionen = {}) {
  let { ausgabe, titel, ueberschreiben = false, unvollstaendig = false } = optionen;
  const plan = aktualisiere(ordner, ladePlan(ordner));
  speicherePlan(ordner, plan);
  const offen = plan.seiten.filter((s) => s.status === "offen").map((s) => s.nr);
  if (offen.length && !unvollstaendig) {
    throw new Fehler(`Noch nicht transkribiert: Seite ${offen.join(", ")}. Erst fertig machen oder --unvollstaendig angeben.`);
  }
  titel ??= basename(plan.quellen[0].name, extname(plan.quellen[0].name));
  ausgabe ??= join(ordner, "ergebnis", titel.replace(/[^\p{L}\p{N}._-]+/gu, "_"));
  const pfade = { pdf: `${ausgabe}.pdf`, txt: `${ausgabe}.txt`, md: `${ausgabe}.md` };
  if (!ueberschreiben) for (const p of Object.values(pfade)) if (existsSync(p)) throw new Fehler(`${p} gibt es schon. Anderen Namen wählen oder --ueberschreiben angeben.`);
  mkdirSync(resolve(ausgabe, ".."), { recursive: true });

  const doc = await PDFDocument.load(readFileSync(join(ordner, "quelle.pdf")));
  doc.registerFontkit(fontkit);
  const font = await doc.embedFont(readFileSync(FONT), { subset: false });
  const zeichen = new Set(font.getCharacterSet());
  const fehlendeZeichen = new Set();
  const lagen = { tesseract: 0, bild: 0, verteilt: 0 };
  const erwartet = [];
  const txt = [];
  const md = [`# ${titel}`, "", LEGENDE, ""];

  for (const s of plan.seiten) {
    const seite = doc.getPage(s.nr - 1);
    const herkunft = s.quellseite ? `${s.quelle}, S. ${s.quellseite}` : s.quelle;
    const pfad = join(ordner, s.text);
    const roh = s.status === "offen" || s.status === "leer" ? null : readFileSync(pfad, "utf8").normalize("NFC");
    txt.push(`=== Seite ${s.nr} (${herkunft}) ===`);
    md.push(`## Seite ${s.nr}`, "", `*${herkunft}*`, "");
    if (roh === null) {
      const marke = s.status === "leer" ? "[leere Seite]" : "[noch nicht transkribiert]";
      txt.push(marke, "");
      md.push(marke, "");
      erwartet.push("");
      continue;
    }
    const zeilen = roh.replace(/\r\n?/g, "\n").split("\n").map((z) => z.replace(/\s+$/, ""));
    while (zeilen.length && !zeilen.at(-1)) zeilen.pop();
    while (zeilen.length && !zeilen[0]) zeilen.shift();
    txt.push(...zeilen, "");
    md.push(...zeilen.map((z) => (z ? `${markdownZeile(z)}  ` : "")), "");

    const ebene = zeilen.filter((z) => z.trim()).map((z) => [...z].map((c) => {
      if (zeichen.has(c.codePointAt(0)) || /\s/.test(c)) return c;
      fehlendeZeichen.add(c);
      return "?";
    }).join(""));
    erwartet.push(ebene.join(""));
    if (!ebene.length) continue;
    const { quelle, rahmen } = zeilenRahmen(s, ebene.length);
    lagen[quelle]++;
    textebene(doc, seite, font, seite.node.newFontDictionary("OCR", font.ref), ebene, rahmen);
  }

  doc.setTitle(titel, { showInWindowTitleBar: true });
  doc.setSubject("Transkription; Lesetext ist ein Vorschlag und muss am Original geprüft werden");
  doc.setCreator("handschrift-ocr");
  doc.setProducer("pdf-lib (rahlwes, lokaler Skill)");
  doc.setModificationDate(new Date());
  doc.catalog.set(PDFName.of("Lang"), PDFString.of("de"));
  const bytes = await doc.save();

  // Selbstprüfung: was ein Viewer als Text herausliest, muss die Transkription sein.
  const gelesen = (await extractText(new Uint8Array(bytes), { mergePages: false })).text;
  // Enthalten statt gleich: eine digital erstellte Vorlage bringt ihren eigenen Text mit.
  const abweichend = erwartet.map((e, i) => (normal(gelesen[i] ?? "").includes(normal(e)) ? null : i + 1)).filter(Boolean);

  const groessePdf = schreibe(pfade.pdf, bytes, { ueberschreiben });
  schreibe(pfade.txt, `${txt.join("\n")}\n`, { ueberschreiben });
  schreibe(pfade.md, `${md.join("\n")}\n`, { ueberschreiben });
  return { pfade, groessePdf, seiten: plan.seitenzahl, offen, lagen, abweichend, fehlendeZeichen: [...fehlendeZeichen] };
}

export const LEGENDE =
  "> Transkription als Lesevorschlag, am Original zu prüfen. `[?]` nach einem Wort: unsicher gelesen; " +
  "`[unleserlich]`: nicht lesbar; `[..]`: ausgelassen. Zeilenumbrüche und Schreibweise wie im Original.";

export function quellenAusArgs(args, parseEingabe) {
  return args.map((a) => {
    const { pfad, seiten } = parseEingabe(a);
    return { name: basename(pfad), bytes: readFileSync(pfad), seiten };
  });
}
