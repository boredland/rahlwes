import { afterEach, describe, expect, it } from "vitest";
import { hitRecord, nameForms, openarchievenAdapter } from "../../.claude/skills/archivsuche/ankai/adapters/openarchieven";
import { readEntryPage } from "../../.claude/skills/archivsuche/ankai/lib/entry-page";
import type { AnkaiEnv, Ctx } from "../../.claude/skills/archivsuche/ankai/types";
import { installMockFetch, noSignal } from "./helpers/mock-fetch";

// Invented people in the shape of the interface.
const hit = (n: number, more = {}) => ({ identifier: `ID-${n}`, archive_code: "xyz", archive: "Beispielarchief", personname: `Erna ${n} Muster`, relationtype: "Overledene", eventtype: "Overlijden", eventdate: { day: 2, month: 3, year: 1942 }, eventplace: ["Amsterdam"], sourcetype: "BS Overlijden", ...more });
const answer = (total: number, ...docs: unknown[]) => JSON.stringify({ response: { number_found: total, ...(docs.length ? { docs } : {}) } });
const json = { "content-type": "application/json" };

const ctx = (): Ctx => ({ env: {} as AnkaiEnv, signal: noSignal });
let mock: ReturnType<typeof installMockFetch> | undefined;
afterEach(() => mock?.restore());
const asked = () => mock!.calls.map((c) => Object.fromEntries(new URL(String(c.url)).searchParams));

