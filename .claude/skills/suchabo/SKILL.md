---
name: suchabo
description: "Speichert Archivsuchen nach Personen und prüft sie wöchentlich auf neue Treffer (alle Quellen der Archivsuche: EHRI, Arcinsys Hessen, Niedersachsen, Schleswig-Holstein und Mecklenburg-Vorpommern, APERTUS Rheinland-Pfalz, Landesarchiv Saarland, Bundesarchiv, weitere Landesarchive über die DDB, LAGIS Hessen, Epidat, Frankfurter Personenlexikon, Gedenkbuch, Shoah-Memorial Frankfurt, Yad Vashem, holocaust.cz (Theresienstadt), Oorlogsbronnen und Open Archives (Niederlande), Verlustlisten Erster Weltkrieg, historische Adressbücher, Flüchtlinge in der Schweiz, Dodis, Österreichisches Staatsarchiv, US Holocaust Memorial Museum, Mémorial de la Shoah, Jüdisches Museum Frankfurt, Kalliope, Arolsen und die Sammlungen wie Historisches Museum Frankfurt, Center for Jewish History (Leo Baeck Institute, YIVO), National Library of Israel, Israel Museum, Städel, Museum Angewandte Kunst, Hessen Kassel Heritage, Museen Hanau, Jüdisches Museum Berlin, Deutsches Historisches Museum, weitere Museen über die DDB, UB Frankfurt mit Compact Memory, Proveana, Lost Art, Rose Valland und AGORHA (Frankreich), museum-digital, Europeana, Internet Archive). Trigger: Suche abonnieren, Suche speichern, Suchabo, Bescheid sagen wenn es Neues gibt, gespeicherte Suchen, wöchentlich nachsehen, neue Treffer; English: saved search, watch the archives, notify me about new results."
---

# Suchabo

Gespeicherte Suchen über die lokale Archivsuche. Gesucht wird mit dem Modul des Skills
[archivsuche](../archivsuche/SKILL.md) (`archivsuche.mjs`), direkt auf diesem Rechner;
dessen Regeln zu Zugängen, FlareSolverr und Treffern gelten hier genauso. Lies ihn, wenn
du ihn in diesem Gespräch noch nicht gelesen hast.

Gespeichert wird in `~/.orca/bots/rahlbot/suchabos/suchabos.json` (mit `--datei` änderbar).
Nicht unter `memory/`: dort liegen nur Markdown-Notizen.

## Befehle

```sh
S=.claude/skills/suchabo/search-watch.mjs
node $S liste
node $S speichern --name "Fleisch" --begriff "Sally Fleisch" [--quellen arolsen,gedenkbuch] \
                  [--keywords Frankfurt] [--geburt 1901] [--tod 1942]
node $S entfernen --name "Fleisch"
node $S pruefen                  # alle Suchen
node $S pruefen --name "Fleisch" # nur eine
```

- `--name` ist ein kurzer Name für die Suche, eindeutig; `--begriff` ist der gesuchte Name.
- Ohne `--quellen` werden alle Quellen durchsucht (bis auf die zwei unten), auch solche, die später dazukommen. Die IDs
  liefert `node .claude/skills/archivsuche/search.mjs --quellen`; unbekannte lehnt
  `speichern` ab.
- Die NSDAP-Kartei (`nsdap-kartei`) läuft in einem Suchabo nur, wenn sie in `--quellen`
  steht. Speichere sie nur, wenn Ann-Kathrin das ausdrücklich so möchte; „alle Quellen“
  heißt ohne sie.
- Auch die Zeitungen (`zeitungen`, `hebis`, `anno`) laufen nur mit, wenn sie in `--quellen` stehen: dort kommen ständig
  Zeitungen dazu, und fast jede Woche gäbe es neue Namensvettern. Ebenso `gazette`: dort kommt für die alten Jahre kaum etwas dazu, und jede
  Anfrage braucht 10 s Abstand.
- `--keywords`, `--geburt`, `--tod` filtern nicht, sie schärfen nur die Sortierung.

## Wie „pruefen“ vergleicht

- Je Suche werden alle Seiten abgerufen, bis zu 10 (`--seiten`), mit 100 Treffern je Quelle
  und Seite. Wird die Grenze erreicht, sagt die Ausgabe das.
- Ein Treffer ist Quelle plus Id (ersatzweise Quelle plus Link). Neu ist, was diese Quelle
  für diese Suche noch nie geliefert hat.
- Der erste erfolgreiche Lauf einer Quelle setzt nur den Ausgangsstand und nennt die Anzahl.
  Melde diese Treffer nicht als neu.
- Eine Quelle, die **nicht eingerichtet**, **nicht erreichbar** oder **leer** war, wird nicht
  verglichen und behält ihren alten Stand. Die Ausgabe nennt sie als Ausfall; gib das so
  weiter („Arolsen war diese Woche nicht erreichbar“), nie als „nichts Neues“. Was dort in
  der Zwischenzeit dazukam, erscheint beim nächsten erfolgreichen Lauf.
- Durchsucht eine Quelle auf einmal mehr Angaben zu denselben Objekten (Historisches Museum
  Frankfurt, wenn Objektseiten nachgeladen wurden), übernimmt der nächste Lauf die dadurch
  gefundenen Treffer, ohne sie als neu zu melden, und nennt nur ihre Zahl.
- Endet der Lauf mit Exit-Code 3, ist mindestens eine Quelle oder Suche ausgefallen.

## Weitergeben

Neue Treffer mit Name als Link, Quelle, Bestand und Signatur, wie das Skript sie ausgibt.
Es sind Findmittel-Metadaten: nichts ergänzen, keine Zuordnung zu einer Person behaupten, die
im Treffer nicht steht (siehe archivsuche, „Was die Treffer sind“).

## Wöchentlich

Der Lauf ist `node .claude/skills/suchabo/search-watch.mjs pruefen` im Repo, einmal pro
Woche. Ohne neue Treffer und ohne Ausfall reicht eine kurze Zeile; Ausfälle immer melden.
