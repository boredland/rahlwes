import { afterEach, describe, expect, it } from "vitest";
import { dodisAdapter } from "../../.claude/skills/archivsuche/ankai/adapters/dodis";
import { readEntryPage } from "../../.claude/skills/archivsuche/ankai/lib/entry-page";
import { passagesOf } from "../../.claude/skills/archivsuche/ankai/lib/passages";
import type { AnkaiEnv, Ctx } from "../../.claude/skills/archivsuche/ankai/types";
import { installMockFetch, noSignal, type MockRoute } from "./helpers/mock-fetch";

// Invented people and documents in the shape of the Dodis API.
const ctx = (): Ctx => ({ env: {} as AnkaiEnv, signal: noSignal });
const hits = (rows: [string, string?][], total = rows.length, totalPages = 1) => ({ data: rows.map(([id, title]) => ({ id, title })), page: { total, totalPages } });
const ANNA = {
  id: "P1", name: "Müster Anna", firstName: "Anna", lastName: "Müster", birthDate: "1.2.1890", birthPlace: { id: "G1", name: "Frankfurt am Main" }, deathDate: "1950", roles: ["Juristin"],
  career: [{ role: "Leiterin", organization: { id: "R1", name: "Probebank" }, period: "1930-1938", comment: "Cf. URL(12)" }],
  relations: [{ source: { id: "P2", name: "Müster Otto" }, relation: "ist Kind von", target: { id: "P1", name: "Müster Anna" } }], referencedCount: 1,
};
const NOTE = "Info UEK/CIE/ICE (URL(1)deutsch URL(2)français URL(3)italiano URL(4)english):\n________________\n";
const DOCS = [
  { id: "11", title: "Besuch bei Anna Müster", persons: {}, archives: [{ signature: "BIB" }] },
  { id: "12", title: "Notiz", summary: `${NOTE}Gespräch mit Frau Müster, Anna, in Bern`, date: "3.4.1938", archives: [{ institution: "Schweizerisches Bundesarchiv", signature: "E1#2" }] },
  { id: "13", title: "Bericht", textProvenance: "machineGenerated" },
  { id: "14", title: "Liste", persons: { mentioned: [{ id: "P1", name: "Müster Anna" }] }, archives: [{ fonds: "E 2", box: "7" }] },
  { id: "15", title: "Besuch bei Anna Goldbeispiel", textProvenance: "machineGenerated" },
  { id: "16", title: "Langer Bericht", textProvenance: "machineGenerated" },
];
const text = (body: string, nextOffset?: number) => ({ data: { text: body, provenance: "machineGenerated", nextOffset } });
const ROUTES: MockRoute[] = [
  { match: "type=person", body: hits([["P1", "Müster Anna"], ["P3", "Annaberg Otto"], ["P2", "Müster Otto"]]) },
  { match: "type=document", body: hits(DOCS.map((d) => [d.id, d.title]), 40) },
  { match: "/persons?", body: { data: [ANNA] } },
  { match: "/documents?ids=", body: { data: DOCS } },
  { match: "/documents/13/text", body: text("Seite 1\n\nIn der Sitzung sprach Anna\nMüsters Anwalt.") },
  { match: "/documents/15/text", body: text("Anna Goldbeispiel sprach.") },
  { match: "/documents/16/text?offset=5", body: text("Zweiter Teil: Anna Müster.") },
  { match: "/documents/16/text", body: text("Erster Teil.", 5) },
  { match: "/persons/P1/documents", body: { data: [{ id: "12", title: "Notiz", date: "3.4.1938", documentType: "Notiz" }], page: { total: 1, totalPages: 1 } } },
  { match: "/persons/P1?", body: { data: ANNA } },
  { match: "/documents/16?", body: { data: DOCS[5] } },
  { match: "/documents/99?", status: 404, body: {} },
];
let mock: ReturnType<typeof installMockFetch> | undefined;
afterEach(() => mock?.restore());

