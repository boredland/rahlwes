import { fetchPage } from "./fetch-page.ts";
import { extractFields, firstTitle } from "./arcinsys-parse.ts";
import { fetchText } from "./http.ts";
import { decodeEntities } from "./xml.ts";
import { ANNO_HOSTS, annoText } from "../adapters/anno.ts";
import { APERTUS_SITE, apertusPost } from "../adapters/apertus.ts";
import { bundesarchivText, INVENIO } from "../adapters/bundesarchiv.ts";
import { DDB_SITE, ddbText } from "../adapters/ddb.ts";
import { EPIDAT_SITE, epidatText } from "../adapters/epidat.ts";
import { GAZETTE_SITE, gazetteText } from "../adapters/gazette.ts";
import { HANAU_SITE, hanauArticle } from "../adapters/hanau.ts";
import { HEBIS_SITE, hebisText } from "../adapters/hebis.ts";
import { HOLOCAUST_CZ_SITE, victimText } from "../adapters/holocaust-cz.ts";
import { KASSEL_SITE, kasselText } from "../adapters/kassel.ts";
import { JMBERLIN_SITE, jmberlinText } from "../adapters/jmberlin.ts";
import { LAGIS_SITE, lagisEntry } from "../adapters/lagis.ts";
import { LEXIKON_SITE, lexikonText } from "../adapters/personenlexikon.ts";
import { deedText, OPENARCH_SITE } from "../adapters/openarchieven.ts";
import { OESTA_HEADERS, OESTA_SITE, oestaText } from "../adapters/oesta.ts";
import { noticeText, POP_SITE } from "../adapters/rose-valland.ts";
import { AJR_SITE, ajrText } from "../adapters/ajr.ts";
import { CJH_HOSTS, cjhText } from "../adapters/cjh.ts";
import { DIRECTORY_SITE, directoryEntry } from "../adapters/adressbuecher.ts";
import { MEMORIAL_SITE, memorialText } from "../adapters/memorial-shoah.ts";
import { NLI_SITE, nliText } from "../adapters/nli.ts";
import { agorhaText } from "../adapters/agorha.ts";
import { DODIS_SITE, dodisText } from "../adapters/dodis.ts";
import { AGORHA_SITE } from "./agorha.ts";
import { UBFFM_SITE } from "../adapters/ubffm.ts";
import { newspaperText } from "../adapters/zeitungen.ts";
import { USHMM_SITE, ushmmText } from "../adapters/ushmm.ts";
import { DES_SITE, entryText } from "../adapters/verlustlisten.ts";
import { WebSession } from "./transport.ts";
import type { Ctx } from "../types.ts";

/**
 * One entry page, read because a hit is of interest (owner, 2026-12-31: entry pages are fine
 * when chosen, never in a loop). For the sources whose search lists hits without their details:
 * Proveana, Lost Art, the Jüdisches Museum Berlin, Hessen Kassel Heritage, the Museen Hanau, Arcinsys, APERTUS, LAGIS, Epidat, the Bundesarchiv, the DDB (newspapers as OCR text), holocaust.cz, the Österreichisches Staatsarchiv, the Hessian newspapers (OCR text), the US Holocaust Memorial Museum (with transcripts), Open Archives, the French MNR list (Rose Valland), AGORHA, The Gazette (OCR text), Dodis (with the text of a document), the AJR Journal (text of the PDF), the Center for Jewish History, CompGen's directories, the Mémorial de la Shoah, the National Library of Israel (catalogue record), the casualty lists (Verlustlisten), ANNO (the lines with the name), the Frankfurter Personenlexikon and the UB Frankfurt's Digitale Sammlungen, where a page
 * with a hit is read as its OCR text. The other sources already carry their details in the hit.
 */
export interface EntryPage {
  url: string;
  route: string;
  title?: string;
  /** Readable text of the page, at most `MAX_TEXT` characters. */
  text: string;
  /** For OCR text with a name given: the passages around it. */
  passages?: string[];
  truncated?: boolean;
}

export const MAX_TEXT = 12_000;
const CONTEXT = 300;

/** Widgets of the two Drupal sites that carry no information about the entry. */
const NOISE: Record<string, true> = {
  "Quellen anzeigen": true,
  "Quellen ausblenden": true,
  Weiterlesen: true,
  "Weniger anzeigen": true,
  "Zurück": true,
  Weiter: true,
  Drucken: true,
  ",": true,
  "(": true,
  ")": true,
  ":": true,
};

