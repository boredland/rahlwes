#!/usr/bin/env python3
"""Pose apostrophes et espaces insécables dans les textes français, et compare
leur structure à celle de l'allemand.

    python3 .claude/skills/redaction/scripts/espaces.py            # contrôle
    python3 .claude/skills/redaction/scripts/espaces.py --ecrire   # corrige
    ... [fichier ...]                                              # au choix

Restent signalés à juste titre : les tirets des titres allemands cités (orteerforschen,
schwieriges-erbe, fuer-museen, unterrichtsmaterial), les dates en toutes lettres de ueber-mich
et l'ancre #généalogie d'archivrecherche.

Code de sortie 1 s'il reste quelque chose à corriger.
"""
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[4]
NB = "\u00a0"
# Liens, adresses et importations : rien n'y change.
KEEP = re.compile(r"\]\([^)\s]*\)|https?://[^\s)\"<]+|^import .*$|\{/\*.*?\*/\}", re.M)


def prose(text: str) -> str:
    text = re.sub(r"(?<=[^\W\d_])'(?=[^\W\d_]|[«“*[])", "’", text)
    text = re.sub(r"(?<![\s:|]) (?=[;!?»]|:(?![-\w]))", NB, text)
    text = re.sub(r"« ", "«" + NB, text)
    text = re.sub(r"(?<=\d) (?=\d{3}(?!\d)|%|€)", NB, text)
    return text


def fix(text: str) -> str:
    out, last = [], 0
    for m in KEEP.finditer(text):
        out += [prose(text[last : m.start()]), m.group(0)]
        last = m.end()
    return "".join(out + [prose(text[last:])])


def slugs(text: str) -> set[str]:
    found = set()
    for title in re.findall(r"^#{1,6} +(.+)$", text, re.M):
        title = re.sub(r"\[([^\]]*)\]\([^)]*\)", r"\1", title).replace("*", "").strip()
        found.add(re.sub(r"[^\w\- ]", "", title.replace(NB, "")).lower().replace(" ", "-"))
    return found


def shape(text: str) -> dict[str, list[str]]:
    return {
        "intertitres": [len(h) * "#" for h in re.findall(r"^(#{1,6}) ", text, re.M)],
        "composants": re.findall(r"</?([A-Z]\w+)", text),
        "images": re.findall(r"/uploads/[\w.\-]+", text),
        "liens": [re.sub(r"^/(fr|en)(?=/)", "", u) for u in re.findall(r"\]\(((?:https?://|/)[^)\s]+)\)", text)],
        "années": sorted(set(re.findall(r"(?<!\d)(?:1[5-9]|20)\d\d(?!\d)", re.sub(r"\]\([^)]*\)|https?://\S+|^(?:updated|published)At:.*$|(?<=\d)[ \u00a0](?=\d{3}(?!\d))", "", text, flags=re.M)))),
    }


def main() -> int:
    args = [a for a in sys.argv[1:] if a != "--ecrire"]
    write = "--ecrire" in sys.argv
    files = [Path(a).resolve() for a in args] or sorted(
        p for p in (ROOT / "src/content").glob("*/fr/*") if p.suffix in (".mdx", ".json")
    )
    bad = 0
    for path in files:
        text = path.read_text(encoding="utf-8")
        notes = []
        fixed = fix(text)
        if fixed != text:
            if write:
                path.write_text(fixed, encoding="utf-8")
                text = fixed
            else:
                notes.append("apostrophes ou espaces à poser (--ecrire)")
        for anchor in re.findall(r"\]\(#([^)]+)\)", text):
            if anchor not in slugs(text):
                notes.append(f"ancre sans intertitre : #{anchor}")
        source = Path(str(path).replace("/fr/", "/de/"))
        if source.exists():
            de, fr = shape(source.read_text(encoding="utf-8")), shape(text)
            for key in de:
                if sorted(de[key]) != sorted(fr[key]):
                    only_de = [x for x in de[key] if de[key].count(x) > fr[key].count(x)]
                    only_fr = [x for x in fr[key] if fr[key].count(x) > de[key].count(x)]
                    notes.append(f"{key} : seulement de {sorted(set(only_de))}, seulement fr {sorted(set(only_fr))}")
        if re.search(r"[„]|(?<=\w) [-–] (?=\w)|—(?! (?:Dr|[A-ZÀ-Ý]))", text):
            notes.append("guillemets allemands ou tirets à revoir")
        if notes:
            bad += 1
            print(path.relative_to(ROOT), *notes, sep="\n  ")
    print(f"{len(files)} fichiers, {bad} à revoir")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
