import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { bundesarchivAdapter } from "../../.claude/skills/archivsuche/ankai/adapters/bundesarchiv";
import { buildBundesarchiv, BundesarchivStore, parseHolding, refreshBundesarchiv } from "../../.claude/skills/archivsuche/ankai/lib/bundesarchiv";
import { closeTogether } from "../../.claude/skills/archivsuche/ankai/lib/fts";
import { readEntryPage } from "../../.claude/skills/archivsuche/ankai/lib/entry-page";
import type { AnkaiEnv, Ctx } from "../../.claude/skills/archivsuche/ankai/types";
import { installMockFetch, noSignal } from "./helpers/mock-fetch";

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const file = (n: number, title: string, rest = "", did = "") => `<c level="file" xmlns:xlink="x" id="DE-1958_${uuid(n)}"><did>
  <unitid>BArch R 0/${n}</unitid>${did}<unittitle>${title}</unittitle><unitdate>o. Dat.</unitdate></did>${rest}</c>`;
// Invented people in the shape of the Bundesarchiv's EAD files.
const XML = `<?xml version="1.0"?><ead><eadheader><titleproper>Amt für Beispiele</titleproper><creation><date normal="2023-04-14">14.04.2023</date></creation></eadheader>
<archdesc><did><unitid>BArch R 0</unitid></did><dsc><c level="collection" id="DE-1958_${uuid(900)}"><did><unitid>BArch R 0</unitid><unittitle>Amt</unittitle></did>
<c level="class" id="DE-1958_${uuid(901)}"><did><unittitle>Auswanderung</unittitle></did>
${file(1, "ohne Titel", "<odd><p>Muster, Fritz, Dr.<lb/>Bemerkung: ausgewandert: Juni 1941, USA<lb/></p></odd>", '<unitid type="Aktenzeichen">7 J 1</unitid>')}
${file(2, "Liste A-Z", `<odd><p>Anders, Fritz<lb/></p><p>Muster, Erna<lb/></p><p>$$$unbekannt<lb/></p></odd>${file(3, "Bd. 1 &quot;Anlagen&quot;")}`)}
${file(4, "ohne Titel")}
${file(5, "Müßig, Käthe, geb. 1.2.1890")}
</c>${file(6, "Firma", "", "<abstract>Enthält u.a.:<lb/>Muster, Fritz und Ge‧schwister<lb/></abstract>")}</c></dsc></archdesc></ead>`;

let dataDir: string;
beforeEach(() => void (dataDir = mkdtempSync(join(tmpdir(), "ba-"))));
afterEach(() => rmSync(dataDir, { recursive: true, force: true }));
const ctx = (): Ctx => ({ env: { dataDir } as AnkaiEnv, signal: noSignal });
async function* source(...xml: string[]) {
  yield* xml;
}

