import { afterEach, describe, expect, it } from "vitest";
import { gazetteQueries, gazetteText, makeGazetteAdapter } from "../../.claude/skills/archivsuche/ankai/adapters/gazette";
import type { AnkaiEnv, Ctx } from "../../.claude/skills/archivsuche/ankai/types";
import { installMockFetch, noSignal } from "./helpers/mock-fetch";

const ctx = (): Ctx => ({ env: {} as AnkaiEnv, signal: noSignal });
const adapter = makeGazetteAdapter(0);
const asked = (text: string) => `text=${new URLSearchParams({ text }).toString().slice(5)}&`;

// Invented people in the shape of the feed.
const entry = (page: number, content: string) => ({
  id: `https://www.thegazette.co.uk/London/issue/90000/page/${page}`,
  title: `The London Gazette, Issue 90000, Page ${page}`,
  published: "1940-04-09T00:00:00",
  content: `<div><p>${content}</p></div>`,
});
const hit = (page: number) => entry(page, `…<249) Dame Ida<em class="highlight">Muster, Jan</em>; Germany; Tailor; 1, King&apos;s Road&bsol;, Leeds…`);
const feed = (total: number, ...entries: unknown[]) => ({ "f:total": String(total), ...(entries.length ? { entry: entries.length === 1 ? entries[0] : entries } : {}) });

let mock: ReturnType<typeof installMockFetch> | undefined;
afterEach(() => {
  mock?.restore();
  mock = undefined;
});

describe("The Gazette", () => {
  it("asks for the surname first, without umlauts, in each spelling", () => {
    expect(gazetteQueries("Jan Müster")).toEqual(['"muster jan"', '"muester jan"', '"jan muster"', '"jan muester"']);
    expect(gazetteQueries("Weiß, René")).toEqual(['"weiss rene"', '"rene weiss"']);
    expect(gazetteQueries("Jan Otto Muster")).toEqual(['"muster jan otto"', '"jan otto muster"']);
    expect(gazetteQueries("  ")).toEqual([]);
  });

  it("puts the answers together, each page once, and pages on only where there is more", async () => {
    mock = installMockFetch([
      { match: asked('"muster jan"'), body: feed(3, hit(1), hit(2)) },
      { match: asked('"jan muster"'), body: feed(2, hit(2), entry(3, "Top of a page")) },
    ]);
    const first = await adapter.search({ name: "Jan Muster", limit: 4 }, ctx());
    expect(first).toMatchObject({ total: 5, cursor: "2x2x0x5" });
    expect(first.note).toContain("muster jan: 3, jan muster: 2");
    expect(first.records.map((r) => r.reference)).toEqual(["Issue 90000, Seite 1", "Issue 90000, Seite 2", "Issue 90000, Seite 3"]);
    expect(first.records[0]).toMatchObject({ date: "09.04.1940", matchedIn: "details", preview: "…<249) Dame Ida Muster, Jan; Germany; Tailor; 1, King's Road, Leeds…" });
    expect(first.records[2]!.preview).toBeUndefined();
    expect(mock.calls[0]!.url).toContain("start-publish-date=1930-01-01&end-publish-date=1955-12-31");
    mock.restore();
    mock = installMockFetch([{ match: asked('"muster jan"'), body: feed(3, hit(4)) }]);
    const second = await adapter.search({ name: "Jan Muster", limit: 4, cursor: first.cursor, years: "1940" }, ctx());
    expect(second).toMatchObject({ total: 5, cursor: undefined });
    expect(second.records).toHaveLength(1);
    expect(mock.calls[0]!.url).toMatch(/1940-01-01.*1940-12-31.*results-page=2/);
  });

  it("falls back to the words anywhere on a page and says so", async () => {
    mock = installMockFetch([
      { match: asked("Jan Muster"), body: feed(9, entry(7, "Top of a page")) },
      { match: "data.json", body: feed(0) },
    ]);
    const res = await adapter.search({ name: "Jan Muster", limit: 1, place: "Leeds" }, ctx());
    expect(res).toMatchObject({ total: 9, cursor: "1x2xwx9" });
    expect(res.note).toMatch(/--ort wirkt hier nicht; die Wörter stehen nirgends nebeneinander/);
    expect(await adapter.search({ name: "Xqzvwrtpl", limit: 5 }, ctx())).toMatchObject({ total: 0, records: [], cursor: undefined });
  });

  it("repeats a 503 once and never turns a failure into no hits", async () => {
    mock = installMockFetch([{ match: "data.json", status: 503, body: { status: "503" } }]);
    await expect(adapter.search({ name: "Muster", limit: 5 }, ctx())).rejects.toThrow(/HTTP 503/);
    expect(mock.calls).toHaveLength(2);
    mock.restore();
    mock = installMockFetch([{ match: "data.json", body: {} }]);
    await expect(adapter.search({ name: "Muster", limit: 5 }, ctx())).rejects.toThrow(/ohne Trefferzahl/);
    mock.restore();
    mock = installMockFetch([{ match: "data.json", body: feed(4) }]);
    await expect(adapter.search({ name: "Muster", limit: 5 }, ctx())).rejects.toThrow(/ohne Einträge/);
  });

  it("waits between two requests", async () => {
    mock = installMockFetch([{ match: "data.json", body: feed(0) }]);
    const slow = makeGazetteAdapter(150);
    await slow.search({ name: "Muster", limit: 5 }, ctx());
    const start = Date.now();
    await slow.search({ name: "Muster", limit: 5 }, ctx());
    expect(Date.now() - start).toBeGreaterThanOrEqual(140);
  });

  it("reads only pages, and refuses an answer that is no PDF", async () => {
    await expect(gazetteText(new URL("https://www.thegazette.co.uk/notice/1"), noSignal, 0)).rejects.toThrow(/keine Seite/);
    mock = installMockFetch([{ match: "/London/issue/90000/page/1/data.pdf", body: "<html>" }]);
    await expect(gazetteText(new URL("https://www.thegazette.co.uk/London/issue/90000/page/1"), noSignal, 0)).rejects.toThrow(/statt des PDFs/);
  });
});
