/**
 * Guessed Hebrew spellings of a German-Jewish name, for catalogues that hold Hebrew records
 * (the National Library of Israel). This is a guess and is labelled as one wherever it is
 * shown: Hebrew spelling of a German name is not fixed (Weiss is וייס or ווייס, Kohn is כהן
 * or קון), and a given name often has a Hebrew equivalent rather than a transliteration
 * (Jakob is יעקב). A user who knows the spelling passes it with `--hebraeisch`.
 */

/** Known spellings, checked first. Names with a Hebrew equivalent, and frequent surnames. */
const KNOWN: Record<string, string[]> = {
  abraham: ["אברהם"],
  isaak: ["יצחק"],
  isaac: ["יצחק"],
  jakob: ["יעקב"],
  jacob: ["יעקב"],
  moses: ["משה"],
  moritz: ["מוריץ", "משה"],
  salomon: ["שלמה", "סלומון"],
  david: ["דוד"],
  samuel: ["שמואל"],
  josef: ["יוסף"],
  joseph: ["יוסף"],
  benjamin: ["בנימין"],
  nathan: ["נתן"],
  aron: ["אהרן"],
  aaron: ["אהרן"],
  baruch: ["ברוך"],
  sara: ["שרה"],
  sarah: ["שרה"],
  rachel: ["רחל"],
  lea: ["לאה"],
  hanna: ["חנה"],
  hannah: ["חנה"],
  miriam: ["מרים"],
  esther: ["אסתר"],
  ruth: ["רות"],
  leo: ["ליאו"],
  max: ["מקס"],
  anna: ["אנה"],
  cohn: ["כהן", "קון"],
  kohn: ["כהן", "קון"],
  cohen: ["כהן"],
  kahn: ["כהן", "קאהן"],
  levi: ["לוי"],
  levy: ["לוי"],
  katz: ["כץ"],
  frank: ["פרנק"],
  rothschild: ["רוטשילד"],
  baeck: ["בק"],
};

const FINAL: Record<string, string> = { כ: "ך", מ: "ם", נ: "ן", פ: "ף", צ: "ץ" };
const VOWEL = /[aeiouy]/;

/** One rule-based spelling. `alt` picks the second choice where German letters have two. */
export function transliterateWord(word: string, alt = false): string {
  const w = word
    .toLowerCase()
    .replace(/ß/g, "ss")
    .replace(/ä/g, "ae")
    .replace(/ö/g, "oe")
    .replace(/ü/g, "ue")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z]/g, "");
  let out = "";
  let i = 0;
  const at = (s: string) => w.startsWith(s, i);
  while (i < w.length) {
    const start = i === 0;
    const prev = w[i - 1] ?? "";
    // Double consonants are written once.
    if (i > 0 && w[i] === prev && !VOWEL.test(w[i]!)) {
      i++;
      continue;
    }
    const rules: [string, string][] = [
      // Inside a compound, st before these is still spoken "scht" (Löwenstein, Rosenstern).
      ["stein", "שטיין"],
      ["stern", "שטרן"],
      ["stadt", "שטט"],
      ["tsch", "טש"],
      ["sch", "ש"],
      ["st", start ? "שט" : "סט"],
      ["sp", start ? "שפ" : "ספ"],
      ["th", "ט"],
      ["ph", "פ"],
      ["ck", "ק"],
      ["ch", "כ"],
      ["tz", "צ"],
      ["ei", "יי"],
      ["ai", "יי"],
      ["ey", "יי"],
      ["ay", "יי"],
      ["ie", "י"],
      ["eu", "וי"],
      ["aeu", "וי"],
      ["au", "או"],
      ["ae", start ? "א" : ""],
      ["oe", start ? "א" : alt ? "ו" : "ע"],
      ["ue", start ? "אי" : alt ? "ו" : "י"],
    ];
    const hit = rules.find(([g]) => at(g));
    if (hit) {
      out += hit[1];
      i += hit[0].length;
      continue;
    }
    const c = w[i]!;
    const next = w[i + 1] ?? "";
    const vowelBefore = VOWEL.test(prev);
    switch (c) {
      case "a":
      case "e":
        out += start ? "א" : "";
        break;
      case "i":
      case "y":
        out += start ? "אי" : "י";
        break;
      case "o":
      case "u":
        out += start ? "או" : "ו";
        break;
      case "s":
        out += vowelBefore && VOWEL.test(next) ? "ז" : "ס";
        break;
      case "z":
        out += "צ";
        break;
      case "w":
        out += alt && start ? "וו" : "ו";
        break;
      case "v":
        out += alt ? "פ" : "ו";
        break;
      case "f":
        out += "פ";
        break;
      case "k":
      case "q":
        out += alt && start ? "כ" : "ק";
        break;
      case "c":
        out += /[eiy]/.test(next) ? "צ" : "ק";
        break;
      case "x":
        out += "קס";
        break;
      case "j":
        out += "י";
        break;
      case "h":
        // A German h after a vowel only lengthens it.
        if (!vowelBefore) out += "ה";
        break;
      default:
        out += { b: "ב", d: "ד", g: "ג", l: "ל", m: "מ", n: "נ", p: "פ", r: "ר", t: "ט" }[c] ?? "";
    }
    i++;
  }
  const last = out.at(-1);
  return last && FINAL[last] ? out.slice(0, -1) + FINAL[last] : out;
}

/** Guessed spellings of a whole name, most likely first, at most three. */
export function guessHebrew(name: string): string[] {
  const words = name.split(/[\s,]+/).filter((w) => /\p{L}/u.test(w));
  if (!words.length || words.some((w) => /[\u0590-\u05FF]/.test(w))) return [];
  const per = words.map((w) => {
    const known = KNOWN[w.toLowerCase().replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue")];
    return [...new Set([...(known ?? []), transliterateWord(w), transliterateWord(w, true)])].filter(Boolean);
  });
  const variants = [per.map((p) => p[0]).join(" "), per.map((p) => p[1] ?? p[0]).join(" "), per.map((p) => p.at(-1)).join(" ")];
  return [...new Set(variants)].slice(0, 3);
}

export function isHebrew(text: string | undefined): boolean {
  return !!text && /[\u0590-\u05FF]/.test(text);
}
