import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { execFile } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

/** The `ausschreibungen` skill's list and seen commands on a temp file; `sammeln` needs the network. */
const run = promisify(execFile);
const script = fileURLToPath(new URL("../.claude/skills/ausschreibungen/ausschreibungen.mjs", import.meta.url));

let dir: string;
let file: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "ausschreibungen-"));
  file = join(dir, "cfps.json");
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const entry = (id: string, deadline: string, extra: Record<string, unknown> = {}) => ({
  id,
  title: `Aufruf ${id}`,
  source: "h-soz-kult",
  url: `https://example.org/${id}`,
  date: "2026-12-01",
  deadline,
  remote: false,
  description: `Beschreibung ${id}`,
  first_seen: "2026-12-01",
  ...extra,
});

async function cli(...args: string[]) {
  try {
    return (await run(process.execPath, [script, ...args, "--datei", file])).stdout;
  } catch (error) {
    return (error as { stdout: string }).stdout; // exit 2 for unknown ids still prints the result
  }
}

describe("ausschreibungen", () => {
  beforeEach(() => {
    const run = "2026-12-19T05:00:00.000Z";
    writeFileSync(
      file,
      JSON.stringify({
        version: 1,
        letzterLauf: { zeit: run, neu: 1, entfernt: 0, quellen: 14, fehler: [{ quelle: "h-net", fehler: "fetch failed" }] },
        eintraege: [
          entry("a", "31.03.2027", { source: "evz", description: "Erinnerungskultur, Archiv" }),
          entry("b", "15.01.2027", { gefunden: run }),
          entry("c", ""),
        ],
      }),
    );
  });

  it("sorts by deadline, filters, and names sources the last run could not reach", async () => {
    const all = await cli("liste");
    expect(all).toMatch(/H-Net Announcements: fetch failed/);
    expect(all.indexOf("Aufruf b")).toBeLessThan(all.indexOf("Aufruf a"));
    expect(all.indexOf("Aufruf a")).toBeLessThan(all.indexOf("Aufruf c")); // no deadline last

    const ids = async (...args: string[]) => (JSON.parse(await cli("liste", "--json", ...args)) as { id: string }[]).map((e) => e.id);
    expect(await ids("--neu")).toEqual(["b"]);
    expect(await ids("--frist-bis", "2027-02-01")).toEqual(["b"]);
    expect(await ids("--quelle", "evz")).toEqual(["a"]);
    expect(await ids("--stichwort", "archiv")).toEqual(["a"]);
  });

  it("marks entries as seen and leaves them out of --ungesehen", async () => {
    expect(await cli("gesehen", "a", "x")).toMatch(/1 als gesehen markiert\. Unbekannt: x\./);
    const stored = JSON.parse(readFileSync(file, "utf8"));
    expect(stored.eintraege[0].gesehen).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect((JSON.parse(await cli("liste", "--json", "--ungesehen")) as { id: string }[]).map((e) => e.id)).toEqual(["b", "c"]);
  });

  it("names every source's state, and which ones were not answers", async () => {
    const stored = JSON.parse(readFileSync(file, "utf8"));
    stored.letzterLauf = {
      zeit: "2026-12-19T10:22:00.000Z",
      neu: 2,
      entfernt: 0,
      quellen: 4,
      fehler: [{ quelle: "h-net", fehler: "HTTP 429" }],
      zustaende: [
        { quelle: "evz", zustand: "ok", gelesen: 3, passend: 2, neu: 2 },
        { quelle: "icom", zustand: "keine-passenden", gelesen: 12, passend: 0, neu: 0 },
        { quelle: "kulturstiftung-bund", zustand: "leer", gelesen: 0, passend: 0, neu: 0 },
        { quelle: "h-net", zustand: "fehler", gelesen: 0, passend: 0, neu: 0, fehler: "HTTP 429" },
      ],
    };
    writeFileSync(file, JSON.stringify(stored));
    const out = await cli("quellen");
    expect(out).toMatch(/Stiftung EVZ \(Erinnerungskultur\): 2 passend, 2 neu \(3 gelesen\)/);
    expect(out).toMatch(/ICOM Deutschland: abgefragt, nichts Passendes \(12 gelesen\)/);
    expect(out).toMatch(/Kulturstiftung des Bundes: LEER/);
    expect(out).toMatch(/H-Net Announcements: NICHT ERREICHBAR \(HTTP 429\)/);
    expect(out).toMatch(/Nicht abgefragt \(2 von 4 Quellen\):\*\* Kulturstiftung des Bundes, H-Net Announcements\./);
  });
});
