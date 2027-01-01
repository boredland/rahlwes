---
name: archivsuche
description: "Durchsucht Archive und Sammlungen lokal (EHRI, Arcinsys Hessen, Niedersachsen/Bremen und Schleswig-Holstein/Mecklenburg-Vorpommern, APERTUS Rheinland-Pfalz, Landesarchiv Saarland (Entnazifizierung), Findbücher des Bundesarchivs zur NS-Zeit, Landesarchive Baden-Württemberg, NRW, Berlin, Brandenburg, Sachsen, Sachsen-Anhalt, Thüringen, Hamburg, Bayern über die DDB, LAGIS Hessen mit jüdischen Grabstätten und Auswanderern, Epidat mit jüdischen Grabinschriften, Frankfurter Personenlexikon, Bundesarchiv Gedenkbuch, Shoah-Memorial Frankfurt, Yad Vashem, holocaust.cz mit den nach Theresienstadt Deportierten, Oorlogsbronnen mit Personen aus niederländischen Quellen (Joods Monument, Westerbork), Open Archives mit niederländischen Personenstandsregistern, Verlustlisten des Ersten Weltkriegs und historische Adressbücher (CompGen), Flüchtlinge in der Schweiz, Dodis mit Schweizer Akten zur NS-Zeit, Österreichisches Staatsarchiv, US Holocaust Memorial Museum mit Nachlässen und Interviews, Mémorial de la Shoah mit den aus Frankreich Deportierten, Jüdisches Museum Frankfurt, Kalliope, Arolsen; Historisches Museum Frankfurt, Center for Jewish History New York (Leo Baeck Institute, YIVO), National Library of Israel mit hebräischer Suche und den Central Archives for the History of the Jewish People, Israel Museum Jerusalem, Städel Museum mit Provenienz, Museum Angewandte Kunst mit Zugang, Hessen Kassel Heritage, Museen Hanau, Museum Wiesbaden, Jüdisches Museum Berlin, Deutsches Historisches Museum, Germanisches Nationalmuseum und weitere Museen, UB Frankfurt mit Compact Memory, Deutsches Zeitungsportal und hessische Zeitungen (hebis) und österreichische Zeitungen (ANNO) mit Volltext, The Gazette mit britischen Einbürgerungen, AJR Journal der jüdischen Flüchtlinge in Großbritannien, Proveana, Lost Art, Rose Valland mit den nach 1945 nach Frankreich zurückgeführten Kunstwerken (MNR), AGORHA mit dem Kunstmarkt im besetzten Frankreich, museum-digital mit über 1.200 Museen, Europeana, Internet Archive) nach einer Person, Familie oder einem Begriff und gibt Treffer mit Links aus. Trigger: Archivsuche, AJR Journal, Großbritannien, London, Familienanzeige, Dodis, Bergier-Kommission, Schweizer Banken, Archivrecherche, Quellen suchen, in den Archiven nachsehen, Findmittel zu einer Person, Gedenkbuch, Arolsen, Yad Vashem, Theresienstadt, Todesfallanzeige, holocaust.cz, USHMM, Washington, Zeitzeugeninterview, Familiennachlass, Österreich, Wien, Vermögensanmeldung, Reichshofrat, Verlustliste, Erster Weltkrieg, Soldat, gefallen, Regiment, CompGen, Schweiz, Flüchtling, Genf, Internierung, Oorlogsbronnen, Niederlande, Amsterdam, Open Archives, Amsterdam, Westerbork, Joods Monument, Landesarchiv, Niedersachsen, Schleswig-Holstein, Mecklenburg-Vorpommern, Schwerin, Rheinland-Pfalz, Koblenz, Speyer, Auswanderer, LAGIS, Hessische Biografie, jüdischer Friedhof, Grabstein, Grabinschrift, Epidat, Frankfurter Personenlexikon, Biografie, Entnazifizierung Saarland, Sammlung durchsuchen, Sammlungen, Museum, Objekt, Foto, Bibliothek, DigiBaeck, Leo Baeck, Nationalbibliothek Israel, hebräisch, Israel Museum, Städel, Museum Angewandte Kunst, MAK, Deutsches Historisches Museum, DHM, Germanisches Nationalmuseum, Bundesarchiv, invenio, Volksgerichtshof, Reichsvereinigung der Juden, Euthanasie-Akten, Ludwigsburg, Wiedergutmachung, Vermögensverwertungsstelle, Oberfinanzpräsident, UB Frankfurt, Compact Memory, jüdische Zeitschriften, Zeitung, Zeitungen, Zeitungsartikel, Todesanzeige, Nachruf, Reichsanzeiger, Aufbau, ANNO, Wiener Zeitung, Kurliste, Curliste, Badeliste, Provenienz, Proveana, Lost Art, NS-Raubgut, Rose Valland, AGORHA, RAMA, Kunsthandel in Paris, besetztes Frankreich, MNR, Raubkunst, Frankreich, Louvre, Restitution, The Gazette, London Gazette, England, Großbritannien, Einbürgerung, Namensänderung, Mémorial de la Shoah, Drancy, Gurs, Konvoi, Deportation aus Frankreich, Mur des Noms, Adressbuch, Adressbücher, Einwohnerbuch, wo wohnte, Wohnadresse, YIVO, Leo Baeck Institute, DigiBaeck, Center for Jewish History, New York, museum-digital, Europeana, Museumssammlungen, Internet Archive, Wayback; English: archive search, search the archives for a person, search museum collections."
---

# Archivsuche und Sammlungen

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

   Sammlungen sind dieselbe Suche, eingegrenzt auf ihre Quellen:

   ```sh
   node .claude/skills/archivsuche/search.mjs "Rothschild" --sources hmf,cjh,nli,imj,staedel,mak,kassel,hanau,museum-digital,europeana,internetarchive,ia-volltext,jmf-collection --je-quelle
   ```

   Weitere Optionen: `--je-quelle` (Treffer nach Quelle gruppiert), `--hebraeisch "שם"`
   (siehe unten), `--mediatyp texts|image|audio|movies` (nur Internet Archive), `--archiv ISG` (nur die Treffer eines Archivs in Arcinsys), `--jahre 1933-1945` und `--ort Frankfurt` (Zeitungen; bei `openarchieven` Jahr des Ereignisses und Geburtsort; bei `verlustlisten` und `adressbuecher` der Ort in der Liste), `--expand` (Namensvarianten über die GND), `--birth`/`--death`
   (Jahre, schärfen die Sortierung), `--limit`, `--cursor` (nächste Seite, das Skript nennt
   ihn), `--timeout` (Sekunden je Quelle, Standard 60; Arolsen bekommt immer mindestens
   300, weil jede seiner Antworten zeitweise 40 bis 60 s braucht), `--json` (rohe Antwort).
   `--keywords` filtert nicht, es sortiert nur. Steht hinter einer Quelle „(über
   FlareSolverr)“ oder „(über fetch-proxy)“, kam sie nur auf diesem Umweg durch.

3. Treffer weitergeben: Name als Link, Quelle, Bestand und Signatur. Unter „Selbst
   weitersuchen“ stehen Matricula und NARA, die nur verlinkt, nicht durchsucht werden:
   Matricula mit dem Ort aus `--keywords` vorausgefüllt, NARA mit „Nachname, Vorname“, so
   wie seine Namensakten heißen.

4. Die Quellenzeilen immer mitlesen. Jede Quelle steht dort mit genau einem Zustand:

   | Zeile | heißt |
   | --- | --- |
   | `N Treffer` | durchsucht, mit Treffern |
   | `durchsucht, keine Treffer` | durchsucht, die Quelle hat nichts dazu |
   | `NICHT EINGERICHTET (…)` | eine Einstellung fehlt; Jonas Bescheid geben |
   | `NICHT ERREICHBAR (…)` | das Archiv ist ausgefallen, hat nicht rechtzeitig geantwortet, blockt (die Meldung nennt jeden versuchten Weg), hat seine Seite geändert, oder es gibt zu viele Treffer (Gedenkbuch über 2.000, Arolsen über 5.000 ähnliche Namen: Vornamen ergänzen) |
   | `LEER (…)` | eine lokale Kopie hat keine Einträge (Historisches Museum: `hmf-aktualisieren`, Epidat: `epidat-aktualisieren`, Schweiz: `schweiz-aktualisieren`, Rose Valland: `rose-valland-aktualisieren`, AGORHA: `agorha-aktualisieren`, Saarland: `saarland-import`, Bundesarchiv: `bundesarchiv-aktualisieren`) |

   Nur die ersten beiden sind Antworten. Bei den anderen drei sag ausdrücklich, dass diese
   Quelle **nicht** durchsucht wurde; das Skript schreibt dann „Nicht durchsucht: …“ darunter.
   Melde das nie als „nichts gefunden“.

## Quellen (Stand 2026-12)

