---
name: ia-leihen
description: "Leiht Bücher aus der Leihbibliothek des Internet Archive (archive.org, 1 Stunde oder 14 Tage), durchsucht den Volltext eines geliehenen Buchs, holt einzelne Seiten zum Lesen, zeigt laufende Ausleihen und gibt zurück. Trigger: Internet Archive ausleihen, Buch leihen, archive.org Buch lesen, im Buch nachsehen, Seite aus dem Buch, steht in dem Buch etwas über, Ausleihe zurückgeben; English: borrow from Internet Archive, Open Library loan, read a page of a borrowed book."
---

# Bücher im Internet Archive leihen

Läuft lokal mit `ia.mjs` (Node, ohne zusätzliche Pakete) über die Schnittstellen, die auch der
Leser auf archive.org benutzt. Es leiht mit **Jonas' privatem Konto** (`@boredland`), nicht mit
Ann-Kathrins. Nichts davon ist eine Änderung an der Website.

## Was erlaubt ist und was nicht

- **Erlaubt:** ausleihen, im Text suchen, einzelne Seiten holen, um sie zu lesen und Ann-Kathrin
  eine Stelle abzutippen, zusammenzufassen oder als Bild zu zeigen.
- **Nicht erlaubt:** ein geliehenes Buch ganz oder in großen Teilen speichern, als PDF
  zusammensetzen oder weitergeben. Das umgeht den Kopierschutz der Ausleihe; das verbieten die
  Nutzungsbedingungen des Internet Archive und § 95a UrhG. Bittet jemand darum, lehne ab und
  biete die Stelle an, um die es geht. Deshalb holt das Skript höchstens 20 Seiten auf einmal
  und löscht beim Zurückgeben alle geholten Seiten.
- Was du aus einem Buch weitergibst, ist ein Zitat: mit Titel, Autor, Jahr und Seitenzahl.

## Zugang

`IA_EMAIL` und `IA_PASSWORD` stehen in `~/.config/rahlbot/internet-archive.env` (`NAME='wert'`,
anderer Pfad über `IA_ENV`). Diese Datei ist ein Geheimnis: nie öffnen, ausgeben, kopieren oder
in eine Nachricht, ein Protokoll oder einen Commit schreiben. Das Skript meldet sich bei jedem
Aufruf neu an; die Cookies bleiben im Speicher. Meldet es „Anmeldung abgelehnt“, sag Jonas
Bescheid; er setzt die Werte mit `~/.orca/bots/rahlbot/bin/geheimnis-setzen internet-archive …`.

## Ablauf

```sh
I=.claude/skills/ia-leihen/ia.mjs
node $I suche "Frankfurt Juden 1933"              # nur die Leihbibliothek (collection:inlibrary)
node $I status https://archive.org/details/<id>   # leihbar? 1 Stunde / 14 Tage? Warteliste?
node $I leihen <id>                               # 1 Stunde; --14-tage für die lange Ausleihe
node $I im-buch <id> "Rothschild"                 # Treffer mit Blatt und gedruckter Seite
node $I seiten <id> 112-114                       # Blätter als JPEG, Pfade werden ausgegeben
node $I seiten <id> --seite 87                    # nach gedruckter Seitenzahl
node $I verlaengern <id>                          # 1-Stunden-Ausleihe um eine Stunde
node $I ausgeliehen                               # alle laufenden Ausleihen des Kontos
node $I zurueckgeben <id>                         # zurück, geholte Seiten werden gelöscht
```

- Die Bücher im Internet Archive allgemein (auch frei lesbare) findet die `archivsuche`
  (`internetarchive`, `ia-volltext`); `suche` hier zeigt nur, was man leihen muss.
- **Erst `im-buch`, dann `seiten`.** Die Suche nennt das Blatt; hol nur die Seiten um den Treffer
  und lies sie selbst (Read auf die JPEG-Datei). Das OCR der Suche ist roh; zitiert wird nach dem
  Bild.
- „Blatt“ ist die Nummer des Scans (1 = erstes Bild). Die gedruckte Seitenzahl steht dahinter,
  wenn das Internet Archive sie kennt; bei mehrbändigen Werken laufen sie oft durch.
- **Die 1-Stunden-Ausleihe reicht fast immer.** Nimm `--14-tage` nur, wenn das Buch über Tage
  gebraucht wird; dann ist das Exemplar für andere gesperrt. Das Konto hat höchstens 10 Bücher
  zugleich.
- **Gib jedes Buch zurück, wenn die Frage beantwortet ist**, auch die 1-Stunden-Ausleihe: Erst
  dann sind die geholten Seiten gelöscht. Prüf am Ende mit `ausgeliehen`.
- Ist ein Buch verliehen („Gerade nicht leihbar“), sag es und frag, ob du es später versuchen
  sollst. Auf die Warteliste setzt das Skript nicht.
- Seiten liegen in `~/.orca/bots/rahlbot/ia-leihen/seiten/<id>/` (anderer Ort über `IA_SEITEN`).
  Schick Ann-Kathrin ein Seitenbild nur, wenn sie die Stelle sehen will, mit `orca bot reply --file`,
  einzelne Seiten, kein ganzes Kapitel.
