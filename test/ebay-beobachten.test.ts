import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { execFile } from "node:child_process";
import { createServer, type IncomingMessage, type Server } from "node:http";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import * as lib from "../.claude/skills/ebay-beobachten/lib.mjs";

/**
 * The `ebay-beobachten` skill without eBay: a local HTTP server plays the token and the
 * Browse endpoints, the CLI is pointed at it, and the keys are made-up values that must
 * never show up in any output.
 */
const run = promisify(execFile);
const script = fileURLToPath(new URL("../.claude/skills/ebay-beobachten/ebay.mjs", import.meta.url));
const FAKE_APP = "Fake-Test-PRD-appid000000";
const FAKE_CERT = "PRD-certsecret-0000-1111";

type Handler = (req: IncomingMessage, url: URL) => { status: number; body: unknown };
let handler: Handler;
let requests: { path: string; headers: IncomingMessage["headers"]; body: string }[];
let server: Server;
let base: string;

beforeAll(async () => {
  server = createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      const url = new URL(req.url!, "http://x");
      requests.push({ path: url.pathname + url.search, headers: req.headers, body });
      const r = handler(req, url);
      res.writeHead(r.status, { "content-type": "application/json" });
      res.end(JSON.stringify(r.body));
    });
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  const addr = server.address();
  base = `http://127.0.0.1:${typeof addr === "object" && addr ? addr.port : 0}`;
});
afterAll(() => new Promise<void>((ok) => server.close(() => ok())));

let dir: string;
let store: string;
let keys: string;
let items: unknown[];
let total: number | undefined;

const item = (id: string, extra: Record<string, unknown> = {}) => ({
  itemId: `v1|${id}|0`,
  title: `Postkarte ${id}`,
  itemWebUrl: `https://www.ebay.de/itm/${id}`,
  price: { value: "12.50", currency: "EUR" },
  buyingOptions: ["FIXED_PRICE"],
  shippingOptions: [{ shippingCostType: "FIXED", shippingCost: { value: "1.80", currency: "EUR" } }],
  itemLocation: { postalCode: "603**", city: "Frankfurt", country: "DE" },
  seller: { username: "sammler", feedbackPercentage: "99.8", feedbackScore: 1234 },
  image: { imageUrl: `https://i.ebayimg.com/${id}.jpg` },
  ...extra,
});

function okHandler(): Handler {
  return (_req, url) => {
    if (url.pathname === "/identity/v1/oauth2/token") return { status: 200, body: { access_token: "tok-1", expires_in: 7200 } };
    const offset = Number(url.searchParams.get("offset") ?? 0);
    const limit = Number(url.searchParams.get("limit") ?? 50);
    return {
      status: 200,
      body: { total: total ?? items.length, offset, limit, itemSummaries: items.slice(offset, offset + limit) },
    };
  };
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "ebay-"));
  store = join(dir, "bot", "suchen.json");
  keys = join(dir, "ebay.env");
  writeFileSync(keys, `EBAY_APP_ID='${FAKE_APP}'\nEBAY_CERT_ID='${FAKE_CERT}'\n`);
  requests = [];
  items = [];
  total = undefined;
  handler = okHandler();
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

async function ebay(...args: string[]): Promise<{ out: string; code: number }> {
  const env = { ...process.env, EBAY_ENV: keys, EBAY_API_BASE: base, EBAY_AUTH_BASE: base };
  let out: string;
  let code = 0;
  try {
    const r = await run(process.execPath, [script, ...args, "--datei", store], { env });
    out = r.stdout + r.stderr;
  } catch (error) {
    const e = error as { stdout: string; stderr: string; code: number };
    out = e.stdout + e.stderr;
    code = e.code;
  }
  // The secret rule: neither key nor the Basic header derived from them may be printed.
  const basic = Buffer.from(`${FAKE_APP}:${FAKE_CERT}`).toString("base64");
  for (const secret of [FAKE_APP, FAKE_CERT, basic]) expect(out).not.toContain(secret);
  return { out, code };
}