| ID | Quelle |
| --- | --- |
| `ehri` | EHRI Portal |
| `arcinsys` | Arcinsys (Hessen): Landesarchiv, **Institut für Stadtgeschichte Frankfurt** (`ISG FFM`), über 80 Stadt-, Kreis-, Universitäts- und Wirtschaftsarchive |
| `arcinsys-ni` | Arcinsys (Niedersachsen und Bremen): Landesarchiv, Kommunal- und Universitätsarchive |
| `arcinsys-sh` | Arcinsys (Schleswig-Holstein und Mecklenburg-Vorpommern): Landesarchive (`LASH`, `LAMV`) und Kommunalarchive; Entschädigungs- und Rückerstattungsakten stehen dort mit Namen |
| `apertus` | APERTUS (Rheinland-Pfalz): Landeshauptarchiv Koblenz, Landesarchiv Speyer, Personenstandsarchiv, Stadtarchiv Neuwied, mit Auswandererdatenbank |
| `saarland` | Landesarchiv Saarland, Entnazifizierung: 5.803 Akten des Staatskommissars für die politische Säuberung (lokale Kopie des Findbuchs) |
| `bundesarchiv` | Bundesarchiv: 658.000 Akten aus 54 Findbüchern zur NS-Zeit, darunter Reichsvereinigung der Juden, „Euthanasie“-Patientenakten, Reichskulturkammer, Volksgerichtshof, Gestapo, Konzentrationslager, NS-Verfahren in Ludwigsburg (lokale Kopie) |
| `ddb-archive` | Bundesarchiv, Geheimes Staatsarchiv, die Landesarchive von Baden-Württemberg, NRW, Berlin, Brandenburg, Sachsen, Sachsen-Anhalt, Thüringen, Hamburg und Bayern, dazu Stadtarchive u. a. in Mainz, Worms, Aschaffenburg, Mannheim (über die Schnittstelle der Deutschen Digitalen Bibliothek) |
| `gedenkbuch` | Bundesarchiv Gedenkbuch (live; antwortet es nicht, die lokale Kopie) |
| `shoah-ffm` | Shoah-Memorial Frankfurt |
| `yadvashem` | Yad Vashem, Shoah Names |
| `holocaust-cz` | holocaust.cz, Opferdatenbank des Instituts Theresienstädter Initiative: nach Theresienstadt und aus Tschechien Deportierte, teils mit Foto und Todesfallanzeige |
| `ushmm` | United States Holocaust Memorial Museum, Sammlungen: Familiennachlässe, Briefe, Fotos, Objekte und Interviews mit Überlebenden (oft mit Abschrift) |
| `oesta` | Österreichisches Staatsarchiv, Wien: Vermögensanmeldungen von 1938, Adelsakten, Militär, Reichshofrat mit Prozessen Frankfurter Juden |
| `verlustlisten` | Verlustlisten des Deutschen Reichs 1914 bis 1919 (CompGen): 8,5 Millionen Meldungen über Tote, Verwundete, Vermisste und Gefangene, mit Ort, Einheit und Scan |
| `memorial-shoah` | Mémorial de la Shoah, Paris: aus Frankreich Deportierte und in französischen Lagern Gestorbene mit Geburtsdatum, Geburtsort und Konvoi |
| `adressbuecher` | Historische Adressbücher (CompGen): 15,5 Millionen Einträge aus 875 Büchern mit Beruf, Adresse und Jahr, darunter das Jüdische Adressbuch für Groß-Berlin 1929/30 |
| `schweiz` | Flüchtlinge in der Schweiz: 100.000 Personendossiers der Polizeiabteilung im Schweizerischen Bundesarchiv (E4264, bis 1950 begonnen) und 25.600 an der Genfer Grenze 1939-1945 Registrierte (lokale Kopie) |
| `openarchieven` | Open Archives: niederländische und belgische Standesamts-, Einwohner- und Ausländerregister, Passagierlisten der Holland-Amerika-Linie, Akten zu Kriegstoten, aus über 100 Archiven |
| `oorlogsbronnen` | Oorlogsbronnen (Niederlande): 820.000 Verstorbene aus rund 130 Datensätzen, darunter Joods Monument, Kamp Westerbork, Kartei des Joodse Raad, Kriegsgräber, Arbeitseinsatz; mit Familie, Beruf und Links zu den Quellen |
| `jmf-collection` | Jüdisches Museum Frankfurt, Sammlung |
| `personenlexikon` | Frankfurter Personenlexikon: Artikel mit Lebensdaten, GND und Nachweisen bis zur Archivsignatur |
| `lagis` | LAGIS Hessen: Hessische Biografie, Jüdische Grabstätten (mit Inschriften), Hessische Auswanderer, Quellen zur jüdischen Geschichte |
| `epidat` | Epidat (Steinheim-Institut): 47.000 jüdische Grabinschriften von über 260 Friedhöfen, mit Übersetzung und Angaben zur Familie (lokale Kopie) |
| `kalliope` | Kalliope-Verbund |
| `arolsen` | Arolsen Archives |
| `hmf` | Historisches Museum Frankfurt: Objektliste der früheren Online-Sammlung (lokale Kopie des PDFs) bei einem Teil mit Angaben aus archivierten Objektseiten |
| `cjh` | Center for Jewish History, New York: gemeinsamer Katalog von Leo Baeck Institute, YIVO, American Jewish Historical Society, Yeshiva University Museum und American Sephardi Federation (Familiennachlässe, Erinnerungen, Fotos, Bücher), mit Links zu Digitalisat und Findbuch |
| `digibaeck` | nur auf Wunsch: DigiBaeck, der digitalisierte Teil des Leo Baeck Institute (steckt schon in `cjh`) |
| `nli` | National Library of Israel: Katalog, Archive, Digitalisate, dazu die Central Archives for the History of the Jewish People (braucht `NLI_API_KEY`) |
| `imj` | Israel Museum, Jerusalem: Sammlung (über FlareSolverr; nur Titel und Link) |
| `staedel` | Städel Museum, Frankfurt: Digitale Sammlung, mit Erwerbung und Provenienz je Werk |
| `mak` | Museum Angewandte Kunst, Frankfurt: Sammlung digital, mit Zugang (Art, Datum, von wem) je Objekt |
| `kassel` | Hessen Kassel Heritage (früher Museumslandschaft Hessen Kassel): Objektdatenbank aller Sammlungen, von den Alten Meistern bis zur Volkskunde, bei Gemälden mit Provenienz |
| `hanau` | Museen Hanau: rund 350 Artikel „Objekt der Woche“, Ausstellungen und Texte zur Sammlung (keine Objektdatenbank) |
| `jmberlin` | Jüdisches Museum Berlin, Sammlung online: 87.500 Objekte, Fotos und Familiendokumente (über FlareSolverr) |
| `dhm` | Deutsches Historisches Museum, Berlin: rund 728.000 Objekte (über die DDB) |
| `ddb-museen` | Germanisches Nationalmuseum, Museum Wiesbaden (rund 290 Stücke), Staatliche Museen zu Berlin, Stadtmuseum Berlin, Kunstsammlungen Dresden, Museum für Kunst und Gewerbe Hamburg, Landesmuseen in Karlsruhe und Stuttgart u. a. (über die DDB) |
| `ubffm` | UB Frankfurt, Digitale Sammlungen: Compact Memory (jüdische Periodika 1806–1938), Judaica Frankfurt, Sammlung Freimann, Porträtsammlung Manskopf, Frankfurter Zeitungen und Adressbücher u. a., im Volltext (über FlareSolverr) |
| `proveana` | Proveana: Personen, Körperschaften, Sammlungen, Ereignisse, Archivalien und Objekte der Provenienzforschung (über FlareSolverr) |
| `lostart` | Lost Art-Datenbank: Such- und Fundmeldungen zu NS-Raubgut und kriegsbedingt verlagertem Kulturgut (über FlareSolverr) |
| `rose-valland` | Rose Valland (französisches Kulturministerium): 2.210 Kunstwerke, die nach 1945 aus Deutschland und Österreich nach Frankreich kamen und deren Eigentümer oft ungeklärt sind (MNR), mit Provenienz, Einstufung und Rückgaben (lokale Kopie) |
| `agorha` | AGORHA (Institut national d'histoire de l'art, Paris): 3.210 Einträge zu Kunsthändlern, Museumsleuten, Firmen und Verkäufen im besetzten Frankreich 1940-1945 (RAMA) und zu Sammlern und Händlern asiatischer Kunst in Frankreich 1700-1939, mit Biografien, Anschriften und Archivsignaturen (lokale Kopie) |
| `dodis` | Dodis (Diplomatische Dokumente der Schweiz): rund 70.000 Personen, dazu Firmen und Behörden, mit Lebensdaten und Ämtern, und die Dokumente, die sie nennen, samt Notizen der Bergier-Kommission (UEK) zur Schweiz im Zweiten Weltkrieg |
| `ajr` | AJR Journal (Association of Jewish Refugees, London): die Monatszeitschrift der nach Großbritannien Geflohenen seit 1946 im Volltext, mit Familienanzeigen und Suchanzeigen; nennt Heft und Seite |
| `museum-digital` | museum-digital: über 1.200 Museen, darunter 41 in Hessen (in Frankfurt u. a. Goethe-Museum, Dommuseum, Norbert Wollheim Memorial, Sammlungen der Goethe-Universität) |
| `europeana` | Europeana: Museen, Archive und Bibliotheken in Europa (braucht `EUROPEANA_KEY`) |
| `internetarchive` | Internet Archive, Katalogangaben (Titel, Urheber, Schlagwort) |
| `hebis` | Zeitungen der hessischen Bibliotheken, Volltext, 18. Jahrhundert bis 1943: Frankfurter Zeitung (1874-1884 und 1914-1918), Intelligenz-Blatt, Kleine Presse, Wiesbadener Tagblatt, Oberhessische Zeitung und über 100 weitere |
| `zeitungen` | Deutsches Zeitungsportal: maschinell gelesener Text ganzer Zeitungsseiten, 17. Jahrhundert bis 1990er, darunter Deutscher Reichsanzeiger, Aufbau (New York), Jüdisches Nachrichtenblatt, Frankfurter Ober-Post-Amts-Zeitung |
| `gazette` | The Gazette, das britische Amtsblatt (Seiten von 1930 bis 1955, andere Jahre mit `--jahre`): Einbürgerungen mit früherer Staatsangehörigkeit, Beruf und Anschrift, Namensänderungen, Aufrufe an Gläubiger Verstorbener |
| `anno` | ANNO, Zeitungen und Zeitschriften der Österreichischen Nationalbibliothek im Volltext, Schwerpunkt Österreich-Ungarn: Tageszeitungen, Kurlisten (Karlsbad, Franzensbad, Gastein, Ischl), jüdische Blätter, Kunstzeitschriften |
| `ia-volltext` | Internet Archive, Volltext gescannter Texte (OCR; oft langsam) |
| `nsdap-kartei` | NSDAP-Mitgliederkartei der NARA, **nur auf Wunsch** (siehe unten) |

