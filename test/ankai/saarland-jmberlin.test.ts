import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { jmberlinAdapter, jmberlinText, parseJmberlin } from "../../.claude/skills/archivsuche/ankai/adapters/jmberlin";
import { saarlandAdapter } from "../../.claude/skills/archivsuche/ankai/adapters/saarland";
import { isAnubis } from "../../.claude/skills/archivsuche/ankai/lib/fetch-page";
import { importSaarland } from "../../.claude/skills/archivsuche/ankai/lib/saarland";
import type { AnkaiEnv, Ctx } from "../../.claude/skills/archivsuche/ankai/types";
import { noSignal } from "./helpers/mock-fetch";

vi.mock("node:timers/promises", () => ({ setTimeout: async () => undefined }));
afterEach(() => vi.unstubAllGlobals());

// Invented entries in the FAUST export's shape of 2026-05-22.
const entry = (n: number, title: string, persons: string, extra = "") =>
  `<Objekt>\r\n<Signatur_x058x_>StKpolS ${n}</Signatur_x058x_>\n<Aktenzeichen>Bsp. ${n}/1948</Aktenzeichen>\n<Titel>${title}</Titel>\n<Laufzeit>03.1946 - 08.1948</Laufzeit>\n${persons && `<Personen>${persons}</Personen>\n`}${extra}</Objekt>\n`;
const XML = `<?xml version="1.0" encoding="UTF-8"?>\n<Datenbank>\n${[
  entry(1, "Lager &quot;Muster&quot;, betrieben von der Firma Müller", ""),
  entry(
    2,
    "Müller, Erna, Lehrerin aus Musterdorf, geb. 1. Mai 1900:\\[W9]\\- Eintritt am 01.01.1934; \\[W9]\\- Amt bis 1935",
    "Müller, Erna",
    "<Letztes_x032x_Geburtsdatum>01.05.1900</Letztes_x032x_Geburtsdatum>\n<Orte>Musterdorf;</Orte>\n<Darin>Fragebogen</Darin>\n",
  ),
  entry(3, "May, Karl, und May, Ida", "May, Karl; May, Ida", "<Letztes_x032x_Geburtsdatum>01.01.1901</Letztes_x032x_Geburtsdatum>\n<Letztes_x032x_Geburtsdatum>02.02.1902</Letztes_x032x_Geburtsdatum>\n"),
  entry(4, "Mayer, Otto", "Mayer, Otto"),
].join("")}</Datenbank>`;

describe("Landesarchiv Saarland", () => {
  let dataDir: string;
  let ctx: Ctx;
  beforeAll(() => {
    dataDir = mkdtempSync(join(tmpdir(), "saarland-"));
    ctx = { env: { dataDir } as AnkaiEnv, signal: noSignal };
  });
  afterAll(() => rmSync(dataDir, { recursive: true, force: true }));

  it("says that it is not imported, and refuses a saved check page", async () => {
    await expect(saarlandAdapter.search({ name: "Müller", limit: 5 }, ctx)).rejects.toMatchObject({ state: "empty" });
    expect(() => importSaarland(dataDir, "<!DOCTYPE html><title>Establishing a secure connection</title>")).toThrow(/nicht das Findbuch/);
  });

  it("finds the person before the mention, and pages", async () => {
    expect(importSaarland(dataDir, XML)).toBe(4);
    for (const name of ["Erna Müller", "Mueller, Erna"]) {
      expect((await saarlandAdapter.search({ name, limit: 5 }, ctx)).records).toMatchObject([
        {
          sourceId: "StKpolS 2",
          personName: "Müller, Erna",
          title: "Müller, Erna, Lehrerin aus Musterdorf, geb. 1. Mai 1900",
          preview: "Eintritt am 01.01.1934; Amt bis 1935",
          birth: { date: "01.05.1900" },
          facts: expect.arrayContaining([{ label: "Enthält", value: "darin: Fragebogen" }]),
        },
      ]);
    }
    const first = await saarlandAdapter.search({ name: "Müller", limit: 1 }, ctx);
    expect(first).toMatchObject({ total: 2, cursor: "1", records: [{ sourceId: "StKpolS 2" }] });
    const second = await saarlandAdapter.search({ name: "Müller", limit: 1, cursor: "1" }, ctx);
    expect(second.records[0]).toMatchObject({ sourceId: "StKpolS 1", title: 'Lager "Muster", betrieben von der Firma Müller', matchedIn: "details" });
    expect(second.cursor).toBeUndefined();
  });

  it("gives no single birth date to a file about two people, and no Mayer for May", async () => {
    const may = await saarlandAdapter.search({ name: "May", limit: 5 }, ctx);
    expect(may.total).toBe(1);
    expect(may.records[0]!.birth).toBeUndefined();
    expect(may.records[0]!.facts).toContainEqual({ label: "Geboren", value: "01.01.1901; 02.02.1902" });
  });
});

