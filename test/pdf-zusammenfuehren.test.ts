import { describe, expect, it } from "vitest";
import { execFile, execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { PDFDocument } from "pdf-lib";
import { extractText } from "unpdf";
import * as p from "../.claude/skills/pdf-zusammenfuehren/lib.mjs";
import { hat, png, textPdf, tiff } from "./pdf-helfer";

const run = promisify(execFile);
const script = fileURLToPath(new URL("../.claude/skills/pdf-zusammenfuehren/pdf.mjs", import.meta.url));
const tmp = () => mkdtempSync(join(tmpdir(), "pdf-test-"));
const texte = async (bytes: Uint8Array) => (await extractText(new Uint8Array(bytes), { mergePages: false })).text;

describe("page ranges", () => {
  it("keeps the order given and opens ranges to the end", () => {
    expect(p.parseSeiten("1-3,7", 9)).toEqual([0, 1, 2, 6]);
    expect(p.parseSeiten("5,1", 5)).toEqual([4, 0]);
    expect(p.parseSeiten("8-", 9)).toEqual([7, 8]);
  });

  it("refuses pages that do not exist, with the page count", () => {
    expect(() => p.parseSeiten("4", 3)).toThrow(/3 Seiten/);
    expect(() => p.parseSeiten("3-1", 5)).toThrow();
    expect(() => p.parseSeiten("a", 5)).toThrow(/nicht verstanden/);
  });

  it("reads a colon as a page range only when the full name does not exist", () => {
    const d = tmp();
    const mitDoppelpunkt = join(d, "akte:1.pdf");
    writeFileSync(mitDoppelpunkt, "x");
    expect(p.parseEingabe(mitDoppelpunkt)).toEqual({ pfad: mitDoppelpunkt, seiten: null });
    expect(p.parseEingabe(`${mitDoppelpunkt}:2-3`)).toEqual({ pfad: mitDoppelpunkt, seiten: "2-3" });
  });
});

describe("file types", () => {
  it("goes by content, not by extension", async () => {
    expect(p.dateityp(await textPdf([["x"]]))).toBe("pdf");
    expect(p.dateityp(png(2, 2, () => 0))).toBe("png");
    expect(p.dateityp(tiff(2, 2, () => 0))).toBe("tiff");
    expect(p.dateityp(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).toBe("jpg");
    expect(p.dateityp(Buffer.from("PK\u0003\u0004"))).toBeNull();
  });
});

describe("merge", () => {
  it("merges in order, with ranges, an image page, bookmarks and a title", async () => {
    const a = await textPdf([["Brief Seite eins"], ["Brief Seite zwei"]]);
    const b = await textPdf([["Urkunde 1"], ["Urkunde 2"], ["Urkunde 3"], ["Urkunde 4"]]);
    const { doc, lesezeichen } = await p.zusammenfuehren(
      [
        { name: "brief.pdf", bytes: a },
        { name: "urkunde.pdf", bytes: b, seiten: "4,1-2" },
        { name: "scan.png", bytes: png(300, 400, (x) => (x < 150 ? 0 : 255)) },
      ],
      { titel: "Akte Müller" },
    );
    const bytes = await doc.save();
    const wieder = await PDFDocument.load(bytes);
    expect(wieder.getPageCount()).toBe(6);
    expect(wieder.getTitle()).toBe("Akte Müller");
    expect(lesezeichen.map((l: { seite: number }) => l.seite)).toEqual([0, 2, 5]);
    expect(p.leseLesezeichen(wieder)).toEqual([
      { titel: "brief.pdf", seite: 1 },
      { titel: "urkunde.pdf", seite: 3 },
      { titel: "scan.png", seite: 6 },
    ]);
    const t = await texte(bytes);
    expect(t.slice(0, 5).map((s: string) => s.trim())).toEqual(["Brief Seite eins", "Brief Seite zwei", "Urkunde 4", "Urkunde 1", "Urkunde 2"]);
    const { width, height } = wieder.getPage(5).getSize();
    expect(width).toBeCloseTo(595.28, 1);
    expect(width / height).toBeCloseTo(300 / 400, 3);
  });

  it.skipIf(!hat("mutool"))("turns a TIFF into a page", async () => {
    const { doc } = await p.zusammenfuehren([{ name: "scan.tif", bytes: tiff(80, 40, (x) => (x % 2 ? 0 : 255)) }]);
    expect(doc.getPageCount()).toBe(1);
    const { width, height } = doc.getPage(0).getSize();
    expect(width).toBeCloseTo(841.89, 0);
    expect(height).toBeCloseTo(841.89 / 2, 0);
  });

  it("refuses a file that is neither PDF nor image", async () => {
    await expect(p.zusammenfuehren([{ name: "brief.docx", bytes: Buffer.from("PK\u0003\u0004 Word") }])).rejects.toThrow(/weder PDF noch Bild/);
  });
});

describe.skipIf(!hat("qpdf"))("damaged and encrypted files", () => {
  it("refuses a password-protected PDF with a clear message", async () => {
    const d = tmp();
    writeFileSync(join(d, "a.pdf"), await textPdf([["geheim"]]));
    execFileSync("qpdf", ["--encrypt", "pw", "pw", "256", "--", join(d, "a.pdf"), join(d, "enc.pdf")]);
    await expect(p.ladePdf(readFileSync(join(d, "enc.pdf")), "enc.pdf")).rejects.toThrow(/Passwort geschützt/);
  });

  it("opens a PDF that is only locked against printing and says so", async () => {
    const d = tmp();
    writeFileSync(join(d, "a.pdf"), await textPdf([["offen"]]));
    execFileSync("qpdf", ["--encrypt", "", "owner", "256", "--print=none", "--", join(d, "a.pdf"), join(d, "enc.pdf")]);
    const { doc, hinweise } = await p.ladePdf(readFileSync(join(d, "enc.pdf")), "enc.pdf");
    expect(doc.getPageCount()).toBe(1);
    expect(hinweise[0]).toMatch(/entschlüsselt/);
    expect((await texte(await doc.save()))[0]).toContain("offen");
  });

  it("calls a truncated download damaged", async () => {
    const a = await textPdf([["x"], ["y"]]);
    await expect(p.ladePdf(a.subarray(0, 700), "kaputt.pdf")).rejects.toThrow(/beschädigt/);
  });
});

describe("split, rotate, remove", () => {
  it("splits by ranges and in chunks", async () => {
    const doc = await PDFDocument.load(await textPdf([["1"], ["2"], ["3"], ["4"], ["5"]]));
    expect((await p.teilen(doc, { bereiche: "1-2,5" })).map((t: { doc: PDFDocument }) => t.doc.getPageCount())).toEqual([2, 1]);
    expect((await p.teilen(doc, { je: "2" })).map((t: { von: number; bis: number }) => [t.von, t.bis])).toEqual([[1, 2], [3, 4], [5, 5]]);
  });

  it("rotates clockwise on top of an existing rotation and removes pages", async () => {
    const doc = await PDFDocument.load(await textPdf([["1"], ["2"], ["3"]]));
    p.drehen(doc, [1], 90);
    p.drehen(doc, [1], 270);
    p.drehen(doc, [2], -90);
    expect(doc.getPages().map((s) => s.getRotation().angle)).toEqual([0, 0, 270]);
    const kurz = await p.entfernen(doc, [0]);
    expect(kurz.getPageCount()).toBe(2);
    await expect(p.entfernen(doc, [0, 1, 2])).rejects.toThrow(/alle Seiten/);
  });
});

describe("command line", () => {
  it("never overwrites without --ueberschreiben and reports pages and size", async () => {
    const d = tmp();
    writeFileSync(join(d, "a.pdf"), await textPdf([["eins"], ["zwei"]]));
    writeFileSync(join(d, "b.png"), png(20, 20, () => 128));
    const ziel = join(d, "ziel.pdf");
    const { stdout } = await run("node", [script, "zusammenfuehren", "-o", ziel, "--titel", "Test", join(d, "a.pdf"), `${join(d, "a.pdf")}:2`, join(d, "b.png")]);
    expect(stdout).toMatch(/ziel\.pdf: 4 Seiten, [\d,]+ KB/);
    const vorher = readFileSync(ziel);
    await expect(run("node", [script, "zusammenfuehren", "-o", ziel, join(d, "a.pdf")])).rejects.toMatchObject({ stderr: expect.stringMatching(/gibt es schon/) });
    expect(readFileSync(ziel)).toEqual(vorher);
    await run("node", [script, "zusammenfuehren", "-o", ziel, "--ueberschreiben", join(d, "a.pdf")]);
    expect((await PDFDocument.load(readFileSync(ziel))).getPageCount()).toBe(2);
    expect(existsSync(join(d, `.ziel.pdf.${process.pid}.tmp`))).toBe(false);
  });
});
