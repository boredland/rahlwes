---
name: archivsuche
description: "Durchsucht Archive lokal (EHRI, Arcinsys, Bundesarchiv Gedenkbuch, Shoah-Memorial Frankfurt, Yad Vashem, Jüdisches Museum Frankfurt, Kalliope, Arolsen) nach einer Person und gibt Treffer mit Links aus. Trigger: Archivsuche, Archivrecherche, Quellen suchen, in den Archiven nachsehen, Findmittel zu einer Person, Gedenkbuch, Arolsen, Yad Vashem; English: archive search, search the archives for a person."
---

# Archivsuche

Die Suche läuft lokal auf diesem Rechner: `search.mjs` ruft den Code in `ankai/` direkt
auf (Node, ohne Website, ohne Anmeldung) und gibt Markdown mit Links aus. Bis 2026-12-19
war sie eine API im Worker der Website; die gibt es nicht mehr.

## FlareSolverr (einmal starten)

Arcinsys, Yad Vashem und Arolsen sind Web-Abläufe mit Sitzung. Sie gehen zuerst direkt;
blockt eine Seite mit einer Prüfung („Just a moment…“), holt ein lokaler FlareSolverr die
Cookies, und erst danach wird der fetch-proxy versucht (nur für Yad Vashem, die anderen
verlieren dort ihre Sitzung).

```sh
cd .claude/skills/archivsuche && docker compose up -d   # läuft danach dauerhaft weiter
curl -s localhost:8191/v1 -H 'content-type: application/json' -d '{"cmd":"sessions.list"}'
```

Er braucht im Leerlauf etwa 120 MB und ist nur an `127.0.0.1:8191` gebunden.
Läuft er nicht, steht das in der Fehlermeldung der betroffenen Quelle; die anderen Quellen
suchen trotzdem.

## Ablauf

1. Quellen lesen, immer zuerst, denn die Liste kommt aus `ankai/providers.ts` und kann
   sich ändern:

   ```sh
   node .claude/skills/archivsuche/search.mjs --quellen
   ```

2. Suchen, nach Name, mit Quellen nur, wenn der Wunsch sie eingrenzt:

   ```sh
   node .claude/skills/archivsuche/search.mjs "Sally Fleisch"
   node .claude/skills/archivsuche/search.mjs "Sally Fleisch" --sources arolsen,gedenkbuch --keywords Frankfurt
   ```

   Weitere Optionen: `--expand` (Namensvarianten über die GND), `--birth`/`--death`
   (Jahre, schärfen die Sortierung), `--limit`, `--cursor` (nächste Seite, das Skript nennt
   ihn), `--timeout` (Sekunden je Quelle, Standard 60), `--json` (rohe Antwort).
   `--keywords` filtert nicht, es sortiert nur. Steht hinter einer Quelle „(über
   FlareSolverr)“ oder „(über fetch-proxy)“, kam sie nur auf diesem Umweg durch.

3. Treffer weitergeben: Name als Link, Quelle, Bestand und Signatur. Unter „Selbst
   weitersuchen“ stehen Matricula und NARA, die nur verlinkt, nicht durchsucht werden.

4. Die Quellenzeilen immer mitlesen. Jede Quelle steht dort mit genau einem Zustand:

   | Zeile | heißt |
   | --- | --- |
   | `N Treffer` | durchsucht, mit Treffern |
   | `durchsucht, keine Treffer` | durchsucht, die Quelle hat nichts dazu |
   | `NICHT EINGERICHTET (…)` | eine Einstellung fehlt; Jonas Bescheid geben |
   | `NICHT ERREICHBAR (…)` | das Archiv ist ausgefallen, hat nicht rechtzeitig geantwortet, blockt (die Meldung nennt jeden versuchten Weg) oder hat seine Seite geändert |
   | `LEER (…)` | die lokale Kopie (Gedenkbuch) hat keine Einträge, der CSV-Import fehlt |

   Nur die ersten beiden sind Antworten. Bei den anderen drei sag ausdrücklich, dass diese
   Quelle **nicht** durchsucht wurde; das Skript schreibt dann „Nicht durchsucht: …“ darunter.
   Melde das nie als „nichts gefunden“.

## Quellen (Stand 2026-12)

| ID | Quelle |
| --- | --- |
| `ehri` | EHRI Portal |
| `arcinsys` | Arcinsys (Hessen) |
| `gedenkbuch` | Bundesarchiv Gedenkbuch (lokale Kopie, nur so aktuell wie der letzte CSV-Import) |
| `shoah-ffm` | Shoah-Memorial Frankfurt |
| `yadvashem` | Yad Vashem, Shoah Names |
| `jmf-collection` | Jüdisches Museum Frankfurt, Sammlung |
| `kalliope` | Kalliope-Verbund |
| `arolsen` | Arolsen Archives |

Maßgeblich ist, was `--quellen` liefert. Die Deutsche Digitale Bibliothek wurde am
2026-12-19 entfernt. Arcinsys und Yad Vashem brauchen den fetch-proxy (`FETCH_PROXY_TOKEN`).

Suchen, die regelmäßig wiederholt werden sollen, speichert der Skill
[suchabo](../suchabo/SKILL.md).

## Was die Treffer sind

- Treffer sind **Findmittel-Metadaten**: ein Verzeichniseintrag, dass eine Akte oder ein
  Eintrag existiert, mit Titel, Signatur und haltender Institution. Sie sind nicht die
  Quelle selbst und belegen keine Biografie.
- Nichts erfinden, nichts ergänzen. Lebensdaten, Orte, Verfolgungsschicksal und
  Verwandtschaft nur so, wie sie im Treffer stehen, und mit der Quelle dazu. Ein gleicher
  Name ist nicht dieselbe Person; sag, woran eine Zuordnung hängt (Geburtsdatum, Ort), oder
  dass sie offen ist.
- Für den Inhalt verweist du auf den Link zur haltenden Institution.
- Die Daten betreffen Opfer der NS-Verfolgung. Behandle sie entsprechend und gib sie nicht
  an Dritte weiter.

## Gedenkbuch einlesen

Das Gedenkbuch des Bundesarchivs wird nicht live abgefragt, sondern aus einem CSV-Export
gelesen. Jemand mit Browser sucht unter https://apps.bundesarchiv.de/gedenkbuch/ (ein
breiter Nachname genügt), klickt „Als CSV exportieren“, und dann:

```sh
node .claude/skills/archivsuche/search.mjs gedenkbuch-import Gedenkbuch_Ergebnisliste.csv
```

Die Kopie liegt in `~/.orca/bots/rahlbot/archivsuche/archivsuche.sqlite`. Erneut einlesen
ist unschädlich, gleiche Einträge werden aktualisiert.

## Zugänge

Keine Anmeldung nötig. Nur der fetch-proxy, der letzte Ausweg, braucht ein Token: aus
`FETCH_PROXY_TOKEN` oder, wenn nicht gesetzt, zur Laufzeit per
`gh variable get FETCH_PROXY_TOKEN -R boredland/intensive-dance`. Es lebt nur im Speicher
des Prozesses: niemals ausgeben, in Dateien schreiben oder in Befehle tippen.

Zum Fehlersuchen: `ARCHIVSUCHE_WEG=flaresolverr` oder `ARCHIVSUCHE_WEG=fetch-proxy` vor den
Aufruf setzen, dann gehen Arcinsys, Yad Vashem und Arolsen nur diesen Weg.