describe("lib", () => {
  it("reads quoted keys and names only the missing one", () => {
    expect(lib.readKeys(keys)).toEqual({ appId: FAKE_APP, certId: FAKE_CERT });
    writeFileSync(keys, `EBAY_APP_ID='${FAKE_APP}'\n`);
    let error: { state: string; message: string } | undefined;
    try {
      lib.readKeys(keys);
    } catch (e) {
      error = e as typeof error;
    }
    expect(error?.state).toBe("not-configured");
    expect(error?.message).toContain("EBAY_CERT_ID");
    expect(error?.message).not.toContain(FAKE_APP);
  });

  it("builds the filter string eBay expects", () => {
    const filter = lib.normalizeFilters({ preisMin: "5", preisMax: "40,5", zustand: "gebraucht", format: "auktion", standort: "eu", kategorie: "914" });
    const p = new URLSearchParams(lib.searchParams({ begriff: "Familie Fleisch", filter, limit: 500, offset: 20 }));
    expect(p.get("q")).toBe("Familie Fleisch");
    expect(p.get("filter")).toBe("price:[5..40.5],priceCurrency:EUR,conditions:{USED},buyingOptions:{AUCTION},itemLocationRegion:EUROPEAN_UNION");
    expect(p.get("category_ids")).toBe("914");
    expect(p.get("sort")).toBe("newlyListed");
    expect(p.get("limit")).toBe("200");
    expect(p.get("offset")).toBe("20");
    expect(new URLSearchParams(lib.searchParams({ begriff: "x", filter: { preisMax: 10, standort: "DE" } })).get("filter")).toBe(
      "price:[..10],priceCurrency:EUR,itemLocationCountry:DE",
    );
    expect(() => lib.normalizeFilters({ zustand: "kaputt" })).toThrow();
    expect(() => lib.normalizeFilters({ preisMin: 50, preisMax: 10 })).toThrow();
  });

  it("classifies errors into the three states", () => {
    expect(lib.classify(429, { errors: [{ errorId: 2001, message: "Too many requests" }] }, "Suche").state).toBe("limit");
    expect(lib.classify(500, { errors: [{ message: "Daily call limit reached" }] }, "Suche").state).toBe("limit");
    expect(lib.classify(401, { error: "invalid_client", error_description: "client authentication failed" }, "Token").message).toBe(
      "Token: HTTP 401, eBay: invalid_client: client authentication failed",
    );
    expect(lib.classify(401, {}, "Token").state).toBe("not-configured");
    expect(lib.classify(503, "Service Unavailable", "Suche").state).toBe("unreachable");
  });

  it("keeps the token until a minute before it expires", async () => {
    let t = 0;
    let tokens = 0;
    const fetch = async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("oauth2")) tokens++;
      return new Response(JSON.stringify(url.includes("oauth2") ? { access_token: `t${tokens}`, expires_in: 7200 } : { total: 0 }), { status: 200 });
    };
    const c = lib.createClient({ keys: { appId: "a", certId: "b" }, fetch, now: () => t });
    await c.search({ begriff: "x" });
    t = 7_000_000;
    await c.search({ begriff: "x" });
    expect(tokens).toBe(1);
    t = 7_150_000;
    await c.search({ begriff: "x" });
    expect(tokens).toBe(2);
  });

  it("shows auctions with current bid and end time", () => {
    const o = lib.offer(
      item("9", { buyingOptions: ["AUCTION"], currentBidPrice: { value: "3.00", currency: "EUR" }, bidCount: 2, itemEndDate: "2026-12-24T17:00:00.000Z" }),
    );
    const md = lib.offerMarkdown(o);
    expect(md).toContain("[Postkarte 9](https://www.ebay.de/itm/9)");
    expect(md).toContain("3,00 € (Auktion, 2 Gebote)");
    expect(md).toContain("endet 24.12.2026, 18:00 Uhr");
    expect(md).toContain("Versand: 1,80 €");
    expect(md).toContain("Verkäufer: sammler (99,8 % positiv, 1234 Bewertungen)");
    expect(md).toContain("Foto: https://i.ebayimg.com/9.jpg");
  });
});

