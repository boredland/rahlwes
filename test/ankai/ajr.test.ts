import { afterEach, describe, expect, it, vi } from "vitest";
import { ajrAdapter, parseIssues } from "../../.claude/skills/archivsuche/ankai/adapters/ajr";
import { readEntryPage } from "../../.claude/skills/archivsuche/ankai/lib/entry-page";
import type { AnkaiEnv, Ctx } from "../../.claude/skills/archivsuche/ankai/types";
import { installMockFetch, noSignal } from "./helpers/mock-fetch";

// Invented issues and notices; the "PDF" is its pages, parted by a form feed.
vi.mock("unpdf", () => ({
  getDocumentProxy: async (bytes: Uint8Array) => new TextDecoder().decode(bytes).slice(5),
  extractText: async (doc: string) => ({ text: doc.split("\f") }),
}));

const SITE = "https://ajr.org.uk";
const card = (slug: string, label: string, found: string, pdf = `${slug}.pdf`) => `<div class="basis-full">
<a href="${SITE}/journal/${slug}/">
<img src="x.jpg" alt="" /> <p class="!font-bold text-darkblue !mb-4">${label}</p>
</a>
<a class="btn" href="${SITE}/wp-content/uploads/2024/11/${pdf}">
Download PDF
</a>
<p class="text-sm">${found}</p>
</div>`;
const pageOf = (...cards: string[]) => `<a href="${SITE}/journal/menu/">Menü</a><main><p>Suche</p>${cards.join("\n")}</main>`;
const NONE = "<main><p>No results found</p></main>";
const MAY = card("may-1950", "May 1950", "Found on page 2");
const JUNE = card("june-1947", "June 1947", "Found on pages 1, 3");
const PDF = "%PDF-Erste Seite\fSEARCH NOTICES\nDr. Anna Mül-\nler, formerly of Frankfurt, is sought by her cousin.\fDritte Seite";
const html = { "content-type": "text/html" };
const ctx = (): Ctx => ({ env: {} as AnkaiEnv, signal: noSignal });

let mock: ReturnType<typeof installMockFetch> | undefined;
afterEach(() => mock?.restore());

describe("AJR Journal", () => {
  it("reads issue, month, PDF and pages, and refuses an unknown answer", () => {
    expect(parseIssues(pageOf(MAY, JUNE))).toEqual([
      { url: `${SITE}/journal/may-1950/`, label: "May 1950", month: "1950-05", pdf: `${SITE}/wp-content/uploads/2024/11/may-1950.pdf`, pages: [2] },
      { url: `${SITE}/journal/june-1947/`, label: "June 1947", month: "1947-06", pdf: `${SITE}/wp-content/uploads/2024/11/june-1947.pdf`, pages: [1, 3] },
    ]);
    expect(parseIssues(NONE)).toEqual([]);
    expect(() => parseIssues("<main>Wartung</main>")).toThrow(/Aufbau/);
  });

  it("asks given name first in each spelling, joins the pages, oldest first, and reads few hits", async () => {
    mock = installMockFetch([
      { match: "journal_search=anna+m%C3%BCller", body: pageOf(MAY), headers: html },
      { match: "journal_search=anna+mueller", body: pageOf(card("may-1950", "May 1950", "Found on page 1"), JUNE), headers: html },
      { match: "may-1950.pdf", body: PDF },
      { match: "june-1947.pdf", status: 500, body: "" },
    ]);
    const r = await ajrAdapter.search({ name: "Müller, Anna", limit: 10 }, ctx());
    expect(r.total).toBe(2);
    expect(r.records.map((h) => [h.date, h.reference])).toEqual([["06.1947", "Seite 1, 3"], ["05.1950", "Seite 1, 2"]]);
    expect(r.records[1]!.facts![0]).toEqual({ label: "Fundstelle", value: "Seite 2: SEARCH NOTICES Dr. Anna Müller, formerly of Frankfurt, is sought by her cousin." });
    // A PDF that did not come is no claim about its text.
    expect(r.records[0]!.facts!.map((f) => f.label)).toEqual(["PDF"]);
  });

  it("opens no PDF for many hits, cuts to the years, and pages", async () => {
    const many = ["January", "February", "March", "April"].map((m) => card(`${m.toLowerCase()}-1960`, `${m} 1960`, "Found on page 4"));
    mock = installMockFetch([{ match: "/journal/?", body: pageOf(...many, MAY), headers: html }]);
    const first = await ajrAdapter.search({ name: "Probe", limit: 3 }, ctx());
    expect(first).toMatchObject({ total: 5, cursor: "3" });
    expect(first.note).toContain("seite <adresse>");
    expect((await ajrAdapter.search({ name: "Probe", limit: 3, cursor: "3" }, ctx())).records.map((r) => r.date)).toEqual(["03.1960", "04.1960"]);
    expect((await ajrAdapter.search({ name: "Probe", limit: 2, years: "1951-1970" }, ctx())).total).toBe(4);
    await ajrAdapter.search({ name: "Probe", limit: 2, years: "1960" }, ctx());
    expect(mock.calls.every((c) => c.url.includes("/journal/?"))).toBe(true);
    expect(new URL(mock.calls.at(-1)!.url).searchParams.get("journal_year")).toBe("1960");
  });

  it("tells no hits from a failure", async () => {
    mock = installMockFetch([{ match: "/journal/?", body: NONE, headers: html }]);
    expect(await ajrAdapter.search({ name: "Xqzvwrtpl", limit: 5 }, ctx())).toMatchObject({ records: [], total: 0 });
    mock.restore();
    mock = installMockFetch([{ match: "/journal/?", status: 503, body: "" }]);
    await expect(ajrAdapter.search({ name: "Probe", limit: 5 }, ctx())).rejects.toThrow(/503/);
  });

  it("reads an issue for a name, or one page of it", async () => {
    mock = installMockFetch([
      { match: "/journal/may-1950/", body: MAY, headers: html },
      { match: "may-1950.pdf", body: PDF },
      { match: "broken.pdf", body: "<html>" },
    ]);
    const issue = await readEntryPage(`${SITE}/journal/may-1950/`, ctx(), "Anna Mueller");
    expect(issue.passages).toEqual([expect.stringContaining("Seite 2: SEARCH NOTICES")]);
    expect(issue.text).toContain("[Seite 3]\nDritte Seite");
    const page = await readEntryPage(`${SITE}/wp-content/uploads/2024/11/may-1950.pdf#page=3`, ctx());
    expect(page.text).toBe("[Seite 3]\nDritte Seite");
    await expect(readEntryPage(`${SITE}/wp-content/uploads/2024/11/may-1950.pdf#page=9`, ctx())).rejects.toThrow(/nur 3 Seiten/);
    await expect(readEntryPage(`${SITE}/wp-content/uploads/2024/11/broken.pdf`, ctx())).rejects.toThrow(/etwas anderes/);
    await expect(readEntryPage(`${SITE}/events/`, ctx())).rejects.toThrow(/kein Heft/);
  });
});