Unter „Selbst weitersuchen“ stehen außerdem der Katalog der Frankfurter Museumsbibliotheken
(Bibliotheken u. a. des Jüdischen und des Historischen Museums) und die vollständigen Suchen von
Lost Art und Proveana (mit Filtern, für den Browser), dazu die des Jüdischen Museums Berlin. Maßgeblich ist, was
`--quellen` liefert. Die Deutsche Digitale Bibliothek als Ganzes wurde am 2026-12-19 entfernt; seit 2027-01-01 dient sie
als Zugang zu ausgewählten Häusern (`dhm`, `ddb-archive`, `ddb-museen`). Von hier
aus antworten alle Archivquellen direkt; FlareSolverr und der fetch-proxy sind nur der
Umweg, falls eine blockt.

Wie die Archivquellen suchen (geprüft 2026-12-19 mit mehreren Namen, mit Umlauten, ohne
Treffer und mit Blättern):

- **Institut für Stadtgeschichte Frankfurt (ISG):** sein Archivgut ist in `arcinsys`, geht dort aber oft unter: bei
  „Oppenheimer Frankfurt“ kommen zuerst nur Wiesbadener Akten, obwohl 161 Treffer im ISG liegen. Geht es um
  Frankfurt, deshalb zusätzlich `"Name" --archiv ISG` suchen. Die Quellenzeile nennt bei jeder Arcinsys-Suche, wie
  sich die Treffer auf die Archive verteilen; `--archiv` nimmt jeden dieser Namen oder einen Teil davon („Stadtarchiv
  Hanau“, „Wirtschaftsarchiv“). Kirchenbücher und Standesregister liegen dort meist als Bände ohne
  Namensregister; die Namenssuche findet sie nicht. Die Bibliothek des ISG steht im Katalog der Frankfurter Museumsbibliotheken.
- Shoah-Memorial und Jüdisches Museum durchsuchen auch Biografietexte; ein Treffer kann eine
  Person sein, in deren Text der Name vorkommt. Das Jüdische Museum zählt Objekte,
  Biografien und Geschichten zusammen (12 je Seite).
- Kalliope sucht alle Wörter in allen Feldern, also auch Briefe an und über die Person.
- Arolsen sucht phonetisch und liefert bis zu 5.000 ähnliche Namen; davon bleiben nur die,
  die zum Namen passen.
- Das Gedenkbuch verknüpft die Wörter mit UND über Vor-, Nach- und Geburtsnamen und
  akzeptiert `*`.

Suchen, die regelmäßig wiederholt werden sollen, speichert der Skill
[suchabo](../suchabo/SKILL.md).

## Sammlungen: was zu wissen ist

- **Historisches Museum Frankfurt:** Die Online-Sammlung ist abgeschaltet; das Museum
  veröffentlicht nur noch ein PDF mit Kurztitel und Link je Objekt. Der Link führt zur Kopie
  der alten Objektseite im Internet Archive. Zu einem Teil der Objekte gibt es weitere Angaben
  (siehe nächster Abschnitt). Die Suche ist unscharf (Umlaute, ae/oe/ue, th/t, doppelte
  Buchstaben, ein Tippfehler bei langen Namen). Das PDF wird beim ersten Mal geladen; neu
  laden mit `node .claude/skills/archivsuche/search.mjs hmf-aktualisieren` (die weiteren
  Angaben bleiben dabei erhalten).
- **Jerusalem:** Gemeint ist das Israel Museum (www.imj.org.il; collections.imj.org.il
  antwortet nicht mehr). Seine Suche liefert nur Titel und Link, keine Datierung.
- **Internet Archive:** `internetarchive` sucht in Katalogangaben, `ia-volltext` im Text
  gescannter Bücher (der Auszug ist OCR-Text mit Lesefehlern). Für eine alte Webseite:
  `node .claude/skills/archivsuche/search.mjs wayback <adresse>` listet ihre Kopien.
- **Städel Museum:** die Suche der Digitalen Sammlung findet auch verknüpfte Personen
  (Verleger, Vorbesitzer, Stifter: „Goldschmidt“ findet einen Courbet aus dem Nachlass Benedikt
  Goldschmidts) und gleicht Umlaute selbst an. Zu jedem Werk wird die Werkseite gelesen:
  Erwerbung und die Provenienz als Kette („A → B → verkauft an …“). Ein „…“ in der Kette ist eine
  Lücke in der bekannten Geschichte des Werks, nicht ein gekürzter Text. Das Städel erforscht
  seit 2001 die Herkunft aller Werke, die 1933 bis 1945 erworben wurden; was dort steht, ist
  der Stand des Museums, gib es so weiter und nenne die Werkseite.
- **Museum Angewandte Kunst:** die Suche von „Sammlung digital“ durchsucht auch das Feld
  „Zugang“ (Ankauf oder Schenkung, Datum, von wem), findet also Händler und Stifter: „Goldschmidt“
  findet drei Stücke, die Frankfurter Kunsthändler namens Goldschmidt 1895 bis 1927 verkauft
  oder geschenkt haben. Umlaute gleicht sie selbst an. Zu jedem Treffer wird die Objektseite gelesen
  (Beteiligte mit Rolle, Datierung, Inventarnummer, Zugang); eine Provenienzkette wie beim Städel
  gibt es dort nicht, der Zugang nennt nur den letzten Vorbesitzer.
- **Weltkulturen Museum** (Frankfurt): hat keine durchsuchbare Sammlung im Netz (Stand
  2027-01-01), auch nicht bei museum-digital oder Europeana. Es verweist nur auf Digital Benin
  und das Inventar kenianischer Objekte des International Inventories Programme; für eine
  Person dort nachzufragen geht nur beim Museum selbst.
- **Proveana und Lost Art** (Deutsches Zentrum Kulturgutverluste) haben keine Schnittstelle
  und stehen hinter einer Bot-Sperre (Anubis), die jeder Browser löst. Die Archivsuche liest
  deshalb die Ergebnisseite durch den Browser von FlareSolverr: eine Anfrage je Datenbank und
  Suche, also die Suche, die Ann-Kathrin selbst machen würde (Entscheidung des Owners,
  2026-12-31). Einen einzelnen Eintrag, der interessiert, liest `seite` (siehe unten). Nicht
  mehr daraus machen: keine Schleifen über viele Namen, kein Blättern durch alle Seiten, keine
  Einträge in Serie. Läuft FlareSolverr nicht oder lässt die
  Sperre nicht durch, heißt die Quelle „NICHT ERREICHBAR“; dann helfen die Links unter „Selbst
  weitersuchen“, die Ann-Kathrin im Browser öffnet.
  - Proveana zeigt je Treffer Typ (Person, Körperschaft, Sammlung, Ereignis, Archivale, Literatur,
    Gegenstand), Lebensdaten, Forschungskontext, Schlagworte und Beziehungen.
  - Lost Art zeigt, ob es eine **Suchmeldung** (jemand sucht das Objekt) oder eine
    **Fundmeldung** (eine Einrichtung hat es und sucht die Berechtigten) ist, dazu Künstler,
    Objektart, Material und die Lost Art-ID. Sag bei jedem Treffer, welche der beiden es ist.
  - Beide suchen breit: „Budge“ bringt in Lost Art über 1.300 Meldungen, meist Objekte aus der
    Sammlung Emma Budge. Mit Vor- und Nachnamen suchen, wenn es um eine Person geht.
- **The Gazette (`gazette`):** wichtig für alle, die nach Großbritannien geflohen sind. Die Einbürgerungslisten nennen Name, frühere
  Staatsangehörigkeit, Beruf, Anschrift und Datum, aber nie Geburtsort oder Geburtsdatum: dass jemand aus Frankfurt kam, lässt sich hier
  nicht belegen, also bei gleichem Namen nicht gleichsetzen. Viele änderten den Namen („Hans Goldschmidt … assumed the name of Harold
  Goldsmith“), deshalb nach „formerly“, „known as“ und „See“ schauen und mit dem neuen Namen weitersuchen. Ein Treffer ist eine ganze
  Seite; der Ausschnitt zeigt die Stelle, `seite <url> --name "X"` liest mehr davon. Der Text ist maschinell gelesen („Goldsphmidt“),
  „nichts gefunden“ heißt also nicht, dass jemand nicht eingebürgert wurde. Jede Schreibweise ist eine eigene Anfrage, und die Seite
  verlangt 10 s Abstand: eine Suche dauert bis zu einer Minute, nicht ins Suchabo, keine Namenslisten durchprobieren. Vor- und
  Nachnamen suchen, ein häufiger Nachname bringt Hunderte Seiten.
