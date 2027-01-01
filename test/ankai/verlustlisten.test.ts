import { afterEach, describe, expect, it, vi } from "vitest";
import { entryText, forms, parseResults, verlustlistenAdapter } from "../../.claude/skills/archivsuche/ankai/adapters/verlustlisten";
import { readEntryPage } from "../../.claude/skills/archivsuche/ankai/lib/entry-page";
import type { AnkaiEnv, Ctx } from "../../.claude/skills/archivsuche/ankai/types";
import { installMockFetch, noSignal } from "./helpers/mock-fetch";

const ctx = (): Ctx => ({ env: {} as AnkaiEnv, signal: noSignal });

// Invented soldiers in the markup of the site.
const HEAD = ["&#160;", "Last name", "First name", "Ort", "Liste", "Reg. o.ä.", "Status", "GOV-Id", "Dienstgrad", "Bemerk.", "Bemerkung", "Geburtsdatum", "Ausgabe", "Datum", "Page", ""];
const row = (id: number, last: string, first: string, place = "") =>
  `<tr>\n<td><a href="/search/show/${id}"><img src="/images/zoom.png"/></a></td><td><a href="/search/show/${id}">${last}</a></td>${[first, place, "Preußen 1", "Infanterie-Regiment 1", "verwundet", "x_1", "", "", "", "", "7", "1915-09-16", "99"].map((c) => `<td>${c}</td>`).join("")}</tr>`;
const results = (total: string, ...rows: string[]) => `<h2>Search results</h2><div>Es wurden <span>${total}</span> Einträge gefunden.<table><thead><tr>${HEAD.map((h) => `<th><a href="?">${h}</a></th>`).join("")}</tr></thead><tbody>${rows.join("")}</tbody></table>`;
const NONE = "<h2>Search results</h2><div>No matching entries found.</div>";

let mock: ReturnType<typeof installMockFetch> | undefined;
afterEach(() => {
  mock?.restore();
  mock = undefined;
  vi.unstubAllGlobals();
});

/** Answers by the name and place asked for, as the site does. */
function site(answers: Record<string, (page: number) => string>) {
  const asked: URL[] = [];
  vi.stubGlobal("fetch", async (input: string) => {
    const url = new URL(input);
    asked.push(url);
    const at = (k: string) => url.searchParams.get(k);
    return new Response((answers[[at("lastname"), at("firstname"), at("value01")].join("|")] ?? (() => NONE))(Number(at("page"))));
  });
  return asked;
}

