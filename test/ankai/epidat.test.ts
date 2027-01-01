import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { epidatAdapter } from "../../.claude/skills/archivsuche/ankai/adapters/epidat";
import { buildEpidat, parseGrave, tarFiles } from "../../.claude/skills/archivsuche/ankai/lib/epidat";
import { allWords } from "../../.claude/skills/archivsuche/ankai/lib/fts";
import { readEntryPage } from "../../.claude/skills/archivsuche/ankai/lib/entry-page";
import type { AnkaiEnv, Ctx } from "../../.claude/skills/archivsuche/ankai/types";
import { noSignal } from "./helpers/mock-fetch";

// Invented graves in the TEI shape of 2027-01-01.
const grave = (id: string, persons: [string, string?][], text: string, family = "") => `\ufeff<?xml version="1.0"?><TEI><teiHeader>
<idno type="url">?id=${id}</idno>
<condition><p><date>2019</date> Der Stein ist geneigt.</p></condition>
<origDate><date notBefore='1754-07-15'>1754-07-15</date></origDate>
<country key="XA-DE-HE">Germany <region>Hesse</region></country>
<settlement type='city'>
 Musterstadt, Alter Friedhof
 <geogName>Jewish Cemetery</geogName></settlement>
<listPerson>${persons.map(([n, d], i) => `<person xml:id="${id}-${i + 1}" sex='1'><persName>${n}</persName>${d ? `<death when='${d}'/>` : ""}</person>`).join("")}</listPerson></teiHeader>
<facsimile><graphic url='http://example.org/a b#1.jpg'></graphic></facsimile><text><body>
<div type='edition'><head>Edition</head><div type='textpart'><ab><lb n='1'/> \u200e\u200fפ״נ\u200f <lb n='2'/> משה </ab></div></div>
<div type='translation'><head>Übersetzung</head><div type='textpart'><ab><lb n='1'/>Diese Grabste-<!--x--><lb n='2'/>le steht, #.:er wandelt lauter#.;, <lb n='3'/>${text}</ab></div></div>
<div type="commentary" subtype="Prosopographie"><head>Prosopographie</head>${family}</div>
<div type="bibliography"><head>Bibliographie</head></div></body></text></TEI>`;
const BROKEN = `<TEI><idno type="url">?id=mu-9</idno><text><body><p>ERROR: XML not valid</p></body></text></TEI>`;

function tar(files: Record<string, string>): Buffer {
  const block = (name: string, body: Buffer, type = "0") => {
    const head = Buffer.alloc(512);
    head.write(name, 0);
    head.write(body.length.toString(8).padStart(11, "0"), 124);
    head.write(type, 156);
    return Buffer.concat([head, body, Buffer.alloc((512 - (body.length % 512)) % 512)]);
  };
  return Buffer.concat([
    block("pax_global_header", Buffer.from("52 comment=x"), "g"),
    block("tei/", Buffer.alloc(0), "5"),
    ...Object.entries(files).map(([name, text]) => block(name, Buffer.from(text))),
    Buffer.alloc(1024),
  ]);
}
/** In pieces that cut headers and bodies apart, as a download does. */
const stream = (bytes: Buffer, size = 700) => Readable.from(Array.from({ length: Math.ceil(bytes.length / size) }, (_, i) => bytes.subarray(i * size, (i + 1) * size)));

const FILES = {
  "tei/mu-1.xml": grave("mu-1", [["Mosche Müller", "1754-07-15"]], "Mosche Müller", "<p>Haus: goldner Helm</p>"),
  "tei/mu-2.xml": grave("mu-2", [["Ida Beispiel geb. Muster", "1942--"], ["Karl Beispiel", "--"]], "Ehepaar"),
  "tei/mu-3.xml": grave("mu-3", [["Sara Andere"]], "gestiftet von Frau Müller"),
  "tei/mu-4.xml": grave("mu-4", [["Otto Mayer"]], "Otto"),
  "tei/mu-9.xml": BROKEN,
};

let dataDir: string;
let ctx: Ctx;
beforeAll(async () => {
  dataDir = mkdtempSync(join(tmpdir(), "epidat-"));
  ctx = { env: { dataDir } as AnkaiEnv, signal: noSignal };
  expect(await buildEpidat(dataDir, stream(tar(FILES)), 1)).toMatchObject({ graves: 4, broken: 1 });
});
afterAll(() => rmSync(dataDir, { recursive: true, force: true }));

