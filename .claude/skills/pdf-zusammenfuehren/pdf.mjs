#!/usr/bin/env node
// PDFs zusammenführen, teilen, drehen, Seiten entfernen. Anleitung: SKILL.md daneben.

import { readFileSync, mkdirSync, existsSync } from "node:fs";
import { basename, extname, join } from "node:path";
import { parseArgs } from "node:util";
import * as p from "./lib.mjs";

const HILFE = `Aufruf:
  node pdf.mjs zusammenfuehren -o ziel.pdf [--titel T] [--keine-lesezeichen] [--ueberschreiben] a.pdf b.pdf:1-3,7 scan.jpg …
  node pdf.mjs teilen quelle.pdf -o ordner [--je N | --bereiche 1-3,4-9] [--ueberschreiben]
  node pdf.mjs drehen quelle.pdf -o ziel.pdf --seiten 2,4-5 --grad 90 [--ueberschreiben]
  node pdf.mjs entfernen quelle.pdf -o ziel.pdf --seiten 3-4 [--ueberschreiben]
  node pdf.mjs info datei.pdf …`;

const { values: o, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    o: { type: "string", short: "o" },
    titel: { type: "string" },
    "keine-lesezeichen": { type: "boolean" },
    ueberschreiben: { type: "boolean" },
    je: { type: "string" },
    bereiche: { type: "string" },
    seiten: { type: "string" },
    grad: { type: "string" },
    hilfe: { type: "boolean", short: "h" },
  },
});
const [befehl, ...dateien] = positionals;

async function lade(pfad) {
  const bytes = readFileSync(pfad);
  if (p.dateityp(bytes) !== "pdf") throw new p.Fehler(`${pfad} ist keine PDF.`);
  const r = await p.ladePdf(bytes, basename(pfad));
  r.hinweise.forEach((h) => console.log(`Hinweis: ${h}`));
  return r.doc;
}

function ausgabe(pfad, doc, bytes) {
  const n = p.schreibe(pfad, bytes, { ueberschreiben: o.ueberschreiben });
  console.log(`${pfad}: ${doc.getPageCount()} Seite${doc.getPageCount() === 1 ? "" : "n"}, ${p.groesse(n)}`);
}

const ziel = () => {
  if (!o.o) throw new p.Fehler("Ziel fehlt: -o <datei>");
  return o.o;
};

try {
  if (!befehl || o.hilfe) {
    console.log(HILFE);
  } else if (befehl === "zusammenfuehren") {
    const out = ziel();
    if (!dateien.length) throw new p.Fehler("Keine Eingaben angegeben.");
    if (existsSync(out) && !o.ueberschreiben) throw new p.Fehler(`${out} gibt es schon. Anderen Namen wählen oder --ueberschreiben angeben.`);
    const eingaben = dateien.map((a) => {
      const { pfad, seiten } = p.parseEingabe(a);
      return { name: basename(pfad), bytes: readFileSync(pfad), seiten };
    });
    const { doc, lesezeichen, hinweise } = await p.zusammenfuehren(eingaben, {
      titel: o.titel,
      lesezeichen: !o["keine-lesezeichen"],
    });
    hinweise.forEach((h) => console.log(`Hinweis: ${h}`));
    ausgabe(out, doc, await doc.save());
    for (const l of lesezeichen) console.log(`  Lesezeichen S. ${l.seite + 1}: ${l.titel}`);
  } else if (befehl === "teilen") {
    const doc = await lade(dateien[0]);
    const ordner = ziel();
    mkdirSync(ordner, { recursive: true });
    const stamm = basename(dateien[0], extname(dateien[0]));
    for (const t of await p.teilen(doc, { je: o.je, bereiche: o.bereiche })) {
      const name = t.von === t.bis ? `${stamm}_S${t.von}.pdf` : `${stamm}_S${t.von}-${t.bis}.pdf`;
      ausgabe(join(ordner, name), t.doc, await t.doc.save());
    }
  } else if (befehl === "drehen") {
    const doc = await lade(dateien[0]);
    if (!o.seiten || !o.grad) throw new p.Fehler("drehen braucht --seiten und --grad");
    p.drehen(doc, p.parseSeiten(o.seiten, doc.getPageCount()), Number(o.grad));
    ausgabe(ziel(), doc, await doc.save());
  } else if (befehl === "entfernen") {
    const doc = await lade(dateien[0]);
    if (!o.seiten) throw new p.Fehler("entfernen braucht --seiten");
    const neu = await p.entfernen(doc, p.parseSeiten(o.seiten, doc.getPageCount()));
    ausgabe(ziel(), neu, await neu.save());
  } else if (befehl === "info") {
    for (const d of dateien) {
      const bytes = readFileSync(d);
      const typ = p.dateityp(bytes);
      if (typ !== "pdf") {
        console.log(`${d}: ${typ ? `Bild (${typ.toUpperCase()})` : "unbekannter Dateityp"}, ${p.groesse(bytes.length)}`);
        continue;
      }
      const doc = await lade(d);
      const marken = p.leseLesezeichen(doc);
      console.log(`${d}: ${doc.getPageCount()} Seiten, ${p.groesse(bytes.length)}, Titel: ${doc.getTitle() ?? "(keiner)"}`);
      for (const m of marken) console.log(`  Lesezeichen S. ${m.seite}: ${m.titel}`);
    }
  } else {
    throw new p.Fehler(`Unbekannter Befehl „${befehl}“.\n${HILFE}`);
  }
} catch (e) {
  console.error(e instanceof p.Fehler ? `Fehler: ${e.message}` : e);
  process.exit(1);
}
