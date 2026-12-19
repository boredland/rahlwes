---
name: ebay-beobachten
description: "Sucht auf eBay.de nach Angeboten zu Familien, Personen und Orten (Fotografien, Dokumente, Postkarten, Nachlässe), speichert Suchen und meldet nur neue Angebote mit Link, Preis, Versand, Ort, Verkäufer und Auktionsende. Nur lesen, kauft und bietet nie. Trigger: eBay, bei eBay suchen, eBay beobachten, Angebote zu Familie X, Nachlass, alte Fotos kaufen, Postkarten, Auktion, Bescheid sagen wenn etwas bei eBay auftaucht; English: watch eBay, eBay listings, saved eBay search."
---

# eBay beobachten

Läuft lokal mit `ebay.mjs` (Node, ohne zusätzliche Pakete) über die eBay Browse API auf
eBay.de (Marktplatz `EBAY_DE`, Sprache Deutsch, Versandkosten nach Deutschland). Nichts davon
ist eine Änderung an der Website, nichts wird veröffentlicht.

**Nur lesen.** Das Skript kauft nicht, bietet nicht und schreibt keine Verkäufer an; die API,
die es nutzt, kann das auch nicht. Kaufen oder bieten tut Ann-Kathrin selbst über den Link.
Sag das, wenn sie dich darum bittet.

**Treffer sind Angebote Dritter.** Niemand hat sie geprüft: weder die Echtheit eines Fotos
oder Dokuments noch die Herkunft noch, ob es wirklich zu der gesuchten Familie gehört. Gib
Titel und Angaben so weiter, wie eBay sie liefert, und behaupte keine Zuordnung, die nicht im
Angebot steht.

## Schlüssel

`EBAY_APP_ID` und `EBAY_CERT_ID` stehen in `~/.config/rahlbot/ebay.env` (`NAME='wert'`; ein
anderer Pfad über `EBAY_ENV`). Diese Datei ist ein Geheimnis: nie öffnen, ausgeben, kopieren,
in eine Nachricht, ein Protokoll, einen Test oder einen Commit schreiben. Nur die beiden Namen
dürfen vorkommen. Das Skript liest sie selbst; das Zugriffstoken bleibt nur im Speicher.

## Einmal suchen

```sh
E=.claude/skills/ebay-beobachten/ebay.mjs
node $E suche "Familie Fleisch Frankfurt"
node $E suche "Postkarte Frankfurt 1930" --standort DE --preis-max 30 --format auktion
node $E suche "Nachlass Rothschild" --kategorien      # zeigt Kategorie-Nummern zum Eingrenzen
node $E suche "Nachlass Rothschild" --kategorie <Nummer> --seite 2
```

Filter (für `suche` und `speichern`):

| Option | Werte |
| --- | --- |
| `--preis-min`, `--preis-max` | Euro, z. B. `--preis-max 40` |
| `--zustand` | `neu`, `gebraucht`, `unbekannt` |
| `--format` | `sofortkauf` oder `auktion` (ohne: beides) |
| `--kategorie` | eBay-Kategorie-Nummer(n), mit Komma; die Nummern liefert `--kategorien`, nicht raten |
| `--standort` | `DE` oder `EU` (Artikelstandort; ohne: weltweit) |
| `--sortierung` | `neueste` (Standard), `endet`, `preis`, `preis-ab`, `relevanz` |

- Die Ausgabe nennt die Gesamtzahl der Angebote und welcher Ausschnitt gezeigt wird.
  `--limit` (bis 200, Standard 50) und `--seite` blättern; eBay liefert höchstens die ersten
  10.000 Treffer, darüber die Suche enger fassen.
- Bei Auktionen stehen aktuelles Gebot, Zahl der Gebote und das **Ende** (deutsche Zeit) dabei.
- `--json` gibt die Rohantwort mit aus.
- Suchbegriffe wie bei eBay: mehrere Wörter müssen alle vorkommen. Familiennamen, die auch
  Wörter sind (Fleisch, Wolf), mit Ort oder Gattung kombinieren („Fleisch Fotografie
  Frankfurt“), sonst kommen Tausende fremde Angebote.

## Suchen beobachten

```sh
node $E speichern --name "Fleisch" --begriff "Familie Fleisch" --standort EU
node $E liste
node $E entfernen --name "Fleisch"
node $E pruefen                  # alle gespeicherten Suchen
node $E pruefen --name "Fleisch" # nur eine
```

Gespeichert wird in `~/.orca/bots/rahlbot/ebay-beobachten/suchen.json` (mit `--datei`
änderbar), daneben der Tageszähler `aufrufe.json`. Eine Suche ändern heißt: entfernen und neu
speichern (dann beginnt sie mit einem neuen Ausgangsstand).

So vergleicht `pruefen`:

- Jede Suche läuft nach „neueste zuerst“, bis zu 2 Seiten mit je 200 Angeboten (`--seiten`).
  Werden es mehr, sagt die Ausgabe „Nur die neuesten … verglichen“.
- Ein Angebot ist neu, wenn seine eBay-Artikelnummer (itemId) für diese Suche noch nie da
  war. Der **erste** Lauf einer neuen Suche setzt nur den Ausgangsstand und nennt die Anzahl:
  melde diese Angebote nicht als neu.
- Gemeldet wird je neuem Angebot: Titel als Link, Preis, Versand, Ort, Verkäufer mit
  Bewertung (wenn eBay sie mitschickt), bei Auktionen das Ende, und die Foto-URL.

## Wenn eBay nicht antwortet

| Zustand | heißt |
| --- | --- |
| `NICHT EINGERICHTET (…)` | Schlüsseldatei fehlt oder eBay lehnt die Schlüssel ab (HTTP 401/403); Jonas Bescheid geben |
| `NICHT ERREICHBAR (…)` | eBay ist ausgefallen (5xx), hat nicht in 30 s geantwortet oder etwas Unerwartetes geschickt |
| `LIMIT (…)` | Tageskontingent erschöpft (HTTP 429 oder Quota-Meldung) oder die eigene Grenze von 4.500 Aufrufen pro Tag erreicht |

- Ein Fehlschlag ist **nie** „nichts Neues“. Die Suche wird dann nicht verglichen, ihr Stand
  bleibt, wie er war; was in der Zwischenzeit eingestellt wurde, kommt beim nächsten
  erfolgreichen Lauf als neu heraus. Schreib Ann-Kathrin z. B. „eBay war heute nicht
  erreichbar, ich sehe morgen wieder nach“.
- Scheitert eine von mehreren Seiten, gilt die ganze Suche als nicht gelaufen.
- Exit-Code 3 heißt: mindestens eine Suche ohne Antwort.
- Die Meldung nennt HTTP-Status und eBays eigenen Text, nie die Schlüssel.

## Grenzen

- eBay erlaubt der Browse API standardmäßig 5.000 Aufrufe pro Tag (UTC). Ein `pruefen` kostet
  je Suche 1 bis 3 Aufrufe (Token plus Seiten); das Skript hört bei 4.500 von sich aus auf.
- Nur eBay.de. Angebote, die nur auf anderen eBay-Seiten stehen und nicht nach Deutschland
  versenden, fehlen.
- Beendete und verkaufte Angebote liefert die Browse API nicht.

## Wöchentlich oder täglich

Der Lauf ist `node .claude/skills/ebay-beobachten/ebay.mjs pruefen` im Repo. Auktionen enden
oft nach 7 Tagen; für Suchen nach Auktionen ist täglich besser als wöchentlich. Ohne neue
Angebote und ohne Ausfall reicht eine kurze Zeile; Ausfälle immer melden.
