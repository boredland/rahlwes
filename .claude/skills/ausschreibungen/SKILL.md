---
name: ausschreibungen
description: "Sammelt Ausschreibungen für Ann-Kathrin (Förderaufrufe, Preise, Residenzen, Honorar- und Werkaufträge, Stellen aus H-Soz-Kult, Museumsbund, Kulturstiftung des Bundes, EVZ u. a.), listet und filtert sie nach Frist, Quelle und Stichwort und merkt sich, was gesehen ist. Trigger: Ausschreibungen, neue Ausschreibungen, Calls, Förderungen, Stipendien, Fristen, Aufträge, was gibt es Neues an Ausschreibungen; English: calls for proposals, funding calls, open calls."
---

# Ausschreibungen

Ein Skript, eine Datei: `ausschreibungen.mjs` fragt die Quellen ab (über `sammeln.mjs`)
und speichert in `~/.orca/bots/rahlbot/ausschreibungen/cfps.json` (`--datei` ändert das).
Bis 2026-12-19 lief das als GitHub-Workflow mit Admin-Seite und Mail; beides gibt es nicht
mehr.

## Befehle

```sh
A=.claude/skills/ausschreibungen/ausschreibungen.mjs
node $A sammeln                      # alle Quellen, dauert einige Minuten (Crawl-Delay 10 s)
node $A liste --neu                  # was der letzte Lauf gefunden hat
node $A liste --ungesehen --frist-bis 2027-02-28
node $A liste --quelle h-soz-kult --stichwort Archiv
node $A gesehen 17ftkcv 17ftjtw      # IDs stehen in der Liste hinter jedem Eintrag
node $A quellen                      # Quellen, Anzahl, letzter Lauf
```

- Die Liste ist nach Frist sortiert, Einträge ohne Frist am Ende. `--json` gibt die rohen
  Einträge aus.
- Doppelte werden über die URL erkannt; abgelaufene Fristen und Aufrufe, die nicht passen
  (Call for Papers, Stipendien für Personen, Stellen außerhalb ihres Fachs), fallen beim
  Sammeln heraus. Die Regeln stehen in `sammeln.mjs`; `node test-filter.mjs` prüft sie.
- Fristen, die nur in einem PDF stehen, liest der KI-Proxy (`AI_PROXY_URL`). Ist die
  Variable nicht gesetzt, holt das Skript sie mit `gh variable get AI_PROXY_URL -R
  boredland/museumsufer`, nur im Speicher. Ohne sie fehlen nur diese Fristen.

## Weitergeben

- Nenne Titel als Link, Quelle und Frist, so wie `liste` sie ausgibt. Nichts ergänzen,
  was nicht im Eintrag steht.
- Steht über der Liste „Nicht abgefragt“, sag das dazu: Für diese Quellen heißt „nichts
  Neues“ nicht, dass es nichts gibt.
- Wenn Ann-Kathrin einen Eintrag kennt oder nicht will, markiere ihn als gesehen.
