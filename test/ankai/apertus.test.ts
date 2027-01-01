import { afterEach, describe, expect, it, vi } from "vitest";
import { apertusAdapter, apertusQuery, parseBuckets } from "../../.claude/skills/archivsuche/ankai/adapters/apertus";
import { takeTurns } from "../../.claude/skills/archivsuche/ankai/lib/take-turns";
import { readEntryPage } from "../../.claude/skills/archivsuche/ankai/lib/entry-page";
import type { AnkaiEnv, Ctx } from "../../.claude/skills/archivsuche/ankai/types";
import { noSignal } from "./helpers/mock-fetch";

const ctx: Ctx = { env: {} as AnkaiEnv, signal: noSignal };
afterEach(() => vi.unstubAllGlobals());

/** APERTUS answers in ISO-8859-1, and its two requests differ only in the form, not the URL. */
function stub(answer: (path: string, form: URLSearchParams) => string) {
  const calls: { path: string; form: URLSearchParams }[] = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const call = { path: new URL(url).pathname.slice(1), form: new URLSearchParams(init.body as string) };
    calls.push(call);
    return new Response(Buffer.from(answer(call.path, call.form), "latin1"));
  });
  return calls;
}

// Invented hits in the markup of 2027-01-01.
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const group = (archive: string, kind: string, count: number) =>
  `<button class='bccordion'><span class='from'>|</span><span class='to'>Gruppe (${count})</span></button>\n<div id=${archive}${kind} data-panel=${kind} class='listpanelb'></div>`;
const OVERVIEW = `<button class='accordion'><span class='to'>Landeshauptarchiv Koblenz (4) </span></button>
${group("LHAKO", "BE", 1)}${group("LHAKO", "VE", 3)}${group("LASP", "VE", 1)}${group("LASP", "AW", 1)}`;
const EMPTY = "<div>Auswahl</div><h2>Keine Ergebnisse für Ihre Suchanfrage!</h2>";
const BOLD = "class='simplelist' style='font-weight: bold;font-size:1.1em;'";
const hit = (n: number, archive: string, type: string, body: string) => `<div class='thead'><div class='tcheckhead'><input name=CHK0 value="${id(n)}"></input></div>
<div class='tclickhead' id='X0' onclick=showVE("${id(n)}",2)>
${archive}<span style='float:right;'>${type}</span></br>Best. 441  Nr. ${n}
</div>
</div>
<div class='tclicktext'><div>${body}</div></div>`;

const rows = (form: URLSearchParams) => {
  const start = Number(form.get("start"));
  const list = Array.from({ length: Number(form.get("rows")) }, (_, i) => start + i);
  if (form.get("archiv") === "LASP" && form.get("panel") === "AW") return hit(300, "Landesarchiv Speyer", "Auswanderer", `<div ${BOLD}> Beispiel Erna</div><div class='simplelist'> 04.05.1857</div>`);
  if (form.get("archiv") === "LASP") return hit(200, "Landesarchiv Speyer", "Foto", `<div ${BOLD}> Privatbesitz Muster</div><div ${BOLD}> Erna Beispiel im Garten</div><div class=1> 1930</div>`);
  if (form.get("panel") === "BE") return hit(400, "Landeshauptarchiv Koblenz", "Bestand", `<div ${BOLD}> Nachlass Beispiel</div><div class='simplelist'> 12 Akten</div>`);
  return list.map((n) => hit(100 + n, "Landeshauptarchiv Koblenz", "Sachakte", `<img src='images/pdf_s.png'><div ${BOLD}> Gewerbe der Frau Müller</div><div class=1> 01.01.1935 - 31.12.1938</div>`)).join("\n");
};

