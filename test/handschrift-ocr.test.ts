import { describe, expect, it } from "vitest";
import { execFile, execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { inflateSync } from "node:zlib";
import { PDFDocument, StandardFonts, degrees } from "pdf-lib";
import { extractText } from "unpdf";
import * as o from "../.claude/skills/handschrift-ocr/lib.mjs";
import { hat, png } from "./pdf-helfer";

/**
 * The `handschrift-ocr` skill without the network and without real documents: the pages are
 * drawn here (typed lines, a blank page, a page turned with /Rotate), the transcriptions are
 * written as the agent would write them. Steps that need mutool or tesseract skip where those
 * are missing (CI); the text layer itself needs neither.
 */
const run = promisify(execFile);
const script = fileURLToPath(new URL("../.claude/skills/handschrift-ocr/ocr.mjs", import.meta.url));
const tmp = () => mkdtempSync(join(tmpdir(), "ocr-test-"));
const seitenText = async (pfad: string) => (await extractText(new Uint8Array(readFileSync(pfad)), { mergePages: false })).text as string[];

const BRIEF = ["Frankfurt a. M., den 12. März 1938", "Betr.: Nachlaß des Herrn Max Müller", "Größe der Wohnung: 4 Zimmer", "Straße: Börnestraße 17"];

/** A scan-like PDF: each page is only a picture, no text of its own. */
async function scanPdf(seiten: number): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  for (let i = 0; i < seiten; i++) {
    const bild = await doc.embedPng(png(200, 280, (x, y) => (y > 40 && y < 50 && x > 20 && x < 180 ? 20 : 250)));
    doc.addPage([595, 842]).drawImage(bild, { x: 0, y: 0, width: 595, height: 842 });
  }
  return doc.save();
}

describe("marks", () => {
  it("counts uncertain and illegible readings against the words", () => {
    const z = o.zaehle("Max Müller[?] wohnte in [unleserlich] bei [..] Frankfurt");
    expect(z).toMatchObject({ fragezeichen: 1, unleserlich: 1, auslassungen: 1, woerter: 6 });
    expect(z.anteil).toBeCloseTo(2 / 7, 3);
    expect(o.zaehle("").anteil).toBe(0);
  });

  it("flags a preamble, a code block and marks outside the conventions", () => {
    expect(o.auffaelligkeiten("Hier ist die Transkription:\nText")).toHaveLength(1);
    expect(o.auffaelligkeiten("```\nText\n```")).toHaveLength(1);
    expect(o.auffaelligkeiten("Text [vermutlich Müller]")).toHaveLength(1);
    expect(o.auffaelligkeiten("Max Müller[?] [unleserlich] [..] [Stempel: Amtsgericht] [Unterschrift]")).toEqual([]);
  });

  it("escapes lines that Markdown would turn into headings or lists", () => {
    expect(o.markdownZeile("# 3")).toBe("\\# 3");
    expect(o.markdownZeile("- Abschrift -")).toBe("\\- Abschrift -");
    expect(o.markdownZeile("1. Januar 1938")).toBe("1\\. Januar 1938");
    expect(o.markdownZeile("Frankfurt")).toBe("Frankfurt");
  });
});

/** A grey page with dark bars where lines of text would be. */
function pgm(w: number, h: number, zeilen: [number, number][], rauschen = 0) {
  const px = new Uint8Array(w * h).fill(235);
  for (const [a, b] of zeilen) for (let y = a; y < b; y++) for (let x = 100; x < 800; x++) if ((x >> 2) % 2) px[y * w + x] = 30;
  for (let i = 0; i < rauschen; i++) px[(i * 7919) % (w * h)] = 0;
  const kopf = Buffer.from(`P5\n# test\n${w} ${h}\n255\n`, "latin1");
  return Buffer.concat([kopf, Buffer.from(px)]);
}

