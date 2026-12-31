---
name: nsdap-kartei
description: "Sucht eine Person in der NSDAP-Mitgliederkartei (NARA, Berlin Document Center: Ortsgruppenkartei MFOK und Zentralkartei MFKL, rund 5.400 Filmrollen) über NARAs OCR-Text und holt das Kartenbild zum Selbstlesen. Trigger: NSDAP-Kartei, NSDAP-Mitglied, Parteimitglied, Mitgliedskarte, Mitgliedsnummer, Zentralkartei, Ortsgruppenkartei, Gaukartei, BDC, Berlin Document Center, war X in der Partei; English: Nazi party membership card, NSDAP master file."
---

# NSDAP-Kartei

Die Kartei liegt als digitalisierter Mikrofilm bei der NARA (Serie 12044361, „Records
Relating to Membership in the NSDAP“). NARA hat jede Seite selbst per OCR gelesen. Dieser Skill
grenzt einen Namen über die alphabetische Ordnung der Rollen ein, liest dort NARAs Text und
gibt Kandidaten mit Fundstelle aus. Er läuft lokal, braucht keinen Zugang und keinen Schlüssel.

## Wofür, und wofür nicht

Ann-Kathrin recherchiert für Familien und Museen zur Geschichte der NS-Zeit, auch zur
Verfolgung. Eine Karte zeigt, dass jemand mit diesem Namen als Mitglied geführt wurde. Sie
ist Forschungsmaterial und keine Aussage über eine heute lebende Familie.

- **Treffer sind OCR-Lesungen historischer Karten, keine Belege für eine Person.**
  Namensgleichheit ist häufig: Auf einer Filmseite stehen oft zwei Karten verschiedener
  Menschen gleichen Namens, etwa zweimal „Karl Zwanzig“ mit anderen Geburtsdaten. Eine Karte
  gehört nur dann zu einer bestimmten Person, wenn Geburtsdatum und -ort auf dem Bild
  übereinstimmen. Sag, woran die Zuordnung hängt oder dass sie offen ist.
- Nichts erfinden, nichts zusammenführen: keine Felder aus zwei Karten mischen, nichts
  ergänzen, was nicht auf der Karte steht.
- Die Ergebnisse nur an Ann-Kathrin geben, nicht an Dritte, und nicht veröffentlichen. Die
  Karten sind bei der NARA frei zugänglich. Eine Zuordnung zu einer Familie ist trotzdem eine
  sensible Aussage. Wer sie weitergibt, entscheidet Ann-Kathrin.
- Keine Karte gefunden heißt nur: im gelesenen Bereich nicht gefunden (siehe Grenzen).

## Ablauf

```sh
K=.claude/skills/nsdap-kartei/kartei.mjs
node $K suche "Herrchen, Gustav"          # oder "Gustav Herrchen"; nur Nachname geht auch
node $K suche "Leo Krebs" --serie MFKL    # nur eine Kartei
node $K seite MFKL-H0165 36               # ganzer NARA-Text der Seite und der nächsten
node $K bild MFKL-H0165 36                # Kartenbild als JPEG, Pfad wird ausgegeben
```

1. `suche` durchsucht beide Karteien: die **Ortsgruppenkartei (MFOK)** und die
   **Zentralkartei (MFKL)**. Viele Mitglieder stehen in beiden, mit derselben Nummer. Ein
   Lauf braucht 20 bis 80 Abrufe bei NARA und 10 bis 60 Sekunden.
2. Zu jedem Treffer gibt das Skript aus: gelesener Name, Wohnung, Ortsgruppe, Gau,
   Mitgliedsnummer, Beruf, Geburtsdatum und -ort. Dazu kommen die Fundstelle (Rolle, Seite,
   Karte auf der Seite, NARA-IDs), ein Link zum Katalog und einer zum TIFF sowie der NARA-Text
   der Karte. Zeilen mit „Vorname anders gelesen“ sind Karten mit passendem Nachnamen, deren
   Vorname nicht passt oder falsch gelesen ist (NARA liest „Karl“ auch als „Knol“). Sieh sie
   durch, wenn oben nichts steht.
3. **Vor dem Weitergeben das Bild lesen.** Die Felder aus NARAs Text sind geraten, denn die
   Reihenfolge im Text folgt nicht dem Vordruck. `[?]` heißt, der Wert stand nicht direkt an
   seinem Feld. `bild` holt das TIFF (etwa 15 MB), schneidet auf die Karte zu und speichert ein
   JPEG unter `~/.orca/bots/rahlbot/nsdap-kartei/bilder/`. Lies es mit dem Read-Werkzeug und
   gib die Felder so wieder, wie sie auf der Karte stehen. Mit Fraktur-Vordruck und
   handschriftlichen Werten: was du nicht sicher liest, kennzeichnest du mit `[?]`.