describe("Dodis", () => {
  it("keeps titles with the whole name and documents where the name is really seen", async () => {
    mock = installMockFetch(ROUTES);
    const r = await dodisAdapter.search({ name: "Anna Müster", limit: 20, years: "1933-1945" }, ctx());
    expect(r.records.map((h) => h.sourceId)).toEqual(["P1", "11", "12", "13", "14", "16"]);
    expect(r).toMatchObject({ total: 6, cursor: undefined });
    expect(r.note).toMatch(/von 80 Dokumenten sind die ersten 6 geprüft/);
    const [anna, inTitle, inSummary, inText, listed, unread] = r.records;
    expect(anna).toMatchObject({ title: "Müster, Anna", personName: "Müster, Anna", birth: { date: "1.2.1890", place: "Frankfurt am Main" }, landingUrl: "https://dodis.ch/P1" });
    expect(anna!.facts).toContainEqual({ label: "Ämter und Stellen", value: "Leiterin, Probebank (1930-1938): Cf." });
    expect(inTitle).toMatchObject({ matchedIn: undefined, reference: undefined });
    expect(inSummary!.facts).toEqual([{ label: "Fundstelle (Zusammenfassung)", value: "Gespräch mit Frau Müster, Anna, in Bern" }]);
    expect(inText!.facts![0]).toMatchObject({ label: "Fundstelle (Text, maschinell gelesen)", value: expect.stringContaining("Anna Müsters Anwalt") });
    expect(listed).toMatchObject({ reference: "E 2, Schachtel 7" });
    expect(listed!.facts![0]!.value).toContain("Namensliste");
    expect(unread!.facts![0]!.value).toContain("ungeprüft");
    const asked = mock.calls.filter((c) => c.url.includes("type=document")).map((c) => new URL(c.url).searchParams);
    expect(asked.map((p) => p.get("q"))).toEqual(['"anna müster"', '"anna muester"']);
    expect(asked[0]!.get("from")).toBe("1933");
  });

  it("asks only for persons and organisations with a single word, and pages", async () => {
    mock = installMockFetch([{ match: "/persons?", body: { data: [ANNA, { id: "P2", name: "Müster" }] } }, ...ROUTES]);
    const first = await dodisAdapter.search({ name: "Müster", limit: 1 }, ctx());
    expect(first).toMatchObject({ total: 2, cursor: "1" });
    expect(first.note).toContain("erst Vor- und Nachname");
    expect(mock.calls.some((c) => c.url.includes("type=document"))).toBe(false);
    const second = await dodisAdapter.search({ name: "Müster", limit: 1, cursor: "1" }, ctx());
    expect(second.records.map((h) => h.title)).toEqual(["Müster"]);
    expect(second.cursor).toBeUndefined();
  });

  it("reads on while pages are full of the name, and tells no hits from a broken answer", async () => {
    const full = Array.from({ length: 12 }, (_, i): [string, string] => [`P${i + 10}`, `Probe ${i}`]);
    mock = installMockFetch([{ match: "&page=2", body: hits([["P99", "Probe Eva"]], 13, 3) }, { match: "type=person", body: hits(full, 13, 3) }, { match: "/persons?", body: { data: [] } }]);
    expect((await dodisAdapter.search({ name: "Probe", limit: 1 }, ctx())).total).toBe(13);
    expect(mock.calls.some((c) => c.url.includes("&page=3"))).toBe(false);
    mock.restore();
    mock = installMockFetch([{ match: "/search", body: hits([]) }]);
    expect(await dodisAdapter.search({ name: "Anna Xqzvwrtpl", limit: 5 }, ctx())).toMatchObject({ records: [], total: 0 });
    mock.restore();
    mock = installMockFetch([{ match: "/search", body: {} }]);
    await expect(dodisAdapter.search({ name: "Anna Müster", limit: 5 }, ctx())).rejects.toThrow(/Aufbau/);
    mock.restore();
    mock = installMockFetch([{ match: "/search", status: 500, body: {} }]);
    await expect(dodisAdapter.search({ name: "Anna Müster", limit: 5 }, ctx())).rejects.toThrow(/HTTP 500/);
  });

  it("finds the name only where its words stand together", () => {
    expect(passagesOf("Anna geht. Dann kommt viel später erst Müster.", ["anna", "muster"])).toEqual([]);
    expect(passagesOf("Dr. Anna M. Müster kam.", ["anna", "muster"])).toEqual(["Dr. Anna M. Müster kam."]);
    expect(passagesOf(`Müster, Anna. ${"Lorem ".repeat(80)}Anna Müster und Anna Müster.`, ["anna", "muster"])).toHaveLength(2);
  });

  it("reads a person with the documents, and a long document to its end for a name", async () => {
    mock = installMockFetch(ROUTES);
    const person = await readEntryPage("https://dodis.ch/P1", ctx());
    expect(person.text).toContain("- 3.4.1938, Notiz, Notiz (https://dodis.ch/12)");
    const doc = await readEntryPage("https://dodis.ch/de/16", ctx(), "Anna Müster");
    expect(doc.passages).toEqual(["Erster Teil. Zweiter Teil: Anna Müster."]);
    expect(doc.text).toContain("maschinell gelesen");
    await expect(readEntryPage("https://dodis.ch/99", ctx())).rejects.toThrow(/gibt es nicht/);
    await expect(readEntryPage("https://dodis.ch/search", ctx())).rejects.toThrow(/dodis\.ch\/P25571/);
  });
});