- **Rose Valland (`rose-valland`):** die Namen stehen im französischen Provenienztext und in den Fußnoten. Jeder Treffer zeigt die Textstelle und
  woher sie stammt: „Provenienz“ nennt Besitzer und Händler, „Fußnoten“ und „Literatur“ oft nur Autoren von Büchern. Also erst lesen, in
  welcher Rolle der Name steht, und nie aus einem Treffer schließen, dass jemand Eigentümer war oder beraubt wurde. Die „Einstufung“ ist
  die des Ministeriums; bei den meisten Werken lautet sie „lückenhaft“, das heißt weder Raub noch kein Raub. Deutsche Ortsnamen
  werden übersetzt („Frankfurt“ findet „Francfort“), andere Begriffe französisch suchen („tapisserie“). Für Frankfurt lohnt
  `"Frankfurt"`: über 140 Werke, viele vom Museum für Kunsthandwerk, vom Städel und vom Historischen Museum im besetzten
  Paris gekauft. `seite <url>` gibt den ganzen Eintrag mit Archivsignaturen in den Fußnoten. Nicht enthalten ist die Kartei des
  Jeu de Paume (ERR), die nur auf der Website steht. Quelle nennen: „Ministère de la Culture, base Rose Valland (MNR)“; die Fotos dort
  können geschützt sein, nur verlinken. Die Kopie lädt und erneuert sich selbst (alle 30 Tage, wenige Sekunden).
