import { execFileSync } from "node:child_process";
import { deflateSync } from "node:zlib";
import { PDFDocument, StandardFonts } from "pdf-lib";

/**
 * Sample documents for the PDF skills, made here rather than checked in: no real (private)
 * scans in the repo, and each test states what its input contains.
 */

/** True when a command-line tool is on PATH; CI has none of qpdf, mutool, tesseract. */
export function hat(cmd: string): boolean {
  try {
    execFileSync(cmd, cmd === "mutool" ? ["-v"] : ["--version"], { stdio: "ignore" });
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code !== "ENOENT";
  }
}

export async function textPdf(seiten: string[][], groesse: [number, number] = [595, 842]): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (const zeilen of seiten) {
    const p = doc.addPage(groesse);
    zeilen.forEach((z, i) => p.drawText(z, { x: 60, y: groesse[1] - 120 - i * 48, size: 26, font }));
  }
  return doc.save();
}

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (b: Buffer) => {
  let c = 0xffffffff;
  for (const x of b) c = crcTable[(c ^ x) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (typ: string, data: Buffer) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(typ, "latin1"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
};

/** An RGB PNG, `pixel(x, y)` gives the grey level. */
export function png(w: number, h: number, pixel: (x: number, y: number) => number): Buffer {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) raw.fill(pixel(x, y), y * (w * 3 + 1) + 1 + x * 3, y * (w * 3 + 1) + 4 + x * 3);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

/** A minimal uncompressed 8-bit greyscale TIFF. */
export function tiff(w: number, h: number, pixel: (x: number, y: number) => number): Buffer {
  const daten = Buffer.alloc(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) daten[y * w + x] = pixel(x, y);
  const tags: [number, number, number][] = [
    [256, 3, w], [257, 3, h], [258, 3, 8], [259, 3, 1], [262, 3, 1],
    [273, 4, 0], [277, 3, 1], [278, 3, h], [279, 4, daten.length],
  ];
  const ifdOffset = 8;
  const ifdSize = 2 + tags.length * 12 + 4;
  const dataOffset = ifdOffset + ifdSize;
  const buf = Buffer.alloc(dataOffset + daten.length);
  buf.write("II", 0, "latin1");
  buf.writeUInt16LE(42, 2);
  buf.writeUInt32LE(ifdOffset, 4);
  buf.writeUInt16LE(tags.length, ifdOffset);
  tags.forEach(([tag, typ, wert], i) => {
    const o = ifdOffset + 2 + i * 12;
    buf.writeUInt16LE(tag, o);
    buf.writeUInt16LE(typ, o + 2);
    buf.writeUInt32LE(1, o + 4);
    if (typ === 3) buf.writeUInt16LE(wert, o + 8);
    else buf.writeUInt32LE(tag === 273 ? dataOffset : wert, o + 8);
  });
  daten.copy(buf, dataOffset);
  return buf;
}