describe("page analysis", () => {
  it("finds lines of text and their extent", () => {
    const a = o.analysiere(o.lesePgm(pgm(1000, 1400, [[200, 230], [280, 310], [360, 390]])));
    expect(a.zeilen).toHaveLength(3);
    expect(a.zeilen[0].y0).toBeCloseTo(200 / 1400, 2);
    expect(a.zeilen[0].x0).toBeCloseTo(0.1, 2);
    expect(a.zeilen[0].x1).toBeCloseTo(0.8, 2);
    expect(a.tinte).toBeGreaterThan(0.002);
  });

  it("calls a page with scanner dust blank, one with a single line not", () => {
    expect(o.analysiere(o.lesePgm(pgm(1000, 1400, [], 300))).tinte).toBeLessThan(0.002);
    expect(o.analysiere(o.lesePgm(pgm(1000, 1400, [[600, 625]]))).tinte).toBeGreaterThan(0.002);
  });

  it("ignores a dark scanner edge", () => {
    const buf = pgm(1000, 1400, []);
    const { px, w, h } = o.lesePgm(buf);
    for (let y = 0; y < h; y++) for (let x = 0; x < 30; x++) px[y * w + x] = 0;
    expect(o.analysiere({ px, w, h }).tinte).toBe(0);
  });
});

describe("tesseract output", () => {
  it("groups words into lines with boxes and a confidence weighted by length", () => {
    const tsv = [
      "level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext",
      "1\t1\t0\t0\t0\t0\t0\t0\t1000\t2000\t-1\t",
      "4\t1\t1\t1\t1\t0\t100\t200\t500\t40\t-1\t",
      "5\t1\t1\t1\t1\t1\t100\t200\t200\t40\t96\tFrankfurt",
      "5\t1\t1\t1\t1\t2\t320\t200\t280\t40\t90\tMärz",
      "5\t1\t1\t1\t2\t1\t100\t300\t100\t40\t30\tx",
    ].join("\n");
    const t = o.leseTsv(tsv);
    expect(t.text).toBe("Frankfurt März\nx");
    expect(t.zeilen[0]).toEqual({ x0: 0.1, y0: 0.1, x1: 0.6, y1: 0.12 });
    expect(t.konfidenz).toBe(Math.round((96 * 9 + 90 * 4 + 30) / 14));
  });
});

describe("line placement", () => {
  const seite = {
    tesseract: { zeilen: [{ x0: 0.1, y0: 0.1, x1: 0.9, y1: 0.12 }, { x0: 0.1, y0: 0.2, x1: 0.9, y1: 0.22 }] },
    zeilen: [{ x0: 0.1, y0: 0.1, x1: 0.9, y1: 0.12 }],
    rahmen: { x0: 0.1, y0: 0.1, x1: 0.9, y1: 0.5 },
  };
  it("prefers tesseract, then the image, then spreads evenly", () => {
    expect(o.zeilenRahmen(seite, 2).quelle).toBe("tesseract");
    expect(o.zeilenRahmen(seite, 1).quelle).toBe("bild");
    const v = o.zeilenRahmen(seite, 4);
    expect(v.quelle).toBe("verteilt");
    expect(v.rahmen[3].y1).toBeCloseTo(0.5, 6);
  });

  it("maps the visible page into user space for every rotation", async () => {
    const doc = await PDFDocument.create();
    for (const r of [0, 90, 180, 270]) {
      const p = doc.addPage([600, 800]);
      p.setCropBox(10, 20, 500, 700);
      p.setRotation(degrees(r));
      const { w, h, cm } = o.sichtbar(p);
      const [a, b, c, d, e, f] = cm;
      const nach = (vx: number, vy: number) => [a * vx + c * vy + e, b * vx + d * vy + f].map((v) => Math.round(v));
      // the visible top-left corner, for each way the page is turned
      const obenLinks = { 0: [10, 720], 90: [10, 20], 180: [510, 20], 270: [510, 720] }[r];
      expect(nach(0, h)).toEqual(obenLinks);
      expect([w, h]).toEqual(r % 180 ? [700, 500] : [500, 700]);
    }
  });
});