describe("cli", () => {
  it("searches once with marketplace, language and token, and pages", async () => {
    items = [item("1"), item("2"), item("3")];
    const { out, code } = await ebay("suche", "Postkarte Frankfurt 1930", "--limit", "2", "--standort", "DE");
    expect(code).toBe(0);
    expect(out).toContain("3 Angebote, hier 1–2.");
    expect(out).toContain("[Postkarte 1](https://www.ebay.de/itm/1)");
    expect(out).toContain("Weiter mit --seite 2.");
    const search = requests.find((r) => r.path.startsWith("/buy/browse/v1/item_summary/search"))!;
    expect(search.headers["x-ebay-c-marketplace-id"]).toBe("EBAY_DE");
    expect(search.headers["accept-language"]).toBe("de-DE");
    expect(search.headers.authorization).toBe("Bearer tok-1");
    const token = requests.find((r) => r.path.startsWith("/identity"))!;
    expect(token.body).toContain("scope=https%3A%2F%2Fapi.ebay.com%2Foauth%2Fapi_scope");
    expect(token.body).toContain("grant_type=client_credentials");

    const page2 = await ebay("suche", "Postkarte Frankfurt 1930", "--limit", "2", "--seite", "2");
    expect(page2.out).toContain("hier 3–3.");
  });

  it("reports missing keys as NICHT EINGERICHTET without calling eBay", async () => {
    rmSync(keys);
    const { out, code } = await ebay("suche", "x");
    expect(code).toBe(3);
    expect(out).toContain("NICHT EINGERICHTET");
    expect(requests).toHaveLength(0);
  });

  it("sets a baseline, then reports only new offers", async () => {
    await ebay("speichern", "--name", "Fleisch", "--begriff", "Familie Fleisch", "--format", "auktion");
    items = [item("1"), item("2")];
    const first = await ebay("pruefen");
    expect(first.code).toBe(0);
    expect(first.out).toContain("Ausgangsstand gesetzt: 2 Angebote");
    expect(first.out).not.toContain("[Postkarte 1]");

    items = [item("3"), item("1"), item("2")];
    const second = await ebay("pruefen");
    expect(second.out).toContain("1 neu (3 Angebote insgesamt)");
    expect(second.out).toContain("[Postkarte 3]");
    expect(second.out).not.toContain("[Postkarte 1]");

    const json = JSON.parse((await ebay("pruefen", "--json")).out);
    expect(json.suchen[0]).toMatchObject({ name: "Fleisch", zustand: "ok", neu: [] });
    const searches = requests.filter((r) => r.path.includes("item_summary"));
    expect(decodeURIComponent(searches.at(-1)!.path)).toContain("buyingOptions:{AUCTION}");
  });

  it("does not touch the stand when eBay fails, so nothing is lost", async () => {
    await ebay("speichern", "--name", "F", "--begriff", "Fleisch");
    items = [item("1")];
    await ebay("pruefen");
    const before = readFileSync(store, "utf8");

    items = [item("2"), item("1")];
    for (const [status, word] of [
      [429, "LIMIT"],
      [503, "NICHT ERREICHBAR"],
      [401, "NICHT EINGERICHTET"],
    ] as const) {
      handler = (_req, url) =>
        url.pathname.startsWith("/identity")
          ? { status: 200, body: { access_token: "tok", expires_in: 7200 } }
          : { status, body: { errors: [{ errorId: 1, message: "kaputt" }] } };
      const { out, code } = await ebay("pruefen");
      expect(code).toBe(3);
      expect(out).toContain(word);
      expect(out).toContain("Das ist kein „nichts Neues“");
      expect(readFileSync(store, "utf8")).toBe(before);
    }

    handler = okHandler();
    const after = await ebay("pruefen");
    expect(after.out).toContain("[Postkarte 2]");
  });

  it("fails the whole search when a later page fails", async () => {
    await ebay("speichern", "--name", "F", "--begriff", "Fleisch");
    items = Array.from({ length: 250 }, (_, i) => item(String(i)));
    await ebay("pruefen");
    const before = readFileSync(store, "utf8");
    items = [item("neu"), ...items];
    const ok = okHandler();
    handler = (req, url) => (url.searchParams.get("offset") === "200" ? { status: 500, body: {} } : ok(req, url));
    const { code } = await ebay("pruefen");
    expect(code).toBe(3);
    expect(readFileSync(store, "utf8")).toBe(before);
  });

  it("caps the pages and says so", async () => {
    await ebay("speichern", "--name", "F", "--begriff", "Fleisch");
    items = Array.from({ length: 450 }, (_, i) => item(String(i)));
    await ebay("pruefen");
    items = [item("neu"), ...items];
    const { out } = await ebay("pruefen", "--seiten", "1");
    expect(out).toContain("1 neu");
    expect(out).toContain("Nur die neuesten 200 verglichen");
  });

  it("stops at its own daily budget", async () => {
    const counter = join(dir, "bot", "aufrufe.json");
    await ebay("speichern", "--name", "F", "--begriff", "Fleisch");
    writeFileSync(counter, JSON.stringify({ datum: new Date().toISOString().slice(0, 10), aufrufe: lib.DAILY_BUDGET }));
    const { out, code } = await ebay("pruefen");
    expect(code).toBe(3);
    expect(out).toContain("LIMIT");
    expect(requests).toHaveLength(0);
  });

  it("saves, lists and removes searches", async () => {
    expect((await ebay("speichern", "--name", "A", "--begriff", "Rothschild", "--preis-max", "50")).code).toBe(0);
    expect((await ebay("speichern", "--name", "a", "--begriff", "x")).code).toBe(2);
    expect((await ebay("liste")).out).toContain("**A**: „Rothschild“ (Preis 0–50 €");
    expect((await ebay("entfernen", "--name", "A")).out).toContain("Entfernt");
    expect((await ebay("liste")).out).toContain("Keine gespeicherten Suchen");
  });
});