describe("Bundesarchiv finding aids", () => {
  it("reads files with their people, numbers and place in the finding aid", () => {
    const h = parseHolding(XML);
    expect(h).toMatchObject({ signature: "R 0", title: "Amt für Beispiele", asOf: "14.04.2023" });
    // File 4 has neither title nor person; nobody could find it.
    expect(h.files.map((f) => f.signature)).toEqual(["BArch R 0/1", "BArch R 0/2", "BArch R 0/3", "BArch R 0/5", "BArch R 0/6"]);
    expect(h.files[0]).toMatchObject({ title: undefined, date: undefined, fileNumber: "7 J 1", section: ["Auswanderung"], persons: [{ name: "Muster, Fritz, Dr.", details: ["Bemerkung: ausgewandert: Juni 1941, USA"] }] });
    expect(h.files[1]!.persons.map((p) => p.name)).toEqual(["Anders, Fritz", "Muster, Erna"]);
    expect(h.files[2]).toMatchObject({ title: 'Bd. 1 "Anlagen"', section: ["Auswanderung", "Liste A-Z"], persons: [] });
    expect(h.files[4]).toMatchObject({ section: [], text: "Enthält u.a.:\nMuster, Fritz und Geschwister" });
    expect(() => parseHolding(XML.slice(0, -40))).toThrow(/vollständiges Findbuch/);
  });

  it("puts the person before the mention, and the mention before scattered words", async () => {
    await buildBundesarchiv(dataDir, source(XML));
    const res = await bundesarchivAdapter.search({ name: "Fritz Muster", limit: 5 }, ctx());
    expect(res.records.map((r) => r.reference)).toEqual(["BArch R 0/1", "BArch R 0/6", "BArch R 0/2"]);
    expect(res.total).toBe(3);
    expect(res.note).toMatch(/^davon 1 mit dem Namen/);
    expect(res.records[0]).toMatchObject({ personName: "Muster, Fritz, Dr.", title: "Muster, Fritz, Dr.", landingUrl: `https://invenio.bundesarchiv.de/invenio/direktlink/${uuid(1)}/` });
    expect(res.records[0]!.facts![0]).toEqual({ label: "Zur Person", value: "Muster, Fritz, Dr., Bemerkung: ausgewandert: Juni 1941, USA" });
    expect(res.records[1]).toMatchObject({ personName: undefined, matchedIn: "details", preview: "Muster, Fritz und Geschwister" });
    expect(res.records[2]).toMatchObject({ personName: undefined, matchedIn: "details" });
    const page = await bundesarchivAdapter.search({ name: "Fritz Muster", limit: 2, cursor: "2" }, ctx());
    expect(page.records.map((r) => r.reference)).toEqual(["BArch R 0/2"]);
    expect(page.cursor).toBeUndefined();
  });

  it("shows the people of that surname when the place stands in the title", async () => {
    await buildBundesarchiv(dataDir, source(XML));
    const { records } = await bundesarchivAdapter.search({ name: "Muster Liste", limit: 5 }, ctx());
    expect(records[0]).toMatchObject({ personName: undefined, matchedIn: "details" });
    expect(records[0]!.facts![0]).toEqual({ label: "Genannt", value: "Muster, Erna" });
  });

  it("finds umlauts in every spelling and takes the birth date from the title", async () => {
    await buildBundesarchiv(dataDir, source(XML));
    for (const name of ["Käthe Müßig", "Kaethe Muessig"]) {
      const { records } = await bundesarchivAdapter.search({ name, limit: 5 }, ctx());
      expect(records[0]).toMatchObject({ personName: "Müßig, Käthe, geb. 1.2.1890", birth: { date: "1.2.1890" } });
    }
    expect(await bundesarchivAdapter.search({ name: "Xqzvwrtpl", limit: 5 }, ctx())).toMatchObject({ total: 0, records: [] });
    expect(closeTogether("Fritz May")).toBe('NEAR("fritz"* "may", 2)');
  });

  it("reads an entry from the copy and says when it is not in it", async () => {
    await expect(bundesarchivAdapter.search({ name: "Muster", limit: 1 }, ctx())).rejects.toThrow(/bundesarchiv-aktualisieren/);
    await buildBundesarchiv(dataDir, source(XML));
    const page = await readEntryPage(`https://invenio.bundesarchiv.de/invenio/direktlink/${uuid(2)}/`, ctx());
    expect(page).toMatchObject({ title: "Liste A-Z", route: "lokale Kopie" });
    expect(page.text).toContain("Personen (2):\n- Anders, Fritz\n- Muster, Erna");
    await expect(readEntryPage(`https://invenio.bundesarchiv.de/invenio/direktlink/${uuid(77)}/`, ctx())).rejects.toThrow(/nicht in der lokalen Kopie/);
  });

  it("keeps the old copy when a finding aid cannot be loaded", async () => {
    await buildBundesarchiv(dataDir, source(XML));
    const mock = installMockFetch([{ match: "R_1.xml", body: XML }, { match: "R_2.xml", status: 404, body: "" }]);
    await expect(refreshBundesarchiv(dataDir, { holdings: ["R_1", "R_2"] })).rejects.toThrow(/R_2\.xml -> HTTP 404/);
    mock.restore();
    const store = new BundesarchivStore(dataDir);
    expect(store.info()).toMatchObject({ holdings: 1, files: 5 });
    store.close();
  });
});
