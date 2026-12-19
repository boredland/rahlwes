// PDF-Werkzeuge für die lokalen Skills: zusammenführen, teilen, drehen, entfernen.
// Auch `handschrift-ocr` baut damit seine Quell-PDF. Alle Eingaben sind fremde Dateien:
// Sie werden nur gelesen und als Daten geparst, nie ausgeführt, und Hilfsprogramme
// bekommen ihre Pfade als einzelne Argumente, nie über eine Shell.

import { execFile } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { promisify } from "node:util";
import { PDFDocument, PDFName, PDFNumber, PDFHexString, PDFDict, degrees } from "pdf-lib";

const run = promisify(execFile);

export class Fehler extends Error {}

/** Das Paket, das ein Hilfsprogramm mitbringt, für die Meldung, wenn es fehlt. */
const PAKET = { qpdf: "qpdf", mutool: "mupdf", tesseract: "tesseract", pdftotext: "poppler" };

/** Ruft ein Hilfsprogramm ohne Shell auf. Fehlt es, sagt die Meldung, wie man es bekommt. */
export async function werkzeug(name, args, { timeout = 120_000, maxBuffer = 64 << 20 } = {}) {
  try {
    return await run(name, args, { timeout, maxBuffer, encoding: "utf8" });
  } catch (e) {
    if (e.code === "ENOENT") {
      throw new Fehler(`${name} ist nicht installiert. Bereitstellen mit: mise use -g conda:${PAKET[name] ?? name}`);
    }
    throw e;
  }
}

export async function hat(name) {
  try {
    await run(name, name === "tesseract" || name === "qpdf" ? ["--version"] : ["-v"], { timeout: 10_000 });
    return true;
  } catch (e) {
    return e.code !== "ENOENT";
  }
}

/** Dateityp nach den ersten Bytes, nicht nach der Endung: Endungen aus Telegram lügen oft. */
export function dateityp(bytes) {
  const b = bytes.subarray(0, 8);
  const head = Buffer.from(bytes.subarray(0, 1024)).toString("latin1");
  if (head.includes("%PDF-")) return "pdf";
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpg";
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "png";
  if ((b[0] === 0x49 && b[1] === 0x49 && b[2] === 0x2a && b[3] === 0) || (b[0] === 0x4d && b[1] === 0x4d && b[2] === 0 && b[3] === 0x2a)) return "tiff";
  return null;
}

/**
 * `datei.pdf:1-3,7` → Pfad und Seitenangabe. Ein Pfad, den es genau so gibt, gewinnt, damit
 * ein Doppelpunkt im Dateinamen nicht als Seitenangabe gelesen wird.
 */
export function parseEingabe(arg) {
  if (existsSync(arg)) return { pfad: arg, seiten: null };
  const m = /^(.*):([0-9,\s-]+)$/.exec(arg);
  if (m && existsSync(m[1])) return { pfad: m[1], seiten: m[2] };
  throw new Fehler(`Datei nicht gefunden: ${arg}`);
}

/** „1-3,7,9-“ → 0-basierte Indizes in der angegebenen Reihenfolge. */
export function parseSeiten(spec, anzahl) {
  const out = [];
  for (const teil of spec.split(",").map((s) => s.trim()).filter(Boolean)) {
    const m = /^(\d+)(?:\s*-\s*(\d*))?$/.exec(teil);
    if (!m) throw new Fehler(`Seitenangabe nicht verstanden: „${teil}“ (erlaubt: 3, 1-4, 7-)`);
    const von = Number(m[1]);
    const bis = m[2] === undefined ? von : m[2] === "" ? anzahl : Number(m[2]);
    if (von < 1 || bis > anzahl || von > bis) {
      throw new Fehler(`Seiten „${teil}“ gibt es nicht: das Dokument hat ${anzahl} Seite${anzahl === 1 ? "" : "n"}`);
    }
    for (let i = von; i <= bis; i++) out.push(i - 1);
  }
  if (!out.length) throw new Fehler("Leere Seitenangabe");
  return out;
}