const item = (id: number, title: string, origin: string) => `<li class="searchresult--list--item" id="ac-${id}"><div>
  <div>Inv.-Nr.: 2000/1/${id}</div>
  <div class="attr attr-default"><ul class="attr--list"><li class="attr--list-item"><a href="/gperson/jmb-pers-1/E">Erna Muster</a>;</li></ul></div>
  <A class="searchresult--title" href="/gobject/jmb-obj-${id}/Titel?se=Suche&amp;qps=q"><h2 class="searchresult--title--header">${title}<img src="x.svg" alt="" /></h2></A>
  <p class="attr attr-default"> ${origin} </p>
  <div class="attr attr-default"><label class="attr--label">Schlagworte: </label><ul class="attr--list"><li class="attr--list-item"><a href="/S">Brief</a>;</li><li class="attr--list-item"><a href="/S">Köln</a></li></ul></div></div></li>`;
const results = (total: string, items = "") => `<html><div class="search-section--hits">${total} Treffer</div><ul class="searchresult--list">${items}</ul></html>`;
// In the wording of a browser set to German: the page must be known by its script, not its text.
const WALL = `<html><title>Wir überprüfen, dass Sie kein Bot sind!</title><script id="anubis_challenge" type="application/json">{}</script></html>`;

describe("Jüdisches Museum Berlin", () => {
  const ctx: Ctx = { env: { FLARESOLVERR_URL: "http://fs/v1" } as AnkaiEnv, signal: noSignal };
  function stub(pages: string[]) {
    const commands: { cmd: string; url?: string; session?: string }[] = [];
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      if (url !== "http://fs/v1") return new Response(WALL, { headers: { "content-type": "text/html" } });
      const command = JSON.parse(init!.body as string);
      commands.push(command);
      if (command.cmd !== "request.get") return Response.json({ status: "ok" });
      return Response.json({ status: "ok", solution: { status: 200, response: pages.length > 1 ? pages.shift() : pages[0] } });
    });
    return commands;
  }

  it("reads title, date, inventory number and labelled lists", () => {
    const [letter, photo, place] = parseJmberlin(results("3", item(1, "Brief von <em>Erna</em> &amp; Karl", "Papier, Tinte, Köln 18. September 1941") + item(2, "Foto", "ca. 1935") + item(3, "Urkunde", "Köln 1920")));
    expect(letter).toMatchObject({
      sourceId: "jmb-obj-1",
      title: "Brief von Erna & Karl",
      date: "18. September 1941",
      reference: "Inv. 2000/1/1",
      landingUrl: "https://objekte.jmberlin.de/gobject/jmb-obj-1",
      facts: [
        { label: "Technik, Ort, Datierung", value: "Papier, Tinte, Köln 18. September 1941" },
        { label: "Beteiligt", value: "Erna Muster" },
        { label: "Schlagworte", value: "Brief; Köln" },
      ],
    });
    expect(photo!.date).toBe("ca. 1935");
    expect(photo!.facts!.map((f) => f.label)).toEqual(["Beteiligt", "Schlagworte"]);
    expect(place!.date).toBe("1920");
  });

  it("sits out the proof of work in one session and closes it", async () => {
    expect(isAnubis(WALL)).toBe(true);
    const commands = stub([WALL, WALL, WALL, results("1.021", item(1, "A", "1900") + item(2, "B", "1901"))]);
    const res = await jmberlinAdapter.search({ name: "Muster", limit: 1, cursor: "21" }, ctx);
    expect(res).toMatchObject({ total: 1021, cursor: "22", route: "FlareSolverr", records: [{ sourceId: "jmb-obj-2" }] });
    expect(commands.map((c) => c.cmd)).toEqual(["request.get", "sessions.create", "request.get", "request.get", "request.get", "sessions.destroy"]);
    expect(commands[0]!.url).toBe("https://objekte.jmberlin.de/Suche?q=Muster&page=2");
    expect(new Set(commands.slice(1).map((c) => c.session)).size).toBe(1);
  });

  it("calls a wall that stays a refusal, and tells no hits from a changed page", async () => {
    const commands = stub([WALL]);
    await expect(jmberlinAdapter.search({ name: "Muster", limit: 5 }, ctx)).rejects.toMatchObject({ state: "unreachable" });
    expect(commands.at(-1)!.cmd).toBe("sessions.destroy");
    stub([results("0")]);
    expect(await jmberlinAdapter.search({ name: "Muster", limit: 5 }, ctx)).toMatchObject({ total: 0, records: [] });
    stub(["<html><p>Wartung</p></html>"]);
    await expect(jmberlinAdapter.search({ name: "Muster", limit: 5 }, ctx)).rejects.toThrow(/Aufbau/);
  });

  it("reads an object page up to the comment form", () => {
    const page = `<html><div class="details--header"><h1>Foto</h1></div><div class="attr-details"><label class="attr--label">Creditline: </label><span class="attr--value"> Schenkung von Ida Muster </span></div>
      <div class="attr attr-details"><label class="attr--label">Gehört zu: </label><ul class="attr--list"><li class="attr--list-item"><a>Album</a>;</li><li class="attr--list-item"><a>Brief</a></li></ul></div>
      <div class="details_attr"><span class="attr--value">Langer Text.</span></div><hr class="comments--hr" /><label>E-Mail</label></html>`;
    expect(jmberlinText(page)).toEqual({ title: "Foto", text: "Creditline: Schenkung von Ida Muster\nGehört zu: Album; Brief\nLanger Text." });
    expect(() => jmberlinText("<h1>Fehler</h1>")).toThrow(/kein Objekt/);
  });
});
