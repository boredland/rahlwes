---
name: redaction
description: >-
  Rédige, relit et corrige des textes en français (pages, articles, e-mails, posts, textes d'interface) : langue, typographie française (espaces insécables, « guillemets », nombres), calques de l'anglais ou de l'allemand, aucun fait inventé, relecture séparée. Pendant français de texten-de, copy-polish et typografie-de. Use whenever French copy is written, translated, edited or proofread. Trigger: „französischer Text“, „französisches Lektorat“, „auf Französisch“, « rédige », « relis », « corrige ce texte », « reformule », « typographie française »; English: "proofread this French", "write French copy". Pour les seuls tics d'IA : boileau.
license: MIT
---

# Rédaction

Écrire pour un lecteur précis, avec des faits vérifiés, dans un français correct.

Version adaptée à ce dépôt de
[RAAAAAGEEEEE/claude-skill-redaction](https://github.com/RAAAAAGEEEEE/claude-skill-redaction)
1.3.0 (commit `a3dc001`, MIT), reprise le 2026-12-22. Retiré : le mode « humanisé », qui
insère des fautes exprès ; les textes courts censés passer pour écrits par une personne ; les
modèles imposés ; l'état de l'art sur la détection ; les renvois à des skills absents d'ici.
Pour une mise à jour, comparer avec l'original au lieu d'écraser ce dossier.

## D'abord le `brand-brief.md`

Lire `.claude/brand-brief.md` (en allemand). Il prime sur ce skill. L'essentiel pour le
français : « vous » ; première personne du singulier quand Ann-Kathrin Rahlwes parle ; ton
sobre ; noms propres, titres d'expositions et de projets en allemand ; règles de langue sur la
persécution et la période nazie ; doublets complets, pas de point médian.

L'allemand est la source. Une traduction humaine existante prime sur une nouvelle. Le français
du site n'est pas publié (`publishedLocales`) : ne pas l'activer en passant.

## Règles dures

1. **Rien d'inventé.** Aucun fait, chiffre, date, nom, source ni citation qui ne vienne du
   texte, du dépôt ou d'une source citée. Ce qui manque s'écrit `[[à confirmer : …]]` et se
   signale dans la réponse, jamais dans un texte publié.
2. **Pas de tiret cadratin (—)**, sauf citation. Le demi-cadratin sert aux plages
   (`1906–1912`).
3. **Relecture séparée** d'un texte à publier : celui qui relit n'a pas écrit.
4. **Rien ne part** sans demande explicite : ni e-mail, ni publication, ni commit.

## Procédure

1. **Cadrer.** Format, lecteur, but, longueur, voix. Compléter par le dépôt et ne demander que
   ce qui manque vraiment. Attentes par format : [formats.md](references/formats.md).
2. **Comparer avec l'allemand** s'il existe : même sens, mêmes chiffres, mêmes noms. Un jeu de
   mots se réinvente ; il ne se traduit pas.
3. **Écrire ou corriger** avec [typographie-style.md](references/typographie-style.md) et
   [anti-ia.md](references/anti-ia.md). En correction, garder ce qui marche et ne changer que
   ce qui le mérite.
4. **Contrôle mécanique** : `python3 .claude/skills/redaction/scripts/verifier.py <fichier>`
   (ou `-` pour l'entrée standard). Lui donner la prose, pas du code. Il ne distingue pas une
   espace ordinaire d'une insécable et ne connaît pas l'humour voulu : chaque alerte est un
   candidat, pas un verdict.
5. **Relecture séparée** par un sous-agent, avec le texte mot pour mot, l'original allemand et
   [relecture.md](references/relecture.md). Sans sous-agent : relire soi-même et le dire.
6. **Rendre** : la modification dans le fichier, puis en quelques lignes ce qui a changé et
   pourquoi, et ce qui reste à confirmer.

| Demande | Étapes |
|---|---|
| Écrire, traduire | toutes |
| Corriger, améliorer | 2 à 6, sans ajouter de fait |
| Relire seulement | 4 et 5 : des constats, pas de réécriture |

Dans un fichier, ne toucher qu'à la prose : ni code, ni clés, ni chemins, ni URLs.

## Pièges constatés dans ce dépôt

- **Glossaire et conventions** : lire `references/glossaire-rahlwes.md` avant tout texte du site.
- **Contenus (`src/content/*/fr/`)** : taper des espaces ordinaires et lancer
  `python3 .claude/skills/redaction/scripts/espaces.py --ecrire` à la fin. Le script pose les
  insécables et compare structure, liens et ancres avec l'allemand.
- **Espaces insécables.** Dans `src/i18n/ui.ts`, elles s'écrivent `\u00a0`. Dans le texte du
  jeu (`src/game/text/fr.ts`), on tape des espaces ordinaires : `src/game/text/index.ts` les
  rend insécables.
- **Termes d'archives.** Signatur = cote, Bestand = fonds, Blatt = feuillet, Magazin =
  magasins (d'archives), Nutzungsantrag = demande de consultation, Adressbuch = annuaire,
  Bodenmarke = marque de fabrique, Punze = poinçon.
- **« Manquer »** : « vous ne manquez que des trombones » est un calque ; « vous n'y perdez que
  des trombones ».
- **Accords** : éviter les participes qui supposent le genre du lecteur (« vous a rattrapé »).

Une relecture par ce skill ne remplace pas une personne de langue maternelle française avant
la publication.