/**
 * Lädt eine PDF. Verschlüsselt mit Passwort: klare Absage. Verschlüsselt ohne Passwort (nur
 * Rechte-Sperren) oder defekt: qpdf schreibt eine entschlüsselte bzw. reparierte Kopie, und die
 * Meldung sagt, dass das passiert ist.
 */
export async function ladePdf(bytes, name) {
  const hinweise = [];
  const versuch = async (b) => {
    const doc = await PDFDocument.load(b, { updateMetadata: false, throwOnInvalidObject: true });
    if (doc.getPageCount() < 1) throw new Error("keine Seiten");
    return doc;
  };
  // pdf-lib stolpert über verschlüsselte Objekte, bevor es die Verschlüsselung meldet; der
  // Trailer verrät sie vorher.
  const verschluesselt = /\/Encrypt\s*\d+\s+\d+\s+R/.test(Buffer.from(bytes).toString("latin1"));
  try {
    if (verschluesselt) throw new Error("verschlüsselt");
    return { doc: await versuch(bytes), hinweise };
  } catch (e) {
    if (!(await hat("qpdf"))) {
      throw new Fehler(verschluesselt
        ? `${name} ist verschlüsselt. Ohne qpdf (mise use -g conda:qpdf) kann ich nicht prüfen, ob ein Passwort nötig ist.`
        : `${name} ist beschädigt oder keine gültige PDF (${kurz(e)}). qpdf zum Reparieren fehlt: mise use -g conda:qpdf`);
    }
    const tmp = mkdtempSync(join(tmpdir(), "pdf-"));
    try {
      const ein = join(tmp, "ein.pdf");
      const aus = join(tmp, "aus.pdf");
      writeFileSync(ein, bytes);
      if (verschluesselt) {
        const info = await run("qpdf", ["--requires-password", ein]).then(() => 0, (x) => x.code);
        // qpdf --requires-password: 0 = Passwort nötig, 2 = nicht verschlüsselt, 3 = ohne Passwort lesbar
        if (info === 0) throw new Fehler(`${name} ist mit einem Passwort geschützt. Bitte eine ungeschützte Fassung besorgen oder das Passwort beim Absender erfragen.`);
      }
      const r = await run("qpdf", ["--decrypt", ein, aus]).then(() => 0, (x) => x.code);
      // 3 = mit Warnungen geschrieben, also repariert
      if (r !== 0 && r !== 3) throw new Fehler(`${name} ist beschädigt und ließ sich nicht reparieren (${kurz(e)}).`);
      const doc = await versuch(readFileSync(aus)).catch((x) => {
        throw new Fehler(`${name} ist beschädigt und ließ sich nicht reparieren (${kurz(x)}).`);
      });
      hinweise.push(verschluesselt
        ? `${name}: war ohne Passwort verschlüsselt (nur Rechte-Sperren), entschlüsselt übernommen.`
        : `${name}: war beschädigt, von qpdf repariert übernommen. Bitte Seiten durchsehen.`);
      return { doc, hinweise };
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  }
}

const kurz = (e) => String(e?.message ?? e).split("\n")[0].slice(0, 160);

/** A4 in Punkt. Bildseiten passen in A4, damit ein Handyfoto mit 72 dpi keine Meter groß wird. */
const A4 = [595.28, 841.89];

export function bildSeitenGroesse(w, h) {
  const [kurzS, langS] = A4;
  const [bw, bh] = w > h ? [langS, kurzS] : [kurzS, langS];
  const f = Math.min(bw / w, bh / h);
  return [w * f, h * f];
}

/**
 * Hängt Bildseiten an. JPEG und PNG werden unverändert eingebettet, TIFF (auch mehrseitig)
 * wandelt mutool verlustfrei in eine PDF, deren Seiten dann auf A4-Maß gebracht werden.
 */
export async function bildSeitenAnhaengen(ziel, bytes, typ, name) {
  if (typ === "jpg" || typ === "png") {
    let bild;
    try {
      bild = typ === "jpg" ? await ziel.embedJpg(bytes) : await ziel.embedPng(bytes);
    } catch (e) {
      throw new Fehler(`${name} ist kein lesbares ${typ.toUpperCase()}-Bild (${kurz(e)}).`);
    }
    const [w, h] = bildSeitenGroesse(bild.width, bild.height);
    const seite = ziel.addPage([w, h]);
    seite.drawImage(bild, { x: 0, y: 0, width: w, height: h });
    return 1;
  }
  if (typ === "tiff") {
    const tmp = mkdtempSync(join(tmpdir(), "tiff-"));
    try {
      const ein = join(tmp, "bild.tiff");
      const aus = join(tmp, "bild.pdf");
      writeFileSync(ein, bytes);
      await werkzeug("mutool", ["convert", "-o", aus, ein]).catch((e) => {
        throw e instanceof Fehler ? e : new Fehler(`${name}: TIFF nicht lesbar (${kurz(e)}).`);
      });
      const quelle = await PDFDocument.load(readFileSync(aus));
      const seiten = await ziel.copyPages(quelle, quelle.getPageIndices());
      for (const s of seiten) {
        const { width, height } = s.getSize();
        const [w, h] = bildSeitenGroesse(width, height);
        s.scale(w / width, h / height);
        ziel.addPage(s);
      }
      return seiten.length;
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  }
  throw new Fehler(`${name}: Dateityp nicht unterstützt (PDF, JPG, PNG, TIFF gehen).`);
}

/**
 * Führt Eingaben in der angegebenen Reihenfolge zusammen.
 * eingaben: [{ name, bytes, seiten?: "1-3,7" }]. Ergebnis: { doc, lesezeichen, hinweise }.
 * @param {{ name: string, bytes: Uint8Array, seiten?: string | null }[]} eingaben
 * @param {{ titel?: string, lesezeichen?: boolean }} [optionen]
 */
export async function zusammenfuehren(eingaben, { titel, lesezeichen = true } = {}) {
  const ziel = await PDFDocument.create();
  const marken = [];
  const hinweise = [];
  for (const e of eingaben) {
    const typ = dateityp(e.bytes);
    const start = ziel.getPageCount();
    if (typ === "pdf") {
      const { doc, hinweise: h } = await ladePdf(e.bytes, e.name);
      hinweise.push(...h);
      const idx = e.seiten ? parseSeiten(e.seiten, doc.getPageCount()) : doc.getPageIndices();
      for (const s of await ziel.copyPages(doc, idx)) ziel.addPage(s);
    } else if (typ) {
      if (e.seiten) throw new Fehler(`${e.name}: Seitenangaben gibt es nur bei PDFs.`);
      await bildSeitenAnhaengen(ziel, e.bytes, typ, e.name);
    } else {
      throw new Fehler(`${e.name}: weder PDF noch Bild (JPG, PNG, TIFF). Ist die Datei vollständig?`);
    }
    marken.push({ titel: e.name, seite: start });
  }
  if (lesezeichen) setzeLesezeichen(ziel, marken);
  setzeMetadaten(ziel, titel);
  return { doc: ziel, lesezeichen: lesezeichen ? marken : [], hinweise };
}

export function setzeMetadaten(doc, titel) {
  if (titel) doc.setTitle(titel, { showInWindowTitleBar: true });
  doc.setProducer("pdf-lib (rahlwes, lokaler Skill)");
  doc.setCreator("pdf-zusammenfuehren");
  doc.setCreationDate(new Date());
  doc.setModificationDate(new Date());
}

/** Eine flache Gliederung: ein Lesezeichen je Quelldatei, Ziel ist ihre erste Seite. */
export function setzeLesezeichen(doc, marken) {
  if (!marken.length) return;
  const ctx = doc.context;
  const seiten = doc.getPages();
  const wurzelRef = ctx.nextRef();
  const refs = marken.map(() => ctx.nextRef());
  marken.forEach((m, i) => {
    const eintrag = ctx.obj({});
    eintrag.set(PDFName.of("Title"), PDFHexString.fromText(m.titel));
    eintrag.set(PDFName.of("Parent"), wurzelRef);
    eintrag.set(PDFName.of("Dest"), ctx.obj([seiten[m.seite].ref, PDFName.of("Fit")]));
    if (i > 0) eintrag.set(PDFName.of("Prev"), refs[i - 1]);
    if (i < marken.length - 1) eintrag.set(PDFName.of("Next"), refs[i + 1]);
    ctx.assign(refs[i], eintrag);
  });
  const wurzel = ctx.obj({ Type: "Outlines" });
  wurzel.set(PDFName.of("First"), refs[0]);
  wurzel.set(PDFName.of("Last"), refs.at(-1));
  wurzel.set(PDFName.of("Count"), PDFNumber.of(marken.length));
  ctx.assign(wurzelRef, wurzel);
  doc.catalog.set(PDFName.of("Outlines"), wurzelRef);
  doc.catalog.set(PDFName.of("PageMode"), PDFName.of("UseOutlines"));
}

/** Liest die Gliederung zurück (für Tests und `info`). */
export function leseLesezeichen(doc) {
  const out = [];
  const wurzel = doc.catalog.lookupMaybe(PDFName.of("Outlines"), PDFDict);
  const seitenRefs = doc.getPages().map((p) => p.ref.toString());
  let e = wurzel?.lookupMaybe(PDFName.of("First"), PDFDict);
  while (e) {
    const dest = e.lookup(PDFName.of("Dest"));
    out.push({ titel: e.lookup(PDFName.of("Title")).decodeText(), seite: seitenRefs.indexOf(dest?.get(0)?.toString()) + 1 });
    e = e.lookupMaybe(PDFName.of("Next"), PDFDict);
  }
  return out;
}

/** Neue PDF aus ausgewählten Seiten einer anderen, in der angegebenen Reihenfolge. */
export async function auswahl(doc, indizes, titel) {
  const neu = await PDFDocument.create();
  for (const s of await neu.copyPages(doc, indizes)) neu.addPage(s);
  setzeMetadaten(neu, titel ?? doc.getTitle());
  return neu;
}

/**
 * Teilt nach Bereichen („1-3,4-9“ ergibt zwei Dateien) oder in Stücke zu je N Seiten.
 * @param {{ je?: string | number, bereiche?: string }} optionen
 */
export async function teilen(doc, optionen) {
  const { je, bereiche } = optionen;
  const n = doc.getPageCount();
  let gruppen;
  if (bereiche) gruppen = bereiche.split(",").map((b) => parseSeiten(b, n));
  else {
    const k = Number(je ?? 1);
    if (!Number.isInteger(k) || k < 1) throw new Fehler("--je braucht eine ganze Zahl ab 1");
    gruppen = [];
    for (let i = 0; i < n; i += k) gruppen.push(Array.from({ length: Math.min(k, n - i) }, (_, j) => i + j));
  }
  return Promise.all(gruppen.map(async (g) => ({ von: g[0] + 1, bis: g.at(-1) + 1, doc: await auswahl(doc, g) })));
}

export function drehen(doc, indizes, grad) {
  if (![90, 180, 270, -90].includes(grad)) throw new Fehler("--grad muss 90, 180, 270 oder -90 sein");
  for (const i of indizes) {
    const s = doc.getPage(i);
    s.setRotation(degrees((((s.getRotation().angle + grad) % 360) + 360) % 360));
  }
  setzeMetadaten(doc, doc.getTitle());
  return doc;
}

export async function entfernen(doc, indizes) {
  const weg = new Set(indizes);
  const bleiben = doc.getPageIndices().filter((i) => !weg.has(i));
  if (!bleiben.length) throw new Fehler("Das würde alle Seiten entfernen.");
  return auswahl(doc, bleiben);
}

/**
 * Schreibt nie über eine bestehende Datei, außer mit `ueberschreiben`. Erst in eine
 * Nachbardatei, dann umbenennen: ein Abbruch hinterlässt keine halbe PDF unter dem Zielnamen.
 */
export function schreibe(pfad, bytes, { ueberschreiben = false } = {}) {
  if (existsSync(pfad) && !ueberschreiben) {
    throw new Fehler(`${pfad} gibt es schon. Anderen Namen wählen oder --ueberschreiben angeben.`);
  }
  const tmp = join(dirname(pfad), `.${basename(pfad)}.${process.pid}.tmp`);
  writeFileSync(tmp, bytes, { flag: "wx" });
  renameSync(tmp, pfad);
  return statSync(pfad).size;
}

export function groesse(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1).replace(".", ",")} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1).replace(".", ",")} MB`;
}