4. Gib weiter: Name wie auf der Karte, Ort, Mitgliedsnummer, Beruf, Geburtsdatum, Fundstelle
   (Kartei, Rolle, Seite, Karte) und den Katalog-Link. Nenne die Sicherheit:
   - **Bild gelesen**: du hast die Karte selbst gelesen, `[?]` für Unsicheres;
   - **mittel**: NARA-Text, Name genau gelesen, Felder ungeprüft;
   - **niedrig**: NARA-Text, Name nur ähnlich.

   Schick ihr das Bild mit `orca bot reply --file`, wenn sie es sehen möchte.

## Grenzen (getestet im Dezember 2026)

- Gefunden wurden Herrchen Gustav, Isebarth und Krebs Leo in beiden Karteien, Zwanzig Karl
  und Krautkrämer Alfred nur in der Ortsgruppenkartei. „Anna Müller“ fand den Müller-Lauf,
  aber nicht die Annas.
- **Häufige Namen** (Müller, Schmidt, Meyer) laufen über Dutzende Rollen, innen nach Vornamen
  sortiert, und die Eingrenzung über den Vornamen ist unsicher. Lies dann von Hand weiter (nächster Punkt).
- **Von Hand:** `--rolle MFKL-L0060 --ab 2400 --max-seiten 400` liest eine Rolle ab einer
  Seite, ohne Eingrenzung. Wo du bist, zeigt `seite`. Die Rollen liegen je Kartei
  alphabetisch hintereinander. Der Buchstabe im Rollennamen ist **nicht** der Anfangsbuchstabe
  (MFOK A0050 beginnt bei „Baak“).
- Die Ortsgruppenkartei legt verbreitete Schreibvarianten zusammen ab (Hermann und Herrmann
  gemischt). Das Skript sucht deshalb ein zweites Mal hinter einer solchen Gruppe, wenn der
  erste Durchgang keinen Nachnamen fand. Bei Varianten wie Meier/Meyer/Maier suchst du jede
  Schreibung einzeln.
- NARA liest den Anlaut oft falsch: Fraktur-I als F, L oder J; „Krebs“ als Hrebs oder Trebs;
  „Zwanzig“ als Ywanzig. Die Suche fängt das beim Vergleich ab. Ein Name, dessen erste
  Buchstaben auf allen Karten falsch gelesen sind, kann trotzdem durchrutschen.
- Endet ein Abschnitt mit „abgebrochen nach … Seiten“, ist der Name nicht zu Ende gelesen.
  Erhöhe dann `--max-seiten`.
- „NICHT DURCHSUCHT“ heißt, NARA hat nicht geantwortet. Das ist kein „nichts gefunden“.
- NARA ist von hier nur über IPv4 erreichbar; das Skript erzwingt das.

## In der Archivsuche

Die Suche steht in `suche.mjs` und wird auch von der Archivsuche benutzt, als Quelle
`nsdap-kartei`, die **nur auf Wunsch** läuft:
`node .claude/skills/archivsuche/search.mjs "Gustav Herrchen" --sources nsdap-kartei` oder
`--kartei` zusätzlich zu den üblichen Quellen. Bei einer Suche ohne Auswahl und in Suchabos
ohne sie läuft sie nie. Die Archivsuche zeigt nur Karten mit passendem Vornamen; die anderen,
das Kartenbild und die Seiten gibt es hier mit `suche`, `bild` und `seite`. Es gelten die
Regeln oben.

## Daten auf diesem Rechner

`~/.orca/bots/rahlbot/nsdap-kartei/` (oder `$NSDAP_KARTEI_DATEN`): In `cache.json` stehen die
Sortierschlüssel bereits gelesener Rollenanfänge und Blöcke. Damit wird jede weitere Suche
schneller. Löschen ist unschädlich. Unter `bilder/` liegen die geholten Kartenbilder; lösch
sie, wenn die Recherche abgeschlossen ist.
Die Rollenliste `rollen.tsv` liegt im Skill. `node $K rollen` holt sie neu nach
`~/.orca/bots/rahlbot/nsdap-kartei/rollen.tsv`, die dann Vorrang hat.
`NSDAP_KARTEI_DEBUG=1` zeigt jeden gelesenen Schlüssel.

## Herkunft

Das Verfahren stammt aus Jonas' Projekt nzs (OCR der ganzen Kartei). Seine
Transkriptions-API (Cloudflare D1) ist offline, und ihre Lesungen sind nicht verfügbar. Aus
nzs übernommen sind die Erkennung von Vor- und Nachspann über NARAs Text, das Feldschema
(Name, Ort, Mitgliedsnummer, Beruf, Geburtsdatum) mit `[?]` und die Kenntnis der
OCR-Fehlerbilder (Mohnung, Beborene, Drtsgr. für Wohnung, Geborene, Ortsgr.). Gemma- und
Mistral-OCR aus nzs brauchen Schlüssel und werden hier nicht benutzt. Die Bildlesung macht
der Bot selbst.
