#!/usr/bin/env node
// Durchsuchbare PDF und Text aus Scans, auch Handschrift. Anleitung: SKILL.md daneben.

import { readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, extname, join } from "node:path";
import { parseArgs } from "node:util";
import { groesse, parseEingabe } from "../pdf-zusammenfuehren/lib.mjs";
import * as o from "./lib.mjs";

const HILFE = `Aufruf:
  node ocr.mjs vorbereiten [--ordner DIR] [--schrift ${Object.keys(o.SCHRIFTEN).join("|")}] [--sprache deu] [--ohne-tesseract] datei.pdf [bild.jpg datei2.pdf:3-5 …]
  node ocr.mjs stand DIR [--anzahl 3] [--json]
  node ocr.mjs lupe DIR SEITE [--teile 2] [--spalten 1]
  node ocr.mjs markieren DIR SEITE leer|nicht-leer|geprueft      (oder: markieren DIR leerseiten-gesehen)
  node ocr.mjs pruefen DIR [--schwelle 0.1]
  node ocr.mjs zusammenbauen DIR [--ausgabe PFAD-OHNE-ENDUNG] [--titel T] [--unvollstaendig] [--ueberschreiben]`;

const { values: a, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    ordner: { type: "string" },
    schrift: { type: "string", default: "gemischt" },
    sprache: { type: "string", default: "deu" },
    "ohne-tesseract": { type: "boolean" },
    "max-kante": { type: "string", default: "2000" },
    "leer-schwelle": { type: "string", default: "0.002" },
    anzahl: { type: "string", default: "3" },
    teile: { type: "string", default: "2" },
    spalten: { type: "string", default: "1" },
    schwelle: { type: "string", default: "0.1" },
    ausgabe: { type: "string" },
    titel: { type: "string" },
    unvollstaendig: { type: "boolean" },
    ueberschreiben: { type: "boolean" },
    json: { type: "boolean" },
    hilfe: { type: "boolean", short: "h" },
  },
});
const [befehl, ...rest] = positionals;
const DATEN = process.env.HANDSCHRIFT_OCR_DATEN ?? join(homedir(), ".orca/bots/rahlbot/handschrift-ocr");

function zeigeStand(ordner, plan, anzahl) {
  const z = o.zusammenfassung(plan);
  console.log(`Ordner: ${ordner}`);
  console.log(`Schrift: ${plan.schrift} (${plan.schriftText}); ${plan.seitenzahl} Seiten: ${z.offen} offen, ${z.transkribiert} transkribiert, ${z["geprüft"]} geprüft, ${z.leer} leer`);
  const leer = plan.seiten.filter((s) => s.leer).map((s) => s.nr);
  if (leer.length) {
    console.log(`Als leer erkannt: Seite ${leer.join(", ")}`);
    if (!plan.leerseitenGesehen) {
      console.log(`  NOCH NICHT BESTÄTIGT. Ansehen: ${plan.leerseitenBilder.map((b) => join(ordner, b)).join(", ")}`);
      console.log(`  Steht doch etwas darauf: markieren ${ordner} <seite> nicht-leer. Sonst: markieren ${ordner} leerseiten-gesehen`);
    }
  }
  const mitText = plan.seiten.filter((s) => s.vorhandenerText > 20).map((s) => s.nr);
  if (mitText.length) {
    console.log(`Seite ${mitText.join(", ")} hat schon eine Textebene (digital erstellt oder schon einmal erkannt). Ist sie gut, braucht es keine Transkription; prüfen mit: pdftotext -f N -l N ${join(ordner, "quelle.pdf")} -`);
  }
  const n = o.naechste(plan, anzahl);
  if (!n.length) {
    console.log(z.offen ? "" : "Alle Seiten sind transkribiert. Weiter mit „pruefen“, dann „zusammenbauen“.");
    return;
  }
  console.log(`\nNächster Stapel (${n.length}):`);
  for (const s of n) {
    console.log(`  Seite ${s.nr}: lesen ${join(ordner, s.bild)}`);
    console.log(`           schreiben ${join(ordner, s.text)}`);
    const t = s.tesseract;
    if (t?.konfidenz !== undefined) {
      const brauchbar = ["maschine", "druck", "formular"].includes(plan.schrift) || t.konfidenz >= 80;
      console.log(brauchbar
        ? `           Entwurf ${join(ordner, `${o.stamm(s.nr)}.tesseract.txt`)} (Tesseract, Konfidenz ${t.konfidenz}, ${t.zeilen.length} Zeilen): Zeile für Zeile am Bild prüfen`
        : `           (Tesseract-Konfidenz ${t.konfidenz}: Entwurf unbrauchbar, selbst lesen)`);
    }
  }
}

