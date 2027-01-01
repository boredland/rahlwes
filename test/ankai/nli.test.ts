import { afterEach, describe, expect, it } from "vitest";
import { marcText, nliAdapter, nliQuery, parseNli } from "../../.claude/skills/archivsuche/ankai/adapters/nli";
import { readEntryPage } from "../../.claude/skills/archivsuche/ankai/lib/entry-page";
import type { AnkaiEnv, Ctx } from "../../.claude/skills/archivsuche/ankai/types";
import { installMockFetch, noSignal } from "./helpers/mock-fetch";

// Invented records.
const DC = "http://purl.org/dc/elements/1.1/";
const item = (id: string, fields: Record<string, string>, path = "books/NNL_ALEPH") => ({
  "@id": `https://www.nli.org.il/en/${path}${id}`,
  ...Object.fromEntries(Object.entries({ recordid: id, ...fields }).map(([k, v]) => [DC + k, [{ "@value": v }]])),
});
const file = item("990000000000000001", { title: "Probe, Max, reparations file.", type: "archive", date: "19490101", contributor: "Probe, Ida ,(URO Applicant)$$QProbe, Ida", accessRights: "no_online_access" }, "archives/NNL_CAHJP");
const ctx = (env: Partial<AnkaiEnv> = { NLI_API_KEY: "geheim-123" }): Ctx => ({ env: env as AnkaiEnv, signal: noSignal });
const answer = (items: unknown[], total?: number) => ({ match: "api.nli.org.il", body: JSON.stringify(items), headers: { "content-type": "application/json", ...(total === undefined ? {} : { totalarticles: String(total) }) } });

let mock: ReturnType<typeof installMockFetch> | undefined;
afterEach(() => mock?.restore());

describe("National Library of Israel", () => {
  it("asks for the name as a phrase, both ways round, in Latin and in Hebrew", () => {
    expect(nliQuery("Probe, Max", ["מקס פרובה"])).toBe('any,contains,"max probe",OR;any,contains,"probe max",OR;any,contains,"מקס פרובה",OR;any,contains,"פרובה מקס"');
    expect(nliQuery("Müller", [])).toBe('any,contains,"müller",OR;any,contains,"mueller"');
  });

  it("reads a file of the Central Archives with its persons", () => {
    const [r] = parseNli([file], "Max Probe", [], []);
    expect(r).toMatchObject({
      title: "Probe, Max, reparations file.", date: "1949", documentType: "Archivalie", landingUrl: "https://www.nli.org.il/en/archives/NNL_CAHJP990000000000000001",
      holdingInstitution: expect.stringContaining("Central Archives"), facts: [{ label: "Personen", value: "Probe, Ida (URO Applicant)" }, { label: "Zugang", value: "nicht online" }],
    });
    expect(r!.matchedIn).toBeUndefined();
  });

  it("marks a guessed spelling, a Hebrew original, and a name that is not in sight", () => {
    const hebrew = [item("990000000000000002", { title: "משפחת רוטשילד" }), item("990000000000000003", { title: "Rothschild / רוטשילד" }), item("990000000000000004", { title: "Ein anderes Buch" })];
    const r = parseNli(hebrew, "Rothschild", ["רוטשילד"], ["רוטשילד"]);
    expect(r[0]).toMatchObject({ guessedFrom: "רוטשילד", original: { lang: "he", title: "משפחת רוטשילד" } });
    expect(r[0]!.matchedIn).toBeUndefined();
    expect(r[1]!.guessedFrom).toBeUndefined();
    expect(r[2]).toMatchObject({ matchedIn: "details", facts: [{ label: "Fundstelle" }] });
  });

  it("pages in blocks of 50 and takes the total from the header", async () => {
    mock = installMockFetch([answer([file, file, file], 120)]);
    const r = await nliAdapter.search({ name: "Max Probe", hebrewNames: [], limit: 2, cursor: "50" }, ctx());
    expect(Object.fromEntries(new URL(mock.calls[0]!.url).searchParams)).toMatchObject({ items_per_page: "50", result_page: "2" });
    expect(r).toMatchObject({ total: 120, cursor: "52" });
    expect(r.records).toHaveLength(2);
  });

  it("tells no hits from no key, a failure and a used-up quota, and keeps the key to itself", async () => {
    mock = installMockFetch([answer([])]);
    expect(await nliAdapter.search({ name: "Xqzvwrtpl", limit: 5 }, ctx())).toMatchObject({ records: [], total: 0 });
    await expect(nliAdapter.search({ name: "Probe", limit: 5 }, ctx({}))).rejects.toMatchObject({ state: "not-configured" });
    mock.restore();
    for (const [route, message] of [
      [{ match: "api.nli", body: "unsuccessfully to connect with nliWs" }, /keine Trefferliste/],
      [{ match: "api.nli", body: "{}", status: 429 }, /Kontingent/],
      [{ match: "api.nli", body: "{}", status: 403 }, /Schlüssel ungültig/],
      [answer([file]), /ohne Trefferzahl/],
      [answer([], 9), /ohne Einträge/],
    ] as const) {
      mock = installMockFetch([route]);
      const error = await nliAdapter.search({ name: "Probe", limit: 5 }, ctx()).catch((e: Error) => e);
      expect(String(error)).toMatch(message);
      expect(String(error)).not.toContain("geheim-123");
      mock.restore();
    }
  });

  it("reads the record behind an address", async () => {
    const field = (tag: string, ...subs: [string, string][]) => `<datafield ind1="1" ind2=" " tag="${tag}">${subs.map(([c, v]) => `<subfield code="${c}">${v}</subfield>`).join("\n")}</datafield>`;
    const marc = `<record>${field("091", ["a", "alt 7"])}${field("093", ["c", "URO-1"], ["d", "Personal Files"])}${field("245", ["a", "Probe, Max"])}${field("520", ["a", "Sucht &amp; findet."])}${field("700", ["a", "Probe, Ida,"], ["d", "1890-1950"])}</record>`;
    mock = installMockFetch([{ match: "/marc/bib/990000000000000001", body: marc }]);
    const page = await readEntryPage("https://www.nli.org.il/en/archives/NNL_CAHJP990000000000000001", ctx());
    expect(page).toMatchObject({ title: "Probe, Max", text: "Signatur: URO-1\nBestand: Personal Files\nPersonen: Probe, Ida, 1890-1950\nInhalt: Sucht & findet." });
    await expect(readEntryPage("https://www.nli.org.il/en/discover", ctx())).rejects.toThrow(/zeigt auf keinen Eintrag/);
    expect(() => marcText("<error>Identifier does not exist</error>")).toThrow(/gibt es nicht/);
  });
});