/** A work folder as `vorbereiten` leaves it, built by hand so no tool is needed. */
async function ordnerVonHand(texte: (string | null)[]) {
  const ordner = tmp();
  writeFileSync(join(ordner, "quelle.pdf"), await scanPdf(texte.length));
  const seiten = texte.map((t, i) => {
    const s = { nr: i + 1, bild: `${o.stamm(i + 1)}.png`, text: `${o.stamm(i + 1)}.txt`, quelle: "akte.pdf", quellseite: i + 1, tinte: t === null ? 0 : 0.03, leer: t === null, zeilen: [], rahmen: { x0: 0.1, y0: 0.1, x1: 0.9, y1: 0.6 }, status: "offen" };
    if (t) writeFileSync(join(ordner, s.text), t);
    return s;
  });
  o.speicherePlan(ordner, { version: 1, schrift: "kurrent", schriftText: "", quellen: [{ name: "akte.pdf" }], seitenzahl: texte.length, leerseitenBilder: [], leerseitenGesehen: true, seiten });
  return ordner;
}

describe("searchable PDF", () => {
  it("puts an invisible text layer with umlauts, ß and long s under the pictures", async () => {
    const ordner = await ordnerVonHand([`${BRIEF.join("\n")}\n`, null, "Wieſe bei Höchſt[?]\n[unleserlich] Ehefrau\n"]);
    const r = await o.zusammenbauen(ordner, { titel: "Akte Müller" });
    expect(r.abweichend).toEqual([]);
    expect(r.fehlendeZeichen).toEqual([]);
    const t = await seitenText(r.pfade.pdf);
    for (const z of BRIEF) expect(t[0].replace(/\s+/g, " ")).toContain(z);
    expect(t[1].trim()).toBe("");
    expect(t[2]).toContain("Wieſe bei Höchſt[?]");

    const doc = await PDFDocument.load(readFileSync(r.pfade.pdf));
    expect(doc.getTitle()).toBe("Akte Müller");
    expect(doc.getPageCount()).toBe(3);
    // invisible: rendering mode 3, so the picture is all a reader sees
    const roh = readFileSync(r.pfade.pdf).toString("latin1");
    const stroeme = [...roh.matchAll(/stream\r?\n([\s\S]*?)endstream/g)].map((m) => {
      try {
        return inflateSync(Buffer.from(m[1], "latin1")).toString("latin1");
      } catch {
        return "";
      }
    });
    expect(stroeme.some((t) => /\b3 Tr\b/.test(t) && /\bTz\b/.test(t))).toBe(true);

    const txt = readFileSync(r.pfade.txt, "utf8");
    expect(txt).toContain("=== Seite 2 (akte.pdf, S. 2) ===\n[leere Seite]");
    expect(txt).toContain("Straße: Börnestraße 17");
    const md = readFileSync(r.pfade.md, "utf8");
    expect(md).toContain("## Seite 3");
    expect(md).toContain("Wieſe bei Höchſt[?]  \n[unleserlich] Ehefrau  ");
  });

  it("refuses to build while pages are missing, unless asked, and never overwrites", async () => {
    const ordner = await ordnerVonHand(["eins", ""]);
    await expect(o.zusammenbauen(ordner, {})).rejects.toThrow(/Seite 2/);
    const r = await o.zusammenbauen(ordner, { unvollstaendig: true });
    expect(r.offen).toEqual([2]);
    expect(readFileSync(r.pfade.txt, "utf8")).toContain("[noch nicht transkribiert]");
    await expect(o.zusammenbauen(ordner, { unvollstaendig: true })).rejects.toThrow(/gibt es schon/);
  });

  it("keeps track of progress from the files and forgets a check when the text changes", async () => {
    const ordner = await ordnerVonHand(["eins", null, ""]);
    const plan = o.aktualisiere(ordner, o.ladePlan(ordner));
    expect(plan.seiten.map((s: { status: string }) => s.status)).toEqual(["transkribiert", "leer", "offen"]);
    expect(o.naechste(plan, 3).map((s: { nr: number }) => s.nr)).toEqual([3]);
    await run("node", [script, "markieren", ordner, "1", "geprueft"]);
    expect(o.aktualisiere(ordner, o.ladePlan(ordner)).seiten[0].status).toBe("geprüft");
    await new Promise((res) => setTimeout(res, 20));
    writeFileSync(join(ordner, o.stamm(1) + ".txt"), "eins, korrigiert");
    expect(o.aktualisiere(ordner, o.ladePlan(ordner)).seiten[0].status).toBe("transkribiert");
  });
});