describe("Epidat", () => {
  it("reads a grave: joined words, quotation marks, no direction marks", () => {
    expect(parseGrave(FILES["tei/mu-1.xml"])).toEqual({
      id: "mu-1",
      place: "Musterstadt, Alter Friedhof",
      region: "Hesse",
      persons: [{ name: "Mosche Müller", death: "1754-07-15" }],
      date: "1754-07-15",
      hebrew: "פ״נ / משה",
      translation: "Diese Grabstele steht, ›er wandelt lauter‹, / Mosche Müller",
      comments: [{ kind: "Prosopographie", text: "Haus: goldner Helm" }],
      condition: "2019 Der Stein ist geneigt.",
      image: "http://example.org/a%20b%231.jpg",
    });
    expect(parseGrave(FILES["tei/mu-2.xml"])!.persons).toEqual([{ name: "Ida Beispiel geb. Muster", death: "1942" }, { name: "Karl Beispiel" }]);
    expect(parseGrave(BROKEN)).toBeNull();
  });

  it("finds people before mentions, with either spelling of an umlaut, and pages", async () => {
    for (const name of ["Müller", "Mueller", "MULLER"]) {
      const first = await epidatAdapter.search({ name, limit: 1 }, ctx);
      expect(first).toMatchObject({ total: 2, cursor: "1", note: expect.stringContaining("davon 1 im Namen") });
      expect(first.records[0]).toMatchObject({ sourceId: "mu-1", personName: "Mosche Müller", death: { date: "1754-07-15" }, landingUrl: "https://www.steinheim-institut.de/cgi-bin/epidat?id=mu-1" });
    }
    const second = await epidatAdapter.search({ name: "Müller", limit: 1, cursor: "1" }, ctx);
    expect(second.records[0]).toMatchObject({ sourceId: "mu-3", matchedIn: "details" });
    expect(second.records[0]!.personName).toBeUndefined();
    expect(second.cursor).toBeUndefined();
  });

  it("wants every word, and short ones whole", async () => {
    expect((await epidatAdapter.search({ name: "Ida Beispiel", limit: 5 }, ctx)).total).toBe(1);
    expect((await epidatAdapter.search({ name: "Ida Müller", limit: 5 }, ctx)).total).toBe(0);
    expect((await epidatAdapter.search({ name: "May", limit: 5 }, ctx)).total).toBe(0);
    expect((await epidatAdapter.search({ name: "משה", limit: 5 }, ctx)).total).toBe(4);
    expect(allWords('"; DROP')).toBe('("drop")');
    expect(allWords(" -")).toBeUndefined();
  });

  it("reads one entry from the copy and says when it is not in it", async () => {
    const page = await readEntryPage("https://www.steinheim-institut.de/cgi-bin/epidat?id=mu-1", ctx);
    expect(page).toMatchObject({ title: "Mosche Müller", route: "lokale Kopie" });
    expect(page.text).toContain("Prosopographie: Haus: goldner Helm");
    await expect(readEntryPage("http://www.steinheim-institut.de/cgi-bin/epidat?id=mu-9", ctx)).rejects.toThrow(/nicht in der lokalen Kopie/);
  });

  it("keeps the old copy when a new archive is cut short or nearly empty", async () => {
    await expect(buildEpidat(dataDir, stream(tar(FILES).subarray(0, 3000)), 1)).rejects.toThrow(/bricht/);
    await expect(buildEpidat(dataDir, stream(tar({ "tei/mu-9.xml": BROKEN })), 1)).rejects.toThrow(/nur 0 lesbare/);
    expect((await epidatAdapter.search({ name: "Beispiel", limit: 5 }, ctx)).total).toBe(1);
    expect(readdirSync(dataDir)).toEqual(["epidat.sqlite"]);
  });

  it("skips what is not a file", async () => {
    const names = [];
    for await (const f of tarFiles(stream(tar(FILES), 100))) names.push(f.name);
    expect(names).toEqual(Object.keys(FILES));
  });
});