- **AGORHA (`agorha`):** zwei Datenbanken des INHA. Die erste (RAMA) beschreibt den Kunstmarkt im besetzten Frankreich: Händler, Käufer,
  Museen und rund 640 einzelne Verkäufe und Ausfuhren mit Datum, Absender, Spediteur, Empfänger und Wert, meist aus den Exportlizenzen im
  Centre des archives diplomatiques (209SUP). Für Frankfurt lohnen `"Frankfurt"`, `"Holzinger"`, `"Mannowsky"`, `"Krebs"` und
  `"Goldschmidt"`: Lebensläufe, gemeinsame Einkaufsreisen und 16 Sendungen nach Frankfurt, neun davon an das Völkerkundemuseum. Das ist nur
  eine Auswahl, kein Verzeichnis aller Ankäufe. Die zweite nennt Sammler und Händler asiatischer Kunst, darunter die Familien Camondo,
  Ephrussi, Cahen d'Anvers und Rothschild. Wer als „acteur“ verzeichnet ist, war deshalb kein Täter: auch Verfolgte, die verkaufen mussten, stehen dort.
  Die Rolle steht unter „Beteiligte“ oder in der Biografie. Ein Treffer bei „Archivalien, Literatur, Links“ ist oft nur ein Buchautor. Die Texte sind französisch,
  Rollen und Arten übersetzt das Skript, deutsche Ortsnamen auch. `seite <url>` gibt den ganzen Eintrag mit Beziehungen und
  Archivsignaturen. Andere Datenbanken von AGORHA sind nicht enthalten, die sucht man auf [agorha.inha.fr](https://agorha.inha.fr) im Browser. Quelle
  nennen: „INHA, AGORHA“ mit Link (CC BY 4.0, ohne die Bilder). Die Kopie lädt und erneuert sich selbst (alle 60 Tage, wenige Sekunden).
- **Dodis (`dodis`):** nützlich für Kaufleute, Bankiers, Firmen, Beamte und Helfer mit Bezug zur Schweiz; gewöhnliche Flüchtlinge stehen eher unter
  `schweiz`. Ein einzelnes Wort sucht nur Personen und Organisationen (`"Frankfurt"` bringt über 30 Frankfurter Banken, Gerichte und Museen);
  mit Vor- und Nachnamen kommen Dokumente dazu. Die Suche dort ist ungenau, deshalb öffnet das Skript den Text der ersten 24
  Dokumente und zeigt nur, wo der Name wirklich steht. „Namensliste“ heißt: Dodis ordnet die Person dem Dokument zu, der Name wurde aber
  nicht im Text gesehen. Viele Personen sind nur ein Name ohne Lebensdaten: nicht gleichsetzen. Die Texte sind meist maschinell gelesen, vor
  dem Zitieren das Faksimile auf der Seite prüfen. `--jahre 1933-1945` grenzt die Dokumente ein, nicht die Personen. `seite https://dodis.ch/P14900`
  gibt zu einer Person alle Dokumente, `seite https://dodis.ch/18709 --name "X"` die Stellen im Text; Akten schreiben oft
  nur „Dr. Riegner“, dann mit dem Nachnamen allein wiederholen. Quelle nennen: „Dodis, dodis.ch/<Nummer>“ (CC BY 4.0).
- **Center for Jewish History (`cjh`):** der ganze Katalog, auch was nicht digitalisiert ist. Die Kopfzeile zählt nach Art und Haus.
  Sind es viele, ein Haus wählen: `--archiv LBI`, `YIVO`, `AJHS`, `YUM` oder `ASF`. Ein voller Name wird als feste Wortfolge gesucht,
  vorwärts, rückwärts und mit ü/ue; „Merton, Richard Moritz“ findet er deshalb nicht, dann den Nachnamen allein suchen. „Fundstelle
  (Beschreibung)“ heißt: die Person steht in der Namensliste eines fremden Nachlasses, oft der interessantere Fund. Der Text der
  Findbücher selbst wird nicht durchsucht; sie sind nur verlinkt und müssen im Browser geöffnet werden. `seite <adresse>` liest einen Eintrag
  mit Lebenslauf, allen Anmerkungen und den Zugangsregeln. Nur eine Ergebnisseite je Suche, keine Schleifen über Namen.
- **AJR Journal (`ajr`):** gut für das Leben nach der Flucht: Geburts-, Heirats- und Todesanzeigen, Nachrufe und die „Search Notices“, in denen
  Menschen mit „formerly of Frankfurt“ Angehörige suchen. Die Website sucht die Wörter genau so, wie sie getippt sind, und auch mitten im Wort:
  immer Vor- und Nachnamen nehmen, kurze Namen („Hirs“, „May“) treffen Hunderte Hefte. Anzeigen kürzen Vornamen oder nennen nur den
  Nachnamen, und viele hießen in England anders (Goldschmidt wurde Goldsmith): bei null Treffern den Nachnamen allein mit `--jahre 1946-1960`
  versuchen. Bis zu drei Treffer liest das Skript selbst und zeigt die Stelle; sonst für einen ausgewählten Treffer `seite <adresse des Hefts> --name "X"`
  oder eine einzelne Seite mit der PDF-Adresse samt `#page=7`. Nicht alle Hefte der Reihe nach öffnen, jedes ist 3 bis 5 MB groß. Eine
  Suche dauert rund 10 s je Schreibweise, sie läuft nicht im Suchabo. Der Text ist maschinell gelesen. Zur Lizenz steht dort nichts: kurze Stellen mit
  Heft und Seite zitieren, sonst verlinken.
- **UB Frankfurt, Digitale Sammlungen** (`ubffm`): eine Volltextsuche über alle Sammlungen der
  UB, darunter **Compact Memory**, die jüdischen Zeitschriften und Zeitungen 1806 bis 1938
  (Gemeindeblätter, Nachrufe, Geburtstage, Vereinsberichte). Gesucht wird im OCR-Text, also
  auch in Texten über eine Person. Je Treffer: Sammlung, Beteiligte, Erscheinungsvermerk, wie oft
  der Name darin vorkommt und bis zu fünf Links auf Seiten mit Treffer. Eine Bot-Sperre steht
  davor, und die `robots.txt` der UB sperrt Such-URLs; der Owner hat am 2027-01-01 entschieden,
  die eine Ergebnisseite trotzdem über FlareSolverr zu lesen, mit denselben Grenzen wie bei
  Proveana. Die Gesamtsuche sortiert nach Relevanz, Porträts und Briefe stehen oft vor den
  Zeitschriften; nur Compact Memory durchsucht der Link unter „Selbst weitersuchen“.
- **APERTUS** (Rheinland-Pfalz) hat keine gemeinsame Rangfolge: die Treffer kommen abwechselnd aus
  den Archiven und Arten (Verzeichnungseinheiten, Auswanderer, ganze Bestände), die ersten sind
  also nicht die besten. Vor- und Nachname müssen beide vorkommen, aber nicht nebeneinander, und
  die Suche dort kürzt Wortendungen: „Oppenheimer“ findet auch „Oppenheim“. Lies die Titel, bevor
  du einen Treffer einer Person zuschreibst. Gesperrtes Archivgut steht laut Hilfeseite gar nicht
  darin; „keine Treffer“ heißt dort also nicht, dass es keine Akte gibt. Dann beim Archiv anfragen.
- **Frankfurter Personenlexikon:** die Suche dort kennt nur den Nachnamen; das Skript wählt nach dem
  Vornamen aus und sagt, wenn es nur andere Personen mit dem Nachnamen gibt. Wer bloß im Artikel
  einer anderen Person vorkommt (Eltern, Geschwister, Ehepartner), wird nicht gefunden: bei einer
  Familie auch die Artikel der Verwandten lesen. Am Ende jedes Artikels stehen die Nachweise mit
  Signaturen (ISG, HMF, NARA); `seite` gibt sie mit aus. Die Texte sind geschützt: kurz zitieren,
  mit Verfasser und Link.
- **LAGIS:** die Quellenzeile nennt die Treffer je Modul, gezeigt wird abwechselnd je einer. Gesucht
  wird in allen Feldern, ein Treffer kann also den Namen beim Ehepartner oder in der Inschrift haben
  („Oppenheimer“ findet auch „Adler, Daniel“); `seite` zeigt, wo. Bei Grabstätten stehen dort
  Inschrift, Übersetzung, Eltern und Ehepartner, bei Auswanderern Herkunft, Ziel und Datum. Nicht
  durchsucht werden die übrigen Module, etwa Flurnamen, Topografie des Nationalsozialismus und
  Synagogen: dafür [lagis.hessen.de](https://lagis.hessen.de) im Browser.
- **Epidat:** durchsucht Namen, Ort, Inschrift (deutsch und hebräisch) und Kommentare in einer lokalen
  Kopie der Daten, die das Steinheim-Institut veröffentlicht (CC BY 4.0: Epidat als Quelle nennen und den
  Eintrag verlinken). Sie lädt sich beim ersten Mal selbst und erneuert sich nach 30 Tagen; von Hand mit
  `epidat-aktualisieren` (etwa 15 s). Aus Frankfurt sind Battonnstraße, Sophienstraße, Rödelheim und
  Heddernheim dabei. Namen stehen in der Umschrift der Inschrift („Mosche ben Jizchak“, „Meir“), auf
  älteren Steinen oft ohne Familiennamen: bei „keine Treffer“ auch den hebräischen Vornamen oder den
  Vornamen des Vaters versuchen. Bei Frankfurter Gräbern nennt „Zur Person“ oft das Haus in der Judengasse.
  Rund 1.000 Einträge fehlen, weil der Export des Instituts bei ihnen defekt ist (viele davon in
  Essen und Mülheim): dort auf der Seite selbst nachsehen. Vor der Website steht eine Bot-Prüfung, an der
  auch mancher normale Browser hängen bleibt: dann etwas warten oder einen anderen Browser nehmen, oder den ganzen
  Eintrag mit `seite <adresse>` aus der lokalen Kopie lesen und hier wiedergeben. Die Bild-Links gehen ohne Prüfung.
- **Jüdisches Museum Berlin:** wie Proveana eine Ergebnisseite je Suche, etwa 10 s. Gezeigt werden Titel,
  Datierung, Inventarnummer, dargestellte Personen und Schlagworte; „Konvolut …“ unter den
  Schlagworten nennt die Familiensammlung, zu der ein Stück gehört. Herkunft („Schenkung von …“) und
  verwandte Stücke stehen erst in der Objektseite: `seite`, nur gezielt.
- **Hessen Kassel Heritage:** alle Wörter müssen vorkommen, auch als Wortteil, in der eingegebenen
  Schreibweise („Müller“ und „Mueller“ getrennt suchen). Steht „Fundstelle: im Text der Objektseite“ dabei, kommt
  der Name nicht im Listeneintrag vor: `seite` zeigt, wo (Provenienz, alte Inventare, Literatur). Der Server ist langsam
  (7 bis 14 s je Suche) und am 2027-01-01 nach mehreren gleichzeitigen Suchen ganz ausgefallen: immer nur eine
  Suche auf einmal, nach „NICHT ERREICHBAR“ einige Minuten warten. Die Kataloge der Porträts, der Malerei des
  19. Jahrhunderts usw. zeigen Ausschnitte derselben Datenbank. Archivalien des Hauses stehen in einem
  [eigenen Findbuch](https://heritage-kassel.startext.de/actaproweb/index.xhtml), nur im Browser.
- **Hanau und Wiesbaden:** Hanau hat noch keine Objektdatenbank; durchsucht wird die Website des Museums.
  Die Artikel erzählen oft Familiengeschichten (#183: die Hanauer Vorfahren Robert Oppenheimers), `seite` liest
  sie ganz. Das Museum Wiesbaden zeigt online nur seine Naturkunde
  ([Listen](https://hessens-historisches-erbe.de/lists?style=muwi), nicht durchsucht) und einen kleinen Teil über die DDB
  (`ddb-museen`); bei der Kunst heißt „keine Treffer“ dort also wenig. Das Stadtarchiv Wiesbaden ist in `arcinsys`
  dabei (`StadtA WI`).
- **US Holocaust Memorial Museum (`ushmm`):** Nachlässe und Interviews statt Namenslisten, darum gut mit Ort zu suchen (`"Oppenheimer Frankfurt"`).
  Die Suche bildet Wortstämme (Oppenheimer bringt auch Oppenheim) und liest auch Abschriften und Findmittel; „nur in den Angaben“ heißt, dass der
  Titel den Namen nicht nennt. `seite <url> --name "X"` liest Biografie, Inhalt, Herkunft und die Abschrift eines Interviews, mit den Stellen zum Namen:
  das ist der eigentliche Ertrag, weil dort die Familiengeschichte steht. Einträge sind englisch. Interviews sind Erinnerung, maschinelle
  Abschriften verhören sich bei Namen. Beim Zitieren „United States Holocaust Memorial Museum“ ausschreiben; Rechte stehen je Eintrag. Die Namensdatenbank
  des Museums ist etwas anderes und steht unter „Selbst weitersuchen“.
- **Theresienstadt (`holocaust-cz`):** für Frankfurt sind das die Transporte nach Theresienstadt; wer nach Lodz, Minsk oder Kaunas
  deportiert wurde, steht hier nicht, „keine Treffer“ heißt also nie „überlebt“. Ein Ort neben dem Namen bringt nichts, nur Vor- und Nachname.
  Der Nachname wird auch in längeren Namen gefunden („May“ bringt „Allmayer“), deshalb bei kurzen Namen mit Vornamen suchen. Geburtsname,
  Transport mit Nummer und die Scans, oft eine Todesfallanzeige, zeigt `seite <url>` für einen Treffer, der interessiert. Die
  Datenbank ist CC BY-NC 3.0 (nicht kommerziell); für die Scans des Jüdischen Museums Prag ist das nicht geklärt.
- **Österreich (`oesta`):** vor allem drei Bestände: die Vermögensanmeldungen von 1938 (wer als Jüdin oder Jude verfolgt wurde und
  in Österreich lebte oder Vermögen hatte; Titel „Name, Vorname, Geburtsdatum“), der Alte Hilfsfonds (1955-1962, Hilfe für ins Ausland vertriebene Verfolgte, auf der
  Einzelseite teils mit Geburtsort) und der Reichshofrat mit Prozessen aus der Judengasse
  (16. bis 18. Jahrhundert; dafür `"Oppenheimer Frankfurt"` oder Hausnamen wie „zum Drach“). Häufige Namen allein („Müller“) bricht
  das Archiv ab; die Quelle meldet dann einen Fehler, kein „nichts gefunden“: mit Vornamen oder Ort neu suchen. „Nur in den Angaben“ heißt, der Name steht in
  der Beschreibung: mit `seite <url>` nachlesen, dort stehen auch Schutzfrist und Zugänglichkeit. Wer daraus veröffentlicht, schuldet
  dem Archiv ein Belegexemplar.
- **Schweiz (`schweiz`):** ein Dossier nennt oft die ganze Familie mit Geburtsdaten („Mit im Dossier“); Herkunftsort und Wohnort stehen
  nicht dabei, also nur Vor- und Nachnamen suchen und am Geburtsdatum prüfen, ob es die Person ist. Steht dieselbe Person in beiden Listen, sind es
  zwei Treffer mit gleichem Geburtsdatum. Reihe N sind Flüchtlinge und Internierte, P Ausweisschriften, G Nachforschungen, Z
  Ausweisungen, vor allem von Nationalsozialisten: nicht jeder hier ist ein Flüchtling. Die Genfer Liste sagt nicht, ob jemand aufgenommen oder
  abgewiesen wurde, „registriert“ also nie als „gerettet“ wiedergeben. Der Link zum Dossier öffnet den Katalog des Bundesarchivs, bestellen
  geht dort nach Anmeldung. Die Kopie lädt und erneuert sich selbst (alle 90 Tage, etwa 15 s).
- **ANNO (`anno`):** für Frankfurter Familien vor allem wegen der **Kurlisten**: sie nennen Gäste mit Beruf, Begleitung, Wohnort und
  Hotel („Fräulein Toni Oppenheimer | Frankfurt a. M. | Hotel Belvedere“). Dafür den Ort in die Suche schreiben: `"Oppenheimer Frankfurt"
  --sources anno`; `--ort` ist dagegen der **Erscheinungsort** der Zeitung (Wien, Prag). Die Wörter müssen beieinander stehen, die Reihenfolge ist
  egal; findet das nichts, sucht das Skript im näheren Umkreis und sagt es. Ein Treffer ist eine ganze Ausgabe ohne Textstelle. Was dort steht,
  zeigt `seite '<url>'` (Adresse in Anführungszeichen, sie enthält `?` und `&`), nur für Treffer, die zählen. Den Namen vor dem Auswerten
  immer so nachlesen: „Max Oppenheimer“ ist meist der Maler (MOPP). Ganze Seiten lassen sich nicht abrufen, die Blätteransicht prüft auf
  Browser; dafür den Link öffnen. Ohne Vornamen oder Ort kommen Tausende Ausgaben, dann `--jahre` setzen.
- **National Library of Israel (`nli`):** enthält auch die **Central Archives for the History of the Jewish People**, darunter Einzelfallakten der United Restitution
  Organization (Wiedergutmachung) mit Verwandten, früherem Wohnort und Verfolgungsgeschichte. Bei solchen Treffern immer `seite <adresse>` lesen: erst dort stehen Signatur,
  Bestand und Inhaltsangabe. Ein voller Name wird als feste Wortfolge gesucht, vorwärts und rückwärts. Steht „Fundstelle: nicht in Titel …“ dabei, ist die
  Person nur in der Inhaltsangabe genannt, oder der Name ist die Variante eines anderen. Bei Archivbeständen ist das Datum oft nur der Beginn der Laufzeit. Die Links öffnet Ann-Kathrin im
  Browser; Programme lässt die Website nicht hinein. Ohne Schlüssel heißt die Quelle „nicht eingerichtet“
  (`~/.orca/bots/rahlbot/bin/geheimnis-setzen nli NLI_API_KEY`).
- **Mémorial de la Shoah (`memorial-shoah`):** für alle, die nach Frankreich flohen oder 1940 nach Gurs verschleppt wurden. Die Liste nennt Geburtsdatum,
  Geburtsort, Geburtsnamen und Konvoi; `seite <adresse>` dazu Nationalität, Beruf, letzten Wohnort in Frankreich, Abfahrt, Ziel und die Quelle, oft auch einen
  Lebenslauf (französisch). `--ort` ist der **Geburtsort** und fragt auch die französische Form (Francfort, Mayence, Cologne). Verheiratete Frauen
  findet auch ihr Geburtsname, ähnliche Schreibweisen kommen mit. Vornamen stehen teils französisch da (Jean für Hans): bei null Treffern den Nachnamen allein suchen.
  Nicht jeder Eintrag ist ein Opfer: Ohne Konvoi kann es auch eine Autorin oder ein Überlebender sein, erst den Eintrag lesen. Fotos und Dokumente des Hauses durchsucht die
  Quelle nicht (https://ressources.memorialdelashoah.org/rechav.php). Nur eine Ergebnisseite je Suche, keine Schleifen über Namen. Die Kopfzeile meldet, solange das
  Zertifikat der Website abgelaufen ist; ein Browser warnt dann beim Öffnen der Links.
- **Adressbücher (`adressbuecher`):** wer wann wo wohnte und welchen Beruf hatte. Für **Frankfurt ist nur das Buch von 1877** erfasst; kein
  Treffer heißt also nicht, dass jemand dort nicht wohnte. Die Frankfurter Jahrgänge 1834 bis 1943 stehen als Scans frei bei der UB
  Frankfurt (https://www.ub.uni-frankfurt.de/wertvoll/adressbuch.html) und sind hier nicht enthalten: dort im Browser nach dem Alphabet aufschlagen. In der Umgebung (Stand 1.1.2027): Hanau 1870, Kassel 1850 und 1935, Wiesbaden 1876/77 und 1934/35, Darmstadt bis 1865,
  Offenbach 1937/38, Höchst 1896/97 und 1902, Oberhessen und Rheinhessen 1906, Friedberg/Wetterau 1906 bis 1926, Marburg, Fulda, Worms.
  Mit `--ort` eingrenzen. Der Vorname wird gekürzt gesucht („Herm*“), weil die Bücher „Herm.“ drucken; das bringt auch Hermine. Einträge
  mit nur einem Buchstaben („Oppenheimer, H.“) findet nur die Suche nach dem Nachnamen. „Müller“ und „Mueller“, Carl und Karl, Jacob und Jakob sind
  verschiedene Namen: bei Bedarf einzeln suchen. Ohne Komma gilt das letzte Wort als Nachname. `--jahre` wirkt erst ab höchstens 50 Treffern.
  Hausnummern vorsichtig lesen: Die Bücher drucken das Stockwerk klein hinter die Nummer, und bei der Erfassung ist es wohl oft angehängt worden
  („Brönnerstrasse 241“ kann 24, 1. Stock sein). Ein Eintrag ist keine gesicherte Person: Gleichnamige nur über Beruf und Adresse zuordnen.
  `seite <adresse>` nennt Buch und Seite zum Nachprüfen. Nur eine Ergebnisseite je Suche, keine Schleifen über Namen.
- **Verlustlisten (`verlustlisten`):** ein Treffer ist eine **Meldung**, keine Person: derselbe Mann kann mehrmals vorkommen (verwundet, später
  vermisst, „Berichtigung früherer Angaben“), und ein Name allein beweist nicht, dass es derselbe ist. „Liste erschienen“ ist der Tag der
  Veröffentlichung, oft Wochen nach dem Ereignis, **nie das Todesdatum**. Ort und Einheit zusammen mit anderen Quellen vergleichen; der
  Ort ist meist der Geburtsort, manchmal der Wohnort. Über die Religion sagen die Listen nichts. Für Frankfurter Familien
  `"Name" --sources verlustlisten --ort Frankfurt`; das bringt auch Frankfurt an der Oder, also auf „a. M.“ achten, und viele
  Einträge nennen keinen Ort. Abgekürzte und verwandte Vornamen („Friedr.“, „Fritz“, „Carl“) und „Cöln“ sucht das Skript mit, die Quellenzeile
  zeigt, welche. Ein Sternchen wirkt nicht. `seite <url>` gibt alle Angaben, den Scan und die Kennung (UUID), die CompGen zum Zitieren
  möchte. Abgetippt haben das Freiwillige: bei wichtigen Treffern den Scan ansehen.
- **Open Archives (`openarchieven`):** ein Nachname bringt schnell Tausende, nach Vornamen geordnet, dazu viele Namensvettern (auch aus US-Sterberegistern). Für
  Frankfurter Familien zuerst `--sources openarchieven --ort Frankfurt`: hier ist das der **Geburtsort**. Viele Einträge nennen keinen, darum danach
  auch ohne Ort suchen, mit Vornamen oder `--jahre 1933-1945` (Jahr des Ereignisses; Einträge ohne Datum fallen weg). In der Liste steht
  kein Geburtsdatum: `seite <url> --name "X"` liest die ganze Karte oder Urkunde mit Eltern, Kindern, Geburtsdaten, Signatur und Scan. Eine „Personenakte“ beim Nationaal Archief
  stammt oft aus dem Archiv der Kriegsgräberstiftung (Oorlogsgravenstichting): dann ist die Person im Krieg umgekommen, Datum und Ort stehen erst auf der Einzelseite. „Abreise“ sind meist Überfahrten nach
  New York, die Listen sagen nicht, ob jemand floh. Bei Zitaten das nennen, was unter „Archiv“ steht, nicht nur Open Archives.
- **Oorlogsbronnen (`oorlogsbronnen`):** wichtig für alle, die in die Niederlande geflohen sind. Ein Treffer ist eine Person, von der
  Redaktion aus mehreren Quellen zusammengeführt; unter „Quellen“ stehen die Links zu den Ursprungsseiten, und die sind zu
  zitieren. Ein Ort neben dem Namen („Goldschmidt Frankfurt“) sucht im Geburtsort, wenn kein Name alle Wörter enthält; die Quellenzeile sagt
  das dann dazu. Umlaute werden auch ohne Punkte gefunden („Muller“), andere Schreibweisen nicht. Verfolgte stehen neben
  Zwangsarbeitern, Widerstand, Seeleuten und einigen Kollaborateuren: „Themen“ und „Quellen“ lesen, bevor etwas über die
  Person gesagt wird. Fotos und Archivstücke sind nicht dabei, dafür gibt es den Link unter „Selbst weitersuchen“.
  Lizenz CC BY-NC-SA 4.0: Oorlogsbronnen und die Ursprungsquelle nennen, nicht kommerziell verwenden.
- **Zeitungen (`zeitungen`):** jeder Treffer ist eine Zeitungsseite, auf der die Wörter beieinander stehen, in beliebiger Reihenfolge.
  Immer mit Vornamen suchen, ein Nachname allein bringt Zehntausende Seiten. Die Quellenzeile zeigt, in welchen
  Jahrzehnten die Treffer liegen; danach mit `--jahre 1933-1945` und `--ort Frankfurt` (Erscheinungsort, nicht der Ort im Text)
  eingrenzen. Ein Namensvetter ist hier der Normalfall: eine Seite erst dann auf die gesuchte Person beziehen, wenn Ort, Beruf oder
  Familie passen. `seite <url> --name "X"` liest die Stellen ganz, etwa eine Todesanzeige mit allen Angehörigen; das ist OCR mit
  Lesefehlern, vor dem Zitieren also das Bild ansehen. „Seite“ zählt durch die Ausgabe, die gedruckte Zahl kann abweichen.
  Aus Frankfurt gibt es fast nur Blätter von 1800 bis 1880; Frankfurter Zeitung nach 1866, General-Anzeiger und Gemeindeblatt
  fehlen (Stand 2027-01-01). Jüdische Zeitschriften stehen eher in `ubffm`.
- **Hessische Zeitungen (`hebis`):** für Frankfurt ergiebiger als `zeitungen`, darum bei Zeitungsfragen immer beide fragen. Ein Treffer ist eine
  Ausgabe, in der die Namen direkt nebeneinander stehen („Franz Oppenheimer“ oder „Oppenheimer, Franz“); „Franz Moritz Oppenheimer“
  oder „Dr. F. Oppenheimer“ findet nur eine eigene Suche. Auch hier sind Namensvettern der Normalfall. `seite <url> --name "X"` liest die Stelle; vor dem Zitieren
  das Bild ansehen. `--jahre` geht bis 50 Jahre auf einmal, `--ort Frankfurt` heißt hier: Frankfurt steht im Titel der Zeitung
  („Kleine Presse“ fällt dann weg). In Blättern des 18. Jahrhunderts tragen Frauen oft die Endung -in („Straußin“), eigens suchen. Die Frankfurter Zeitung nach 1918
  ist nicht dabei (Stand 2027-01-01), das Wiesbadener Tagblatt der NS-Zeit schon.
- **Bundesarchiv (`bundesarchiv`):** durchsucht eine Kopie ausgewählter Findbücher, die das Bundesarchiv frei
  veröffentlicht, nicht alles, was in invenio steht. „Keine Treffer“ heißt: nicht in diesen Beständen und nicht
  namentlich erschlossen. Zuerst stehen Akten, die die Person nennen, dann solche, in denen die Wörter
  beieinander stehen, dann verstreute Fundstellen; die Quellenzeile sagt, wie viele zur ersten Gruppe gehören. Ein Ort
  neben dem Namen („Goldschmidt Frankfurt“) grenzt ein. Der Link führt in invenio, das erst nach Anmeldung etwas
  zeigt; `seite <url>` liest denselben Eintrag aus der Kopie, mit allen Personen der Akte. Die Findbücher haben den
  Stand, der dort unten steht (meist 2023 oder älter). Neu laden mit `bundesarchiv-aktualisieren` (etwa eine Minute, 800 MB),
  nur wenn es einen Anlass gibt. R 179 sind Akten von Opfern der „Euthanasie“: zurückhaltend wiedergeben, Diagnosen gehören nicht in einen
  Text für andere.
- **Häuser über die DDB (`ddb-archive`, `dhm`, `ddb-museen`):** durchsucht wird der ganze Eintrag, alle
  Wörter müssen vorkommen; die Quellenzeile nennt die Häuser mit den meisten Treffern. Umlaut und ae/oe/ue
  gelten als gleich, andere Schreibweisen nicht („Meyer“ und „Meier“ getrennt suchen). Häufige Namen
  bringen Zehntausende Treffer: immer mit Vornamen suchen. Für Verfolgte besonders ergiebig: Brandenburg
  (`Rep. 36A`, Vermögensverwertungsstelle des Oberfinanzpräsidenten, eine Akte je Person, Angehörige unter
  „Enthält“), Baden-Württemberg (Wiedergutmachung, oft mit Lebensdaten) und Berlin. Aus NRW und dem
  Bundesarchiv steht nur ein Teil der Bestände in der DDB, „keine Treffer“ heißt dort nicht, dass es
  nichts gibt. Brandenburg liefert als Signatur nur „36A“: die vollständige steht unter „Beim Archiv“.
  Beim DHM kann die Datenbank des Museums ([db.dhm.de](https://db.dhm.de), nur im Browser) neuer sein.
- **Saarland, Entnazifizierung:** durchsucht das Findbuch zum Bestand „Staatskommissar für die politische
  Säuberung“ (StKpolS / B17-003), das das Landesarchiv am 2026-05-22 veröffentlicht hat. Es nennt Beruf,
  Wohnort, Geburtsdatum, Ämter und Vorwürfe; das sind Angaben aus Verfahrensakten, also mit Signatur als
  solche zitieren. Erhalten sind nur diese Akten von vermutlich 95.000 Betroffenen: wer fehlt, war deshalb nicht
  unbelastet. Die Akten selbst liegen im Archiv, einzelne Links gibt es nicht. Eine neue Fassung der
  [XML-Datei](https://www.saarland.de/landesarchiv/DE/aktuelles/aktuelle-meldungen/_functions/2026_05_22_StKpolS-Findmittel)
  lässt sich nur im Browser laden, dann `search.mjs saarland-import <datei.xml>`. Die Kopie bleibt auf
  diesem Rechner, nicht ins Git und nicht auf die Website.
- **Einen Eintrag lesen (`seite`):** wenn ein Treffer aus Arcinsys, APERTUS, LAGIS, Epidat, einem Haus der DDB, dem Personenlexikon,
  Proveana, Lost Art, Rose Valland, AGORHA, The Gazette, Dodis, dem AJR Journal, dem Center for Jewish History, dem Mémorial de la Shoah, der National Library of Israel, den Verlustlisten, den Adressbüchern, ANNO, dem Jüdischen Museum Berlin, aus Kassel, Hanau oder der UB interessiert, liest

  ```sh
  node .claude/skills/archivsuche/search.mjs seite <adresse> [--name "Vorname Nachname"]
  ```

  genau diese eine Seite. Bei Arcinsys und APERTUS sind das alle Felder der Verzeichnung (bei
  Auswanderern etwa Geburtsdatum, Wohnort, Ziel). Bei Proveana und Lost Art ist das der ganze Eintrag (Lebensdaten,
  Beziehungen, Quellen; Beschreibung, Provenienz, Status). Bei einer UB-Seite mit Treffer
  (`…/pageview/<nummer>` aus „Seiten mit Treffer“) ist es der OCR-Text der Seite; mit `--name`
  nur die Stellen um den Namen. Der OCR-Text hat Lesefehler („genriette“ für „Henriette“): zitiere
  ihn als solchen und verweise für den Wortlaut auf die Seite. Nur gezielt, für Treffer, die
  Ann-Kathrin oder die Frage wirklich betreffen, nie in einer Schleife über alle Treffer
  (Entscheidung des Owners, 2027-01-01).
- **museum-digital:** durchsucht Titel, Beschreibungen und verknüpfte Personen ("Rothschild"
  findet einen Serviettenring, in dessen Titel er nicht steht). Mehrere Wörter müssen alle
  vorkommen, ein ODER gibt es nicht; gesucht wird in der eingegebenen Schreibweise, also mit
  Umlaut schreiben („Müller“: fast 8.000 Objekte, „Mueller“: 177). Zu jedem Treffer wird die
  Objektseite gelesen: Datierung, Ereignisse (wer hat es hergestellt, genutzt, wo, wann),
  Material, Schlagworte, Beschreibung und Bild mit Rechteangabe.
- **Europeana:** sucht den Namen als Wortgruppe in beiden Schreibweisen („Müller“ oder
  „Mueller“). Der Link führt zu Europeana; „Beim Museum/Archiv“ nennt die Seite der
  liefernden Einrichtung. Braucht einen kostenlosen Schlüssel: `EUROPEANA_KEY` in der Umgebung
  oder in `~/.config/rahlbot/europeana.env` (anlegen mit
  `~/.orca/bots/rahlbot/bin/geheimnis-setzen europeana EUROPEANA_KEY`). Ohne Schlüssel heißt die
  Quelle „NICHT EINGERICHTET“, nicht „keine Treffer“. Europeana blättert höchstens bis zum
  1.000. Treffer; darüber die Suche enger fassen.
- **Jüdisches Museum Frankfurt:** die Sammlung (`jmf-collection`); die Bibliothek steht im
  Katalog der Frankfurter Museumsbibliotheken (Link unter „Selbst weitersuchen“).

## Historisches Museum Frankfurt: Angaben zu den Objekten

Gesucht wird in Kurztitel, Beteiligten, Datierung, Ort, Inventarnummer, Objektart,
Schlagworten, Material und Beschreibung. Reihenfolge: genaue Inventarnummer, dann
Titeltreffer, dann Treffer in den Feldern, zuletzt nur in der Beschreibung. Ein Text, der auf
mehr als 20 Objekten steht (etwa der über Reiffensteins Sammlung), wird angezeigt, aber nicht
durchsucht.

- **Die Münzen fehlen fast ganz.** Stand 2026-12-31: Alle 4.050 Nicht-Münzen haben die Angaben
  ihrer eigenen Objektseite, `hmf-offen.json` ist leer. Von den 10.658 Münzen (nach Nummernbereich
  und Titel, Liste in `hmf-uebersprungen.json`) sind nur 57 Seiten geladen, der Rest ist
  absichtlich ausgelassen; ein kleiner Teil davon trägt Bereich oder Beteiligte aus den Listen.
  Eine Suche nach Münzherr, Jahr oder Inventarnummer ohne Treffer heißt hier also **nicht**,
  dass das Museum nichts hat; sag das dazu.
- **„Reiffensteins Manuskript“** und **„Manuskript zum Ort“** stehen zusätzlich zu den Angaben der
  eigenen Seite bei den 1.672 Blättern, die das Museum einem Eintrag seines Reiffenstein-Manuskripts
  (reiffenstein-sammlung-frankfurt.de) zugeordnet hat. Das Datum darin ist das des Eintrags,
  **nicht** das der Zeichnung, und der Text beschreibt den Ort. Das Museum schreibt selbst, dass
  Zuordnungsfehler möglich sind. Wer das Blatt gezeichnet hat, steht unter „Beteiligt“; einige sind
  von anderen als Reiffenstein.
- **„Angaben aus“** nennt, was nicht von der eigenen Seite stammt: bei diesen Blättern nur den
  Manuskripteintrag, bei Münzen ohne eigene Seite die *Übersichtsliste der früheren
  Online-Sammlung* (Common Crawl, nur Bereich oder Beteiligte). Beide führen die alte
  Objektnummer; eine Zuordnung über den Titel ist verboten. Eine Lizenz nennen sie nicht: Für ihre
  Texte gilt dasselbe wie unten für die Beschreibungen.
- **Wo die Quellen sich widersprechen**, zeigt die Suche die eigene Seite. *METAhub Frankfurt*
  (Judengasse, 21 Objekte) nennt bei fünf andere Beteiligte (71907 Sander statt Lindheimer, 72107
  Knaur statt Morgenstern, 72186 Stiehm statt Williams, 72251 König statt „Unbekannt“, 72276 Köbig
  statt Kruthoffer), und die Übersichtsliste führte 72899 unter Johann Wilhelm Völker, während die
  Seite nur den Dargestellten nennt. Wer recht hat, ist offen; bei einer Frage dazu beides nennen.
- **„Beteiligt“ heißt nicht „Urheber“.** Die alte Datenbank führte auch Städte und Fürsten als
  „Autor/in“; diese Rolle zeigt die Suche deshalb nicht. Andere Rollen (Fotograf/in,
  Verleger/in) stehen in Klammern.
- **„Nicht zugeordnet“** sind Werte, die die Seite ohne Beschriftung zeigt und die das Skript
  keinem Feld sicher zuordnen konnte. Gib sie so weiter, nicht als Material oder Thema.
- **Rechteangabe** ist die Zeile unter dem Bild, wörtlich. Sie gilt dem Bild; „Historisches
  Museum Frankfurt“ allein ist keine Freigabe, „keine“ auch nicht. Zu den Beschreibungstexten
  sagt das Museum nichts: Ann-Kathrin darf sie lesen, aber sie gehören ohne Zustimmung des
  Museums nicht auf die Website, in den Newsletter oder ins Git.

Nachladen (nur nötig, wenn Objekte fehlen oder die Münzen dazukommen sollen):

```sh
node .claude/skills/archivsuche/search.mjs hmf-details-laden               # aus Common Crawl, macht beim nächsten Mal weiter
node .claude/skills/archivsuche/search.mjs hmf-details-laden --muenzen     # auch die Münzen, soweit dort vorhanden
node .claude/skills/archivsuche/search.mjs hmf-details-laden --wayback     # was überall fehlt, aus dem Internet Archive
node .claude/skills/archivsuche/search.mjs hmf-details-lesen               # geladene Seiten neu auswerten, ohne Netz
```

Der erste Befehl liest auch die Übersichtslisten und die 15 Bände des Manuskripts, je einmal.
Welche Seiten ein Durchgang hält, liest das Skript aus den veröffentlichten Indexdateien; der
Suchserver von Common Crawl verschwieg die Hälfte. Am 2026-12-31 geprüft und für die fehlenden
Objekte ohne Ergebnis: die Durchgänge von 2008 bis 2019 und 2026, alle Subdomains, Wikimedia
Commons, Wikidata und museum-digital. Arquivo.pt und das UK Government Web Archive verbieten
automatische Abrufe in ihrer robots.txt.

Common Crawl ist ein öffentliches Archiv für den Massenabruf und kommt deshalb zuerst. Das
Internet Archive hat diesen Anschluss am 2026-12-30 als Bot-Verkehr gesperrt (429, Code N15) und
danach auf Anfrage das langsame, einmalige Laden erlaubt. Die Sperre dieses Anschlusses konnte es
nicht aufheben und riet selbst zu einer anderen Adresse. Die Zusage gilt nach Auskunft von Jonas
(2026-12-31) für das ganze Projekt. Am selben Tag kamen so über einen anderen Anschluss 410 und
dann 631 Seiten, ein Abruf alle 30 s, kein Fehler, keine Ablehnung. Für alles Weitere gelten
dieselben Regeln: jede Seite nur einmal, 30 s Abstand auch bei Weiterleitungen, beim ersten 429 oder
Sperrhinweis ganz aufhören und Jonas den Wortlaut geben, kein Proxy. Von hier aus ist das Archiv
vermutlich weiter gesperrt; `--wayback` hält bei der ersten Ablehnung an und geht erst mit
`--freigegeben` weiter.

Die Münzen, gezählt am 2026-12-31: 10.601 Seiten fehlen. 4.701 davon stehen in Common Crawl (62 MB,
rund 100 Minuten mit `--muenzen`), 5.900 nur im Internet Archive (rund 50 Stunden).
Seiten (`hmf-seiten/`), Angaben (`hmf-details.json`), Stand und
Protokoll (`hmf-laden.*`) liegen im Datenordner `~/.orca/bots/rahlbot/archivsuche/`.

## NSDAP-Mitgliederkartei (nur auf Wunsch)

Die Quelle `nsdap-kartei` läuft **nie** bei einer Suche ohne Auswahl, auch nicht in einem
Suchabo ohne sie. Nur wenn Ann-Kathrin ausdrücklich nach der NSDAP-Kartei fragt:
`--sources nsdap-kartei` (allein oder mit anderen) oder `--kartei` (alle üblichen Quellen
plus Kartei). Sie liest 20 bis 80 Seiten bei der NARA und braucht bis zu einer Minute
(eigenes Zeitlimit 180 s).

- Treffer sind **OCR-Lesungen historischer Karteikarten, keine Belege für eine Person.**
  Gleiche Namen sind häufig, bei häufigen Namen (Müller, Schmidt, Meyer) ist die Suche
  unsicher und unvollständig. Die Felder sind aus ungeordnetem Text geraten (`[?]`).
- Die Quellenzeile nennt, was fehlt: eine Kartei nicht gelesen, nur teilweise gelesen,
  oder Karten mit anders gelesenem Vornamen.
- Vor dem Weitergeben die Karte selbst lesen und die Regeln des Skills
  [nsdap-kartei](../nsdap-kartei/SKILL.md) befolgen (`kartei.mjs bild`, Sicherheit nennen,
  nur an Ann-Kathrin).

## Hebräisch (National Library of Israel)

- Die NLI wird lateinisch **oder** hebräisch durchsucht. Kennt Ann-Kathrin die hebräische
  Schreibung, gib sie mit `--hebraeisch "רוטשילד"` mit (mehrere mit Komma). Sonst rät das
  Skript bis zu drei Schreibweisen; die Ausgabe sagt „GERATEN“. Sag ihr, dass die
  Schreibweise geraten ist; ein Treffer, der nur über sie kam, ist als solcher markiert.
- Hebräische Titel und Beschreibungen stehen als „Original (hebräisch)“ in der Ausgabe,
  darunter „Übersetzung (maschinell): [vom Agenten zu ergänzen]“. Die Übersetzung machst du:
  - Kennzeichne sie immer als maschinelle Übersetzung.
  - Namen, Daten, Jahreszahlen (auch hebräische wie תשנ"ו), Signaturen und Titel von
    Werken nicht verändern; Namen in der Umschrift lassen, die der Treffer zeigt.
  - Bist du unsicher, zeig das Original und sag, was unklar ist, statt zu raten.
  - Mit `--json` steht dafür das Feld `original.uebersetzung` (leer).

## Was die Treffer sind

- Treffer sind **Verzeichniseinträge** (Findmittel- oder Katalogdaten): ein Verzeichniseintrag, dass eine Akte oder ein
  Eintrag existiert, mit Titel, Signatur und haltender Institution. Sie sind nicht die
  Quelle selbst und belegen keine Biografie.
- Nichts erfinden, nichts ergänzen. Lebensdaten, Orte, Verfolgungsschicksal und
  Verwandtschaft nur so, wie sie im Treffer stehen, und mit der Quelle dazu. Ein gleicher
  Name ist nicht dieselbe Person; sag, woran eine Zuordnung hängt (Geburtsdatum, Ort), oder
  dass sie offen ist.
- Für den Inhalt verweist du auf den Link zur haltenden Institution.
- Die Daten betreffen Opfer der NS-Verfolgung. Behandle sie entsprechend und gib sie nicht
  an Dritte weiter.

## Gedenkbuch

Jede Suche fragt das Gedenkbuch selbst (Namenssuche und CSV-Export, drei Anfragen, etwa 2 bis
6 s) und legt die Einträge in der lokalen Kopie ab
(`~/.orca/bots/rahlbot/archivsuche/archivsuche.sqlite`). Antwortet das Gedenkbuch nicht,
sucht die Kopie, und hinter der Quelle steht „über lokale Kopie“. Mehr als 2.000 Treffer
werden nicht exportiert („Cohn“ allein: 2.652); dann einen Vornamen ergänzen.

Eine vollständige Kopie gibt es nicht und soll es nicht geben: apps.bundesarchiv.de verbietet
in seiner `robots.txt` jeden Crawler, und der Export entsteht auf dem Server Zeile für Zeile
(„S*“ mit 44.430 Zeilen: 8,5 Minuten; ein Geburtsjahr mit 3.920 Zeilen: über 10 Minuten).
Gezielt vorladen, mit 10 s Pause zwischen den Begriffen:

```sh
node .claude/skills/archivsuche/search.mjs gedenkbuch-laden Fleisch Ehrlich "Sally Weil"
node .claude/skills/archivsuche/search.mjs gedenkbuch-laden --liste namen.txt   # ein Begriff je Zeile
node .claude/skills/archivsuche/search.mjs gedenkbuch-import Gedenkbuch_Ergebnisliste.csv   # Export aus dem Browser
```

Erneut laden ist unschädlich, gleiche Einträge (gleicher Gedenkbuch-Link) werden
aktualisiert. Stand 2026-12-19: 1.094 Einträge (vorgeladen: Fleisch, Ehrlich, Löwenthal),
dazu, was jede Suche seitdem bringt. Das Gedenkbuch hat rund 176.000 Namen.

## Zugänge

Keine Anmeldung nötig. Nur der fetch-proxy, der letzte Ausweg, braucht ein Token: aus
`FETCH_PROXY_TOKEN` oder, wenn nicht gesetzt, zur Laufzeit per
`gh variable get FETCH_PROXY_TOKEN -R boredland/intensive-dance`. Es lebt nur im Speicher
des Prozesses: niemals ausgeben, in Dateien schreiben oder in Befehle tippen.

Das Israel Museum geht nur über FlareSolverr durch (dessen eigener Browser stellt die
Anfrage). Läuft er nicht, steht es als NICHT ERREICHBAR da.

Zum Fehlersuchen: `ARCHIVSUCHE_WEG=flaresolverr` oder `ARCHIVSUCHE_WEG=fetch-proxy` vor den
Aufruf setzen, dann gehen Arcinsys, Yad Vashem und Arolsen nur diesen Weg.