describe("Open Archives", () => {
  it("keeps the interface's commands out of a name and tries both spellings of an umlaut", () => {
    expect(nameForms("Goldschmidt-Muster")).toEqual(["Goldschmidt Muster"]);
    expect(nameForms("Müller, >Erna*")).toEqual(["Müller Erna", "Mueller Erna"]);
    expect(nameForms("Kaethe Strauß")).toEqual(["Kaethe Strauß", "Käthe Strauß"]);
  });

  it("writes event and role in German and gives life dates only to the person they belong to", () => {
    expect(hitRecord(hit(1))).toMatchObject({ sourceId: "xyz:ID-1", personName: "Erna 1 Muster", death: { date: "2.3.1942", place: "Amsterdam" }, documentType: "Sterberegister", landingUrl: "https://www.openarchieven.nl/xyz:ID-1/de", facts: [{ label: "Ereignis", value: "Tod in Amsterdam" }, { label: "Rolle", value: "verstorbene Person" }] });
    const father = hitRecord(hit(2, { relationtype: "Vader", eventtype: "Geboorte", personname: "#### M&shy;uster", eventdate: { year: 1913 }, eventplace: null }));
    expect(father).toMatchObject({ personName: "Muster", date: "1913", birth: undefined, death: undefined });
    const card = hitRecord(hit(4, { eventtype: "Registratie", eventdate: { year: 1913 }, eventplace: ["'s-Gravenhage"], sourcetype: "Bevolkingsregister" }));
    expect(card.date).toBeUndefined();
    expect(card.facts!.slice(0, 2)).toEqual([{ label: "Ereignis", value: "Registrierung in Den Haag" }, { label: "Kartei oder Akte ab", value: "1913" }]);
    expect(hitRecord(hit(3, { sourcetype: "Iets nieuws" })).documentType).toBe("Iets nieuws");
  });

  it("asks for Frankfurt in each spelling of the registers and goes on from one to the next", async () => {
    mock = installMockFetch([
      { match: "birthplace=Frankfurt+am+Main", body: answer(2, hit(1), hit(2)), headers: json },
      { match: "birthplace=Frankfurt&", body: answer(1, hit(3)), headers: json },
      { match: "birthplace=Frankfort", body: answer(0), headers: json },
    ]);
    const first = await openarchievenAdapter.search({ name: "Muster", limit: 2, place: "Frankfurt", years: "1933-1945" }, ctx());
    expect(first).toMatchObject({ total: 3, cursor: "2", note: "geboren in Frankfurt am Main, Frankfurt, Frankfort" });
    expect(asked()[0]).toMatchObject({ name: "Muster 1933-1945", birthplace: "Frankfurt am Main", number_show: "2", start: "0" });
  });

  it("takes a town after the name for the place of birth when nobody has that name", async () => {
    mock = installMockFetch([
      { match: "name=Muster+Frankfurt", body: answer(0), headers: json },
      { match: "birthplace=Frankfurt+am+Main", body: answer(1, hit(1)), headers: json },
      { match: "birthplace=", body: answer(0), headers: json },
    ]);
    expect(await openarchievenAdapter.search({ name: "Muster Frankfurt", limit: 5 }, ctx())).toMatchObject({ total: 1, note: "geboren in Frankfurt am Main, Frankfurt, Frankfort" });
    expect(asked()[1]).toMatchObject({ name: "Muster", birthplace: "Frankfurt am Main" });
  });

  it("says how many of many were born in Frankfurt", async () => {
    mock = installMockFetch([{ match: "birthplace=", body: answer(4, hit(9)), headers: json }, { match: "search.json", body: answer(90, hit(1)), headers: json }]);
    const res = await openarchievenAdapter.search({ name: "Muster", limit: 1 }, ctx());
    expect(res).toMatchObject({ total: 90, cursor: "1", note: "davon in Frankfurt am Main geboren: 4, mit --ort Frankfurt" });
  });

  it("takes a missing list for no hits only when the count says so", async () => {
    mock = installMockFetch([{ match: "search.json", body: answer(0), headers: json }]);
    expect(await openarchievenAdapter.search({ name: "Xqz", limit: 5 }, ctx())).toMatchObject({ records: [], total: 0, note: undefined });
    mock.restore();
    mock = installMockFetch([{ match: "search.json", body: answer(7), headers: json }]);
    await expect(openarchievenAdapter.search({ name: "Muster", limit: 5 }, ctx())).rejects.toThrow(/ohne Einträge/);
    mock.restore();
    mock = installMockFetch([{ match: "search.json", body: "{}", headers: json }]);
    await expect(openarchievenAdapter.search({ name: "Muster", limit: 5 }, ctx())).rejects.toThrow(/ohne Trefferzahl/);
  });

  it("reads a family card with everybody on it, and of a long list only the people of the name", async () => {
    const person = (n: number, last: string) => ({ "@pid": `P${n}`, PersonName: { PersonNameFirstName: `N${n}`, PersonNameLastName: last }, BirthDate: { LiteralDate: "01-02-1925" }, BirthPlace: { Place: "Frankfurt" }, PersonRemark: [{ "@Key": "deat_date", Value: "1944-10-18" }, { "@Key": "Leeg" }] });
    const deed = (Person: unknown) => JSON.stringify({ Person, Event: { EventType: "Registratie", EventPlace: { Place: "Den Haag" } }, RelationEP: { PersonKeyRef: "P1", RelationType: "other:Laatstelijk gehuwd" }, Source: { SourceType: "Bevolkingsregister", SourceReference: { InstitutionName: "Archief", Book: "Kaart 5" }, SourceAvailableScans: { Scan: { UriViewer: "https://scan/1" } } } });
    mock = installMockFetch([{ match: "show.json", body: deed(person(1, "Muster")), headers: json }]);
    const card = await readEntryPage("https://www.openarchieven.nl/xyz:ID-1/de", ctx());
    expect(asked()[0]).toEqual({ archive: "xyz", identifier: "ID-1" });
    expect(card.title).toBe("Einwohnermeldekartei: Registrierung, Den Haag");
    expect(card.text).toBe("Ereignis: Registrierung, Den Haag\nPersonen:\n- N1 Muster (zuletzt verheiratet mit der verstorbenen Person); geboren: 01.02.1925 Frankfurt; gestorben: 18.10.1944\nQuelle: Einwohnermeldekartei\nSignatur: Archief, Kaart 5\nScan: https://scan/1");
    mock.restore();
    mock = installMockFetch([{ match: "show.json", body: deed(Array.from({ length: 20 }, (_, i) => person(i, i === 7 ? "Muster" : "Ander"))), headers: json }]);
    const ship = await readEntryPage("https://www.openarchieven.nl/xyz:ID-2", ctx(), "Erna Muster");
    expect(ship.text).toMatch(/- N7 Muster[^\n]*\n\(19 weitere Personen/);
    await expect(readEntryPage("https://www.openarchieven.nl/search.php?name=x", ctx())).rejects.toThrow(/keinen Eintrag/);
  });
});
