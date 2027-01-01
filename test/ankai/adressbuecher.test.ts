import { afterEach, describe, expect, it } from "vitest";
import { adressbuecherAdapter, givenStem, parseDirectory } from "../../.claude/skills/archivsuche/ankai/adapters/adressbuecher";
import { readEntryPage } from "../../.claude/skills/archivsuche/ankai/lib/entry-page";
import type { AnkaiEnv, Ctx } from "../../.claude/skills/archivsuche/ankai/types";
import { installMockFetch, noSignal } from "./helpers/mock-fetch";

// Invented entries.
const SITE = "https://adressbuecher.genealogy.net";
const uuid = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
const row = (n: number, last: string, first: string, year: string) =>
  `<tr style="cursor: pointer;" data-id="${uuid(n)}"><td><a href="/entry/${uuid(n)}">x</a></td><td>${last}</td><td>${first}</td><td>Kfm</td><td>Musterstadt</td><td>Ringstr. 3</td><td>${year}</td></tr>`;
const HEAD = ["", "Family name", "Given name", "Occupation", "Place", "Address", "Year"].map((h) => `<th><a href="#">${h}</a></th>`).join("");
const list = (count: string, ...rows: string[]) => `<h1>Suche</h1>Es wurden <span>${count}</span> Einträge gefunden.<table><tr>${HEAD}</tr>${rows.join("")}</table>`;
const NONE = "<h1>Suche</h1>No matching entries found.";
const html = { "content-type": "text/html" };
const ctx = (): Ctx => ({ env: {} as AnkaiEnv, signal: noSignal });
const asked = (i: number) => Object.fromEntries(new URL(mock!.calls[i]!.url).searchParams);

let mock: ReturnType<typeof installMockFetch> | undefined;
afterEach(() => mock?.restore());

describe("Adressbücher (CompGen)", () => {
  it("cuts a given name where directories abbreviate it", () => {
    expect(["Hermann", "Bernhard", "Friedrich", "Wilhelm", "Salomon", "Alexander", "Emanuel", "Hans", "Max", "Adolf"].map(givenStem)).toEqual(
      ["Herm*", "Bernh*", "Friedr*", "Wilh*", "Sal*", "Alex*", "Eman*", "Hans", "Max", "Adolf"],
    );
  });

  it("reads entries and the count, and refuses an unknown answer", () => {
    const { total, records } = parseDirectory(list("1.365", row(1, "Probe &amp; Sohn", "", "1877"), row(2, "Probe", "Herm.", "1906")));
    expect(total).toBe(1365);
    expect(records.map((r) => r.title)).toEqual(["Probe & Sohn", "Probe, Herm."]);
    expect(records[1]).toMatchObject({ date: "1906", landingUrl: `${SITE}/entry/${uuid(2)}`, facts: [{ value: "Kfm" }, { value: "Musterstadt" }, { value: "Ringstr. 3" }] });
    expect(parseDirectory(NONE)).toEqual({ total: 0, records: [] });
    expect(() => parseDirectory("<p>Wartung</p>")).toThrow(/Trefferzahl/);
    expect(() => parseDirectory(list("1", row(1, "Probe", "", "1877")).replace("Occupation", "Job"))).toThrow(/Spalte/);
  });

  it("asks once per search and names what it left out", async () => {
    mock = installMockFetch([{ match: "/search?", body: list("60", row(1, "Müller", "Herm.", "1877"), row(2, "Müller", "Hermann", "1906")), headers: html }]);
    const r = await adressbuecherAdapter.search({ name: "Hermann Otto von Müller", limit: 1, place: "Musterstadt", years: "1900-1910" }, ctx());
    expect(mock.calls).toHaveLength(1);
    expect(asked(0)).toEqual({ name: "Müller", givenName: "Herm*", placeName: "Musterstadt", page: "0" });
    expect(r).toMatchObject({ total: 60, cursor: "1" });
    expect(r.note).toMatch(/„Herm\*“ \(ohne „Otto“\).*„Mueller“ ist dort ein eigener Name.*--jahre wirkt erst/);
    await adressbuecherAdapter.search({ name: "von Müller, Hermann", limit: 1, cursor: "51" }, ctx());
    expect(asked(1)).toMatchObject({ name: "Müller", givenName: "Herm*", page: "1" });
  });

  it("filters by year only when one page holds every hit", async () => {
    mock = installMockFetch([{ match: "/search?", body: list("2", row(1, "Israel", "", "1877"), row(2, "Israel", "", "1906")), headers: html }]);
    const r = await adressbuecherAdapter.search({ name: "Israel", limit: 5, years: "1900-1910" }, ctx());
    expect(r).toMatchObject({ total: 1, records: [{ date: "1906" }], cursor: undefined, note: "1 aus anderen Jahren weggelassen" });
  });

  it("does not take a failure or an empty page for no hits", async () => {
    mock = installMockFetch([{ match: "/search?", body: list("60"), headers: html }]);
    await expect(adressbuecherAdapter.search({ name: "Probe", limit: 5 }, ctx())).rejects.toThrow(/ohne Einträge/);
    mock.restore();
    mock = installMockFetch([{ match: "/search?", body: "", status: 503 }]);
    await expect(adressbuecherAdapter.search({ name: "Probe", limit: 5 }, ctx())).rejects.toThrow(/503/);
  });

  it("reads one entry with book and page", async () => {
    const entry = `<h1>Herm. Probe – Adressbuch</h1><table><tr><th>Family name</th><td>Probe</td></tr><tr><th>Title</th><td></td></tr><tr><th>Book</th><td><span>Adressbuch</span> </td></tr><tr><th>page</th><td>308</td></tr></table>
      <a href="https://wiki.genealogy.net/Muster Stadt/Adressbuch 1877">https://wiki.genealogy.net/Muster Stadt/Adressbuch 1877</a>`;
    mock = installMockFetch([{ match: "/entry/", body: entry, headers: html }]);
    const page = await readEntryPage(`${SITE}/entry/${uuid(1)}`, ctx());
    expect(page.title).toBe("Herm. Probe – Adressbuch");
    expect(page.text).toBe("Nachname: Probe\nBuch: Adressbuch\nSeite: 308\nÜber das Buch, oft mit Link zum Digitalisat: https://wiki.genealogy.net/Muster_Stadt/Adressbuch_1877");
    await expect(readEntryPage(`${SITE}/search?name=Probe`, ctx())).rejects.toThrow(/zeigt auf keinen Eintrag/);
  });
});