try {
  if (!befehl || a.hilfe) {
    console.log(HILFE);
  } else if (befehl === "vorbereiten") {
    if (!rest.length) throw new o.Fehler("Keine Datei angegeben.");
    const eingaben = o.quellenAusArgs(rest, parseEingabe);
    const ordner = a.ordner ?? join(DATEN, `${basename(eingaben[0].name, extname(eingaben[0].name)).replace(/[^\p{L}\p{N}._-]+/gu, "_")}-${new Date().toISOString().slice(0, 16).replace(/[-:T]/g, "")}`);
    const plan = await o.vorbereiten(eingaben, {
      ordner,
      schrift: a.schrift,
      sprache: a.sprache,
      maxKante: Number(a["max-kante"]),
      leerSchwelle: Number(a["leer-schwelle"]),
      mitTesseract: !a["ohne-tesseract"],
      melde: (m) => console.log(m),
    });
    console.log(`\nArbeitsplan: ${join(ordner, "plan.json")}\n`);
    zeigeStand(ordner, plan, Number(a.anzahl));
  } else if (befehl === "stand") {
    const [ordner] = rest;
    const plan = o.aktualisiere(ordner, o.ladePlan(ordner));
    o.speicherePlan(ordner, plan);
    if (a.json) console.log(JSON.stringify(plan, null, 1));
    else zeigeStand(ordner, plan, Number(a.anzahl));
  } else if (befehl === "lupe") {
    const [ordner, nr] = rest;
    for (const p of await o.lupe(ordner, Number(nr), { teile: Number(a.teile), spalten: Number(a.spalten) })) console.log(p);
  } else if (befehl === "markieren") {
    const [ordner, nr, was] = rest;
    const plan = o.ladePlan(ordner);
    if (nr === "leerseiten-gesehen") plan.leerseitenGesehen = true;
    else {
      const s = plan.seiten.find((x) => x.nr === Number(nr));
      if (!s) throw new o.Fehler(`Seite ${nr} gibt es nicht.`);
      if (was === "leer") s.leer = true;
      else if (was === "nicht-leer") s.leer = false;
      else if (was === "geprueft") {
        o.aktualisiere(ordner, plan);
        if (s.status === "offen" || s.status === "leer") throw new o.Fehler(`Seite ${nr} hat noch keinen Text.`);
        s.geprueft = true;
        s.geprueftStand = statSync(join(ordner, s.text)).mtimeMs;
      } else throw new o.Fehler("markieren: leer, nicht-leer oder geprueft");
    }
    o.speicherePlan(ordner, o.aktualisiere(ordner, plan));
    console.log("gespeichert");
  } else if (befehl === "pruefen") {
    const [ordner] = rest;
    const plan = o.aktualisiere(ordner, o.ladePlan(ordner));
    o.speicherePlan(ordner, plan);
    const schwelle = Number(a.schwelle);
    const offen = plan.seiten.filter((s) => s.status === "offen").map((s) => s.nr);
    console.log(offen.length ? `Fehlt noch: Seite ${offen.join(", ")}` : "Alle Seiten haben Text (oder sind leer).");
    if (!plan.leerseitenGesehen) console.log(`Leere Seiten noch nicht bestätigt: ${plan.leerseitenBilder.join(", ")}`);
    const fertig = plan.seiten.filter((s) => s.marken);
    const nach = fertig.filter((s) => s.marken.anteil > schwelle || s.marken.unleserlich > 0).sort((x, y) => y.marken.anteil - x.marken.anteil);
    console.log(`\nZur Nachprüfung (Anteil unsicher > ${schwelle * 100} % oder unleserliche Stellen): ${nach.length ? "" : "keine"}`);
    for (const s of nach) {
      const m = s.marken;
      console.log(`  Seite ${s.nr}: ${Math.round(m.anteil * 100)} % unsicher (${m.fragezeichen} × [?], ${m.unleserlich} × [unleserlich], ${m.woerter} Wörter)${s.geprueft ? ", schon geprüft" : ""}`);
    }
    for (const s of fertig) {
      const text = s.hinweise ?? [];
      const zeilenText = s.marken.woerter ? null : "kein einziges Wort";
      const vergleich = s.tesseract?.zeilen?.length ?? s.zeilen?.length;
      for (const h of [...text, zeilenText].filter(Boolean)) console.log(`  Hinweis Seite ${s.nr}: ${h}`);
      if (vergleich && plan.schrift !== "kurrent") {
        const n = readFileSync(join(ordner, s.text), "utf8").split("\n").filter((z) => z.trim()).length;
        if (n < vergleich * 0.6) console.log(`  Hinweis Seite ${s.nr}: ${n} Zeilen Text, im Bild etwa ${vergleich}. Ausgelassen?`);
      }
    }
    const gesamt = fertig.reduce((acc, s) => ({ w: acc.w + s.marken.woerter, f: acc.f + s.marken.fragezeichen, u: acc.u + s.marken.unleserlich }), { w: 0, f: 0, u: 0 });
    console.log(`\nGesamt: ${gesamt.w} Wörter, ${gesamt.f} × [?], ${gesamt.u} × [unleserlich]`);
  } else if (befehl === "zusammenbauen") {
    const [ordner] = rest;
    const r = await o.zusammenbauen(ordner, {
      ausgabe: a.ausgabe,
      titel: a.titel,
      ueberschreiben: a.ueberschreiben,
      unvollstaendig: a.unvollstaendig,
    });
    console.log(`${r.pfade.pdf}: ${r.seiten} Seiten, ${groesse(r.groessePdf)}`);
    console.log(r.pfade.txt);
    console.log(r.pfade.md);
    console.log(`Textebene je Zeile gesetzt nach: Tesseract-Zeilen ${r.lagen.tesseract} Seiten, Bildzeilen ${r.lagen.bild}, gleichmäßig verteilt ${r.lagen.verteilt}`);
    if (r.offen.length) console.log(`UNVOLLSTÄNDIG: Seite ${r.offen.join(", ")} ohne Text.`);
    if (r.fehlendeZeichen.length) console.log(`Zeichen ohne Glyphe in der Schrift, in der Textebene als ? (in .txt/.md richtig): ${r.fehlendeZeichen.join(" ")}`);
    console.log(r.abweichend.length
      ? `WARNUNG: Auf Seite ${r.abweichend.join(", ")} liest ein PDF-Viewer einen anderen Text als die Transkription.`
      : "Geprüft: Der Text jeder Seite lässt sich aus der PDF wieder herauslesen.");
  } else {
    throw new o.Fehler(`Unbekannter Befehl „${befehl}“.\n${HILFE}`);
  }
} catch (e) {
  console.error(e instanceof o.Fehler ? `Fehler: ${e.message}` : e);
  process.exit(1);
}
