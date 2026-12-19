---
name: archivsuche
description: "Durchsucht die Archivsuche der Website (EHRI, Arcinsys, Bundesarchiv Gedenkbuch, Shoah-Memorial Frankfurt, Yad Vashem, Jüdisches Museum Frankfurt, Kalliope, Arolsen) nach einer Person und gibt Treffer mit Links aus. Trigger: Archivsuche, Archivrecherche, Quellen suchen, in den Archiven nachsehen, Findmittel zu einer Person, Gedenkbuch, Arolsen, Yad Vashem; English: archive search, search the archives for a person."
---

# Archivsuche

Die Suche läuft auf der Website, im Worker unter `/api/admin/ankai/` (Code in `src/ankai/`).
Eine Suchmaske gibt es nicht mehr; dieser Skill ist der Zugang. Das Skript fragt die
Endpunkte per HTTP ab und gibt Markdown mit Links aus.

## Ablauf

1. Quellen lesen, immer zuerst, denn die Liste kommt aus `src/ankai/providers.ts` und kann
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
   ihn), `--json` (rohe Antwort), `--base http://localhost:4321` für `npm run dev`.
   `--keywords` filtert nicht, es sortiert nur.

3. Treffer weitergeben: Name als Link, Quelle, Bestand und Signatur. Unter „Selbst
   weitersuchen“ stehen Matricula und NARA, die nur verlinkt, nicht durchsucht werden.

4. Die Quellenzeilen immer mitlesen. Jede Quelle steht dort mit genau einem Zustand:

   | Zeile | heißt |
   | --- | --- |
   | `N Treffer` | durchsucht, mit Treffern |
   | `durchsucht, keine Treffer` | durchsucht, die Quelle hat nichts dazu |
   | `NICHT EINGERICHTET (…)` | auf der Website fehlt eine Einstellung, meist ein Schlüssel; Jonas Bescheid geben |
   | `NICHT ERREICHBAR (…)` | das Archiv ist ausgefallen, hat nicht rechtzeitig geantwortet oder seine Seite geändert |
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

## Zugang und Token

Der Guard in `src/middleware.ts` verlangt das Cookie `keystatic-gh-access-token` mit einem
GitHub-Token, das Push-Recht auf `boredland/rahlwes` hat (geprüft bei GitHub, eine Minute
gemerkt). Das Skript holt es mit `gh auth token` und schickt es nur in diesem Cookie.

- Das Token niemals ausgeben, in Dateien schreiben, in Befehle tippen oder an andere
  Dienste schicken. Kein `curl` mit eingesetztem Token in Antworten.
- `401` heißt: `gh` ist nicht angemeldet oder das Konto hat kein Push-Recht. Dann nicht
  herumprobieren, sondern Jonas Bescheid geben.