describe.skipIf(!hat("mutool"))("prepare and build from scans", () => {
  it("splits pages, spots the blank one, and places lines where the picture has them", async () => {
    const d = tmp();
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Courier);
    const p1 = doc.addPage([595, 842]);
    BRIEF.forEach((z, i) => p1.drawText(z, { x: 60, y: 760 - i * 40, size: 18, font }));
    doc.addPage([595, 842]);
    const p3 = doc.addPage([595, 842]);
    p3.setRotation(degrees(90));
    // under /Rotate 90 the page shows turned clockwise; text drawn turned the other way reads upright
    ["Seite drei, quer", "Übergabe an Frau Käthe Weiß"].forEach((z, i) => p3.drawText(z, { x: 100 + i * 40, y: 100, size: 18, font, rotate: degrees(90) }));
    writeFileSync(join(d, "vorlage.pdf"), await doc.save());
    // as a scanner would deliver it: pictures only
    execFileSync("mutool", ["draw", "-q", "-r", "120", "-o", join(d, "scan_%d.png"), join(d, "vorlage.pdf")]);
    const ordner = join(d, "arbeit");
    const plan = await o.vorbereiten(
      [1, 2, 3].map((i) => ({ name: `scan_${i}.png`, bytes: readFileSync(join(d, `scan_${i}.png`)) })),
      { ordner, schrift: "maschine", mitTesseract: false },
    );
    expect(plan.seitenzahl).toBe(3);
    expect(plan.seiten.map((s: { leer: boolean }) => s.leer)).toEqual([false, true, false]);
    expect(plan.seiten[0].zeilen).toHaveLength(4);
    expect(plan.seiten[0].vorhandenerText).toBe(0);
    expect(existsSync(join(ordner, "seite_0001.png"))).toBe(true);
    expect(existsSync(join(ordner, "leerseiten_1.png"))).toBe(true);
    await expect(o.vorbereiten([{ name: "x.png", bytes: readFileSync(join(d, "scan_1.png")) }], { ordner })).rejects.toThrow(/schon einen Arbeitsplan/);

    writeFileSync(join(ordner, "seite_0001.txt"), `${BRIEF.join("\n")}\n`);
    writeFileSync(join(ordner, "seite_0003.txt"), "Seite drei, quer\nÜbergabe an Frau Käthe Weiß\n");
    const r = await o.zusammenbauen(ordner, {});
    expect(r.abweichend).toEqual([]);
    expect(r.lagen.bild).toBe(2);

    // where a viewer finds the words: on the line in the picture, not somewhere on the page
    const stext = JSON.parse(execFileSync("mutool", ["draw", "-q", "-F", "stext.json", "-o", "-", r.pfade.pdf, "1"], { encoding: "utf8" }));
    const zeilen = stext.pages[0].blocks.flatMap((b: { lines: { text: string; bbox: { y: number; h: number } }[] }) => b.lines);
    const strasse = zeilen.find((z: { text: string }) => z.text.includes("Börnestraße"));
    const mitte = strasse.bbox.y + strasse.bbox.h / 2;
    expect(Math.abs(mitte - (842 - 760 + 3 * 40 - 6))).toBeLessThan(8);
  });

  it.skipIf(!hat("tesseract"))("reads typed pages with tesseract as a draft", async () => {
    const d = tmp();
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Courier);
    const p = doc.addPage([595, 842]);
    BRIEF.forEach((z, i) => p.drawText(z, { x: 60, y: 760 - i * 40, size: 18, font }));
    writeFileSync(join(d, "v.pdf"), await doc.save());
    execFileSync("mutool", ["draw", "-q", "-r", "150", "-o", join(d, "scan.png"), join(d, "v.pdf")]);
    const ordner = join(d, "arbeit");
    const plan = await o.vorbereiten([{ name: "scan.png", bytes: readFileSync(join(d, "scan.png")) }], { ordner, schrift: "maschine" });
    expect(plan.seiten[0].tesseract.konfidenz).toBeGreaterThan(80);
    expect(plan.seiten[0].tesseract.zeilen).toHaveLength(4);
    expect(readFileSync(join(ordner, "seite_0001.tesseract.txt"), "utf8")).toContain("Börnestraße");
  });
});