export function htmlToText(html: string): { title?: string; text: string } {
  const h1 = /<h1[^>]*>([\s\S]*?)<\/h1>/.exec(html);
  const title = h1 ? decodeEntities(h1[1]!.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim() : undefined;
  // The page before the heading is the search form; after </main> come footer and menus.
  let body = h1 ? html.slice(h1.index) : html;
  const end = body.indexOf("</main>");
  if (end > 0) body = body.slice(0, end);
  const text = decodeEntities(
    body
      .replace(/<(script|style|svg|form|nav|button|noscript)\b[\s\S]*?<\/\1>/gi, " ")
      .replace(/<(?:br|\/p|\/div|\/li|\/h\d|\/dt|\/dd|\/tr)\b[^>]*>/gi, "\n")
      .replace(/<[^>]+>/g, " "),
  )
    .split("\n")
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter((l) => l && !NOISE[l])
    .join("\n");
  return { title, text };
}

/** Passages of an OCR text around each place the name (or, failing that, its longest word) occurs. */
export function passagesAround(text: string, name: string): string[] {
  const flat = text.replace(/\s+/g, " ");
  const lower = flat.toLowerCase();
  const words = name.toLowerCase().split(/\s+/).filter(Boolean);
  const candidates = [words.join(" "), ...words.filter((w) => w.length >= 4).sort((a, b) => b.length - a.length)];
  for (const needle of candidates) {
    const spans: [number, number][] = [];
    for (let i = lower.indexOf(needle); i >= 0; i = lower.indexOf(needle, i + needle.length)) {
      const span: [number, number] = [Math.max(0, i - CONTEXT), Math.min(flat.length, i + needle.length + CONTEXT)];
      const last = spans.at(-1);
      if (last && span[0] <= last[1]) last[1] = span[1];
      else spans.push(span);
    }
    if (spans.length) return spans.map(([a, b]) => `${a ? "…" : ""}${flat.slice(a, b).trim()}${b < flat.length ? "…" : ""}`);
  }
  return [];
}

function cap(page: Omit<EntryPage, "truncated">): EntryPage {
  if (page.text.length <= MAX_TEXT) return page;
  return { ...page, text: page.text.slice(0, MAX_TEXT) + " …", truncated: true };
}

export async function readEntryPage(address: string, ctx: Ctx, name?: string): Promise<EntryPage> {
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    throw new Error(`Keine Adresse: ${address}`);
  }
  const host = url.hostname.replace(/^www\./, "");

  if (host === new URL(UBFFM_SITE).hostname) {
    const pageId = /\/pageview\/(\d+)/.exec(url.pathname)?.[1];
    if (pageId) {
      // The OCR text is a plain download, outside the bot check and not barred by robots.txt.
      const text = (await fetchText(`${UBFFM_SITE}/download/fulltext/plain/${pageId}`, ctx.signal)).trim();
      if (!text) throw new Error("Diese Seite hat keinen Volltext (nicht erkannt oder ein Bild).");
      const passages = name ? passagesAround(text, name) : undefined;
      return cap({ url: url.toString(), route: "direkt", text, passages });
    }
    const page = await fetchPage(url.toString(), ctx, "UB Frankfurt");
    return cap({ url: url.toString(), route: page.route, ...htmlToText(page.text) });
  }

  if (host === "proveana.de" || host === "lostart.de") {
    const page = await fetchPage(url.toString(), ctx, host === "proveana.de" ? "Proveana" : "Lost Art");
    return cap({ url: url.toString(), route: page.route, ...htmlToText(page.text) });
  }

  if (/(^|\.)arcinsys\.[a-z-]+\.de$/.test(host)) {
    const web = new WebSession(ctx, "Arcinsys", { proxyUsable: false });
    const page = await web.fetch(url.toString());
    if (page.status !== 200) throw new Error(`Arcinsys: HTTP ${page.status}`);
    const title = firstTitle(page.text);
    const text = Object.entries(extractFields(page.text)).map(([label, value]) => `${label}: ${value.replace(/\s*Repräsentationen Typ Bezeichnung[\s\S]*$/, "")}`).join("\n");
    if (!text) throw new Error("Arcinsys: Detailseite ohne lesbare Angaben (gesperrt oder Aufbau geändert?)");
    return cap({ url: url.toString(), route: web.route ?? "direkt", title, text });
  }

  if (host === new URL(APERTUS_SITE).hostname) {
    const guid = url.searchParams.get("ID");
    if (!guid) throw new Error("APERTUS: in der Adresse fehlt die ID (…/index.php?PLINK=1&ID=…).");
    // The permalink does not say whether it is an archival unit or an emigrant.
    for (const path of ["vz_php.php", "auswand_php.php"]) {
      const { text } = htmlToText(await apertusPost(path, { GUID: guid, FLAG: "-1" }, ctx.signal));
      if (text) return cap({ url: url.toString(), route: "direkt", title: text.split("\n")[2], text });
    }
    throw new Error("APERTUS: zu dieser ID gibt es keine Verzeichnungseinheit und keinen Auswanderer (ein ganzer Bestand?).");
  }

  if (host === new URL(LAGIS_SITE).hostname) {
    const entry = /\/([a-z0-9-]+)\/alle-eintraege\/(\d+)/.exec(url.pathname);
    if (!entry) throw new Error("LAGIS: die Adresse zeigt auf keinen Eintrag (…/alle-eintraege/<nummer>).");
    return cap({ url: url.toString(), route: "direkt", ...(await lagisEntry(entry[1]!, entry[2]!, ctx.signal)) });
  }

  if (host === new URL(EPIDAT_SITE).hostname.replace(/^www\./, "")) {
    const id = url.searchParams.get("id");
    if (!id) throw new Error("Epidat: in der Adresse fehlt das Grab (…/cgi-bin/epidat?id=ffb-1).");
    return cap({ url: url.toString(), route: "lokale Kopie", ...(await epidatText(id, ctx)) });
  }

  if (host === new URL(INVENIO).hostname) {
    const id = /\/direktlink\/([0-9a-f-]{36})/.exec(url.pathname)?.[1];
    if (!id) throw new Error("Bundesarchiv: die Adresse zeigt auf keinen Eintrag (…/direktlink/<kennung>/).");
    return cap({ url: url.toString(), route: "lokale Kopie", ...bundesarchivText(id, ctx) });
  }

  if (host === new URL(DDB_SITE).hostname.replace(/^www\./, "")) {
    const issue = /\/newspaper\/item\/([A-Z0-9]{32})/.exec(url.pathname)?.[1];
    if (issue) {
      const page = await newspaperText(issue, /^\d+$/.exec(url.searchParams.get("issuepage") ?? "")?.[0] ?? "1", ctx.signal);
      return cap({ url: url.toString(), route: "direkt", ...page, passages: name ? passagesAround(page.text, name) : undefined });
    }
    const id = /\/item\/([A-Z0-9]{32})/.exec(url.pathname)?.[1];
    if (!id) throw new Error("Deutsche Digitale Bibliothek: die Adresse zeigt auf keinen Eintrag (…/item/<kennung>).");
    return cap({ url: url.toString(), route: "direkt", ...(await ddbText(id, ctx.signal)) });
  }

  if (host === new URL(JMBERLIN_SITE).hostname) {
    const page = await fetchPage(url.toString(), ctx, "Jüdisches Museum Berlin");
    return cap({ url: url.toString(), route: page.route, ...jmberlinText(page.text) });
  }

  // Kassel's special catalogues show the same objects under the same numbers.
  if (/(^|\.)museum-kassel\.de$/.test(host)) {
    const id = /^\/(\d+)\//.exec(`${url.pathname}/`)?.[1];
    if (!id || id === "0") throw new Error("Hessen Kassel Heritage: die Adresse zeigt auf kein Objekt (…/<nummer>/).");
    return cap({ url: url.toString(), route: "direkt", ...kasselText(await fetchText(`${KASSEL_SITE}/${id}/`, ctx.signal)) });
  }

  if (host === new URL(HANAU_SITE).hostname.replace(/^www\./, "")) {
    const html = await fetchText(url.toString(), ctx.signal);
    const { text } = htmlToText(hanauArticle(html));
    return cap({ url: url.toString(), route: "direkt", title: text.split("\n")[0], text });
  }

  if (host === new URL(HOLOCAUST_CZ_SITE).hostname.replace(/^www\./, "")) {
    return cap({ url: url.toString(), route: "direkt", ...victimText(await fetchText(url.toString(), ctx.signal)) });
  }

  if (host === new URL(OESTA_SITE).hostname.replace(/^www\./, "")) {
    return cap({ url: url.toString(), route: "direkt", ...oestaText(await fetchText(url.toString(), ctx.signal, OESTA_HEADERS)) });
  }

  if (host === new URL(HEBIS_SITE).hostname) {
    const page = await hebisText(url, ctx.signal);
    return cap({ url: url.toString(), route: "direkt", ...page, passages: name ? passagesAround(page.text, name) : undefined });
  }

  if (host === new URL(USHMM_SITE).hostname) {
    const id = /\/catalog\/([a-z]+\d+)/.exec(url.pathname)?.[1];
    if (!id) throw new Error("US Holocaust Memorial Museum: die Adresse zeigt auf keinen Eintrag (…/search/catalog/irn627046).");
    const page = await ushmmText(id, ctx.signal);
    return cap({ url: url.toString(), route: "direkt", ...page, passages: name ? passagesAround(page.text, name) : undefined });
  }

  if (host === new URL(OPENARCH_SITE).hostname.replace(/^www\./, "")) {
    const [, archive, id] = /^\/([a-z0-9]+):([\w-]+)/i.exec(decodeURIComponent(url.pathname)) ?? [];
    if (!archive || !id) throw new Error("Open Archives: die Adresse zeigt auf keinen Eintrag (…/<archiv>:<nummer>).");
    return cap({ url: url.toString(), route: "direkt", ...(await deedText(archive, id, name, ctx.signal)) });
  }

  if (host === new URL(POP_SITE).hostname) {
    const id = /\/notice\/(?:rose-valland|mnr)\/([\w-]+)/i.exec(url.pathname)?.[1];
    if (!id) throw new Error("Rose Valland: die Adresse zeigt auf keinen Eintrag (…/notice/rose-valland/MNR00032).");
    return cap({ url: url.toString(), route: "lokale Kopie", ...(await noticeText(id, ctx)) });
  }

  if (host === new URL(AGORHA_SITE).hostname) {
    const id = /\/ark:\/54721\/([\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12})/i.exec(url.pathname)?.[1];
    if (!id) throw new Error("AGORHA: die Adresse zeigt auf keinen Eintrag (…/ark:/54721/<kennung>).");
    const page = await agorhaText(id, ctx);
    return cap({ url: url.toString(), route: "lokale Kopie", ...page, passages: name ? passagesAround(page.text, name) : undefined });
  }

  if (host === new URL(GAZETTE_SITE).hostname.replace(/^www\./, "")) {
    const page = await gazetteText(url, ctx.signal);
    return cap({ url: url.toString(), route: "direkt", ...page, passages: name ? passagesAround(page.text, name) : undefined });
  }

  if (host === new URL(DODIS_SITE).hostname) {
    const id = /^\/(?:de\/|fr\/|it\/|en\/)?([PRS]?\d+)$/i.exec(url.pathname)?.[1]?.toUpperCase();
    if (!id) throw new Error("Dodis: die Adresse zeigt auf keine Person, Organisation und kein Dokument (dodis.ch/P25571, dodis.ch/R14057, dodis.ch/18709).");
    return cap({ url: url.toString(), route: "direkt", ...(await dodisText(id, name, ctx.signal)) });
  }

  if (host === new URL(AJR_SITE).hostname) {
    return cap({ url: url.toString(), route: "direkt", ...(await ajrText(url, name, ctx.signal)) });
  }

  if (CJH_HOSTS.includes(host)) {
    return cap({ url: url.toString(), route: "direkt", ...(await cjhText(url, ctx.signal)) });
  }

  if (host === new URL(DIRECTORY_SITE).hostname) {
    if (!/^\/entry\/[0-9a-f-]{36}$/.test(url.pathname)) throw new Error("Adressbücher: die Adresse zeigt auf keinen Eintrag (…/entry/<kennung>).");
    return cap({ url: url.toString(), route: "direkt", ...directoryEntry(await fetchText(url.toString(), ctx.signal)) });
  }

  if (host === new URL(MEMORIAL_SITE).hostname) {
    return cap({ url: url.toString(), route: "direkt", ...(await memorialText(url, ctx.signal)) });
  }

  if (host === new URL(NLI_SITE).hostname.replace(/^www\./, "")) {
    return cap({ url: url.toString(), route: "direkt", ...(await nliText(url, ctx.signal)) });
  }

  if (host === new URL(DES_SITE).hostname) {
    if (!/^\/search\/show\/\d+$/.test(url.pathname)) throw new Error("Verlustlisten: die Adresse zeigt auf keinen Eintrag (…/search/show/<nummer>).");
    return cap({ url: url.toString(), route: "direkt", ...entryText(await fetchText(url.toString(), ctx.signal)) });
  }

  if (ANNO_HOSTS.includes(host)) {
    return cap({ url: url.toString(), route: "direkt", ...(await annoText(url, name, ctx.signal)) });
  }

  if (host === new URL(LEXIKON_SITE).hostname) {
    return { url: url.toString(), route: "direkt", ...lexikonText(await fetchText(url.toString(), ctx.signal), MAX_TEXT) };
  }

  throw new Error(
    "seite liest einzelne Einträge von Proveana, Lost Art, dem Jüdischen Museum Berlin, Hessen Kassel Heritage, den Museen Hanau, Arcinsys, APERTUS, LAGIS, Epidat, dem Bundesarchiv, der DDB (auch DHM und Zeitungsseiten), holocaust.cz, dem Österreichischen Staatsarchiv, den hessischen Zeitungen (hebis), dem US Holocaust Memorial Museum, Open Archives, Rose Valland, AGORHA, The Gazette, Dodis, dem AJR Journal, dem Center for Jewish History, dem Mémorial de la Shoah, der National Library of Israel, den Verlustlisten, den Adressbüchern (CompGen), ANNO, dem Frankfurter Personenlexikon und der UB Frankfurt. Die anderen Quellen haben ihre Angaben schon im Treffer; dort die Seite im Browser öffnen.",
  );
}