describe("APERTUS (Rheinland-Pfalz)", () => {
  it("joins words with AND and asks for both umlaut spellings", () => {
    expect(apertusQuery("Ernst Müller")).toBe("Ernst AND (Müller OR Mueller)");
    expect(apertusQuery('"Beispiel", (Erna) AND')).toBe("Beispiel AND Erna AND and");
    expect(apertusQuery("  ")).toBe("");
  });

  it("takes the archives and kinds in turn, without gaps or repeats across pages", () => {
    const all = takeTurns([3, 1, 2], 0, 10).map((t) => `${t.bucket}${t.index}`);
    expect(all).toEqual(["00", "10", "20", "01", "21", "02"]);
    expect([...takeTurns([3, 1, 2], 0, 4), ...takeTurns([3, 1, 2], 4, 4)].map((t) => `${t.bucket}${t.index}`)).toEqual(all);
  });

  it("maps units, photographs, emigrants and holdings, decoding ISO-8859-1", async () => {
    const calls = stub((path, form) => (path === "queryfacet.php" ? OVERVIEW : rows(form)));
    const res = await apertusAdapter.search({ name: "Beispiel", limit: 4 }, ctx);
    expect(calls[1]!.form.get("bestand")).toBe("");
    expect(res).toMatchObject({ total: 6, cursor: "4" });
    expect(res.records.map((r) => r.sourceId)).toEqual([id(100), id(200), id(300), id(400)]);
    expect(res.records[0]).toMatchObject({
      title: "Gewerbe der Frau Müller",
      date: "01.01.1935 - 31.12.1938",
      documentType: "Sachakte",
      holdingInstitution: "Landeshauptarchiv Koblenz",
      reference: "Best. 441 Nr. 100",
      landingUrl: `https://apertus.rlp.de/index.php?PLINK=1&ID=${id(100)}`,
      facts: [{ label: "Digitalisat", value: "online" }],
    });
    expect(res.records[1]).toMatchObject({ title: "Erna Beispiel im Garten", date: "1930", facts: [{ label: "Vorlage", value: "Privatbesitz Muster" }] });
    expect(res.records[2]).toMatchObject({ personName: "Beispiel Erna", date: "04.05.1857", documentType: "Auswandererdatenbank" });
    expect(res.records[3]).toMatchObject({ title: "Nachlass Beispiel", preview: "12 Akten", date: undefined });

    const rest = await apertusAdapter.search({ name: "Beispiel", limit: 4, cursor: "4" }, ctx);
    expect(rest.records.map((r) => r.sourceId)).toEqual([id(101), id(102)]);
    expect(rest.cursor).toBeUndefined();
  });

  it("tells no hits from a page it cannot read", async () => {
    stub(() => EMPTY);
    expect(await apertusAdapter.search({ name: "Xqz", limit: 5 }, ctx)).toMatchObject({ records: [], total: 0 });
    expect(() => parseBuckets("<h1>Wartung</h1>")).toThrow(/Trefferübersicht/);
    stub((path) => (path === "queryfacet.php" ? OVERVIEW : "<p>Fehler</p>"));
    await expect(apertusAdapter.search({ name: "Beispiel", limit: 5 }, ctx)).rejects.toThrow(/Trefferliste/);
  });

  it("reads one entry, trying the emigrants when it is no archival unit", async () => {
    const calls = stub((path) => (path === "vz_php.php" ? "" : "<p>Landesarchiv Speyer</p><p>Bestand 1</p><p>Beispiel Erna</p><div>Wohnort</div><div>Köln</div>"));
    const page = await readEntryPage(`https://apertus.rlp.de/index.php?PLINK=1&ID=${id(300)}`, ctx);
    expect(calls.map((c) => c.path)).toEqual(["vz_php.php", "auswand_php.php"]);
    expect(page).toMatchObject({ title: "Beispiel Erna", text: "Landesarchiv Speyer\nBestand 1\nBeispiel Erna\nWohnort\nKöln" });
  });

  it("never asks for two lists at once, because the server mixes up parallel answers", async () => {
    let open = 0;
    let most = 0;
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      most = Math.max(most, ++open);
      await new Promise((resolve) => setTimeout(resolve, 2));
      open--;
      return new Response(Buffer.from(url.endsWith("queryfacet.php") ? OVERVIEW : rows(new URLSearchParams(init.body as string)), "latin1"));
    });
    expect((await apertusAdapter.search({ name: "Beispiel", limit: 6 }, ctx)).records.length).toBeGreaterThan(2);
    expect(most).toBe(1);
  });
});