describe("Verlustlisten", () => {
  it("asks for umlauts, short given names and old town names, as typed first", () => {
    expect(forms("Müster", ["Friedrich"]).map((f) => `${f.firstname} ${f.lastname}`)).toEqual(["Friedrich Müster", "Friedrich Muester", "Friedr Müster", "Friedr Muester", "Fritz Müster", "Fritz Muester"]);
    expect(forms("Muster", [], "Köln").map((f) => f.place)).toEqual(["Köln", "Cöln"]);
    expect(forms("Muster", ["Jan", "von"])).toEqual([{ lastname: "Muster", firstname: "Jan", place: "" }]);
  });

  it("reads a report and never calls the day of the list a date of death", () => {
    const { total, records } = parseResults(results("1,537", row(5, "Muster", "Jan", "Frankfurt a. M.")));
    expect(total).toBe(1537);
    expect(records[0]).toMatchObject({ sourceId: "5", personName: "Muster, Jan", reference: "Preußen 1, Ausgabe 7, Seite 99", landingUrl: "https://des.genealogy.net/search/show/5" });
    expect(records[0]!.date).toBeUndefined();
    expect(records[0]!.death).toBeUndefined();
    expect(records[0]!.facts).toEqual([
      { label: "Meldung", value: "verwundet" },
      { label: "Ort laut Liste", value: "Frankfurt a. M." },
      { label: "Einheit", value: "Infanterie-Regiment 1" },
      { label: "Liste erschienen", value: "16.09.1915" },
    ]);
    expect(parseResults(NONE)).toEqual({ total: 0, records: [] });
    expect(() => parseResults("<form></form>")).toThrow(/ohne Trefferzahl/);
    expect(() => parseResults(results("1", row(5, "Muster", "Jan")).replace("Status", "State"))).toThrow(/Spalte „Status“/);
  });

  it("pages through one spelling after the other, over the site's own pages", async () => {
    const asked = site({
      "Müster||": (page) => results("60", ...Array.from({ length: page ? 10 : 50 }, (_, i) => row(page * 50 + i, "Müster", "A"))),
      "Muester||": () => results("2", row(900, "Muester", "B"), row(901, "Muester", "C")),
    });
    const res = await verlustlistenAdapter.search({ name: "Müster", limit: 20, cursor: "45" }, ctx());
    expect(res).toMatchObject({ total: 62, cursor: undefined, note: "Müster: 60, Muester: 2" });
    expect(res.records.map((r) => r.sourceId)).toEqual([...Array.from({ length: 15 }, (_, i) => String(45 + i)), "900", "901"]);
    expect(asked[0]!.searchParams.has("pageName")).toBe(true);
    const first = await verlustlistenAdapter.search({ name: "Müster", limit: 5 }, ctx());
    expect(first.cursor).toBe("5");
  });

  it("reads the words the other way round when the first reading finds nothing, and says so", async () => {
    site({ "Muster||Leeds": () => results("1", row(1, "Muster", "Jan", "Leeds")), "Muster|Otto|": () => results("1", row(2, "Muster", "Otto")) });
    expect(await verlustlistenAdapter.search({ name: "Muster Otto", limit: 5 }, ctx())).toMatchObject({ total: 1, note: "„Muster“ als Nachname gelesen" });
    expect(await verlustlistenAdapter.search({ name: "Muster Leeds", limit: 5 }, ctx())).toMatchObject({ total: 1, note: "„Muster“ als Nachname, „Leeds“ als Ort gelesen" });
    expect(await verlustlistenAdapter.search({ name: "Muster, Otto", limit: 5 }, ctx())).toMatchObject({ total: 1, note: undefined });
    expect(await verlustlistenAdapter.search({ name: "Xqzvwrtpl", limit: 5 }, ctx())).toMatchObject({ total: 0, records: [] });
  });

  it("turns a list without entries into an error", async () => {
    site({ "Muster||": () => results("3") });
    await expect(verlustlistenAdapter.search({ name: "Muster", limit: 5 }, ctx())).rejects.toThrow(/ohne Einträge/);
  });

  it("reads an entry with its scan and the number to cite", async () => {
    const page = `<h1>Verlustlisten, page 99: Muster Jan</h1><span id="entry-uuid">00000000-0000-0000-0000-000000000000</span><table><tr><td>Page Number</td><td>99</td><td>-</td></tr><tr><td>Last name</td><td>Muster</td></tr><tr class="prop"><td class="name">Datum</td><td class="value">1915-09-16</td></tr><tr><td>Bemerkung</td><td></td></tr></table><script>var scans = {'-1': "https:\\/\\/x.test\\/98.jpeg",'0': "https:\\/\\/x.test\\/99.jpeg"}</script>`;
    mock = installMockFetch([{ match: "/search/show/5", body: page }]);
    const entry = await readEntryPage("https://des.genealogy.net/search/show/5", ctx());
    expect(entry.title).toBe("Verlustlisten, Seite 99: Muster Jan");
    expect(entry.text.split("\n")).toEqual(["Seite: 99", "Nachname: Muster", "Liste erschienen: 16.09.1915", "Scan der Seite: https://x.test/99.jpeg", "Kennung (UUID), zum Zitieren: 00000000-0000-0000-0000-000000000000"]);
    expect(() => entryText("<html></html>")).toThrow(/ohne lesbare Angaben/);
    await expect(readEntryPage("https://des.genealogy.net/", ctx())).rejects.toThrow(/keinen Eintrag/);
  });
});
