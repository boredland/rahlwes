// One-page profile, A4. Every statement here is taken from the public pages (Über mich, Archivrecherche,
// Für Museen, Impressum); nothing is added. The fee is left out on purpose: a sheet that journalists and
// third parties pass on should not carry a price list. Language comes from `--input lang=de|en`.
#let lang = sys.inputs.at("lang", default: "de")
#let blue = rgb("#5763a5")
#let orange = rgb("#d25300")
#let ink = rgb("#342c27")
#let muted = rgb("#6b625c")

#let tr(de, en) = if lang == "de" { de } else { en }

#set page(paper: "a4", margin: (x: 20mm, top: 18mm, bottom: 16mm), footer: context {
  set text(size: 7.5pt, fill: muted)
  line(length: 100%, stroke: 0.4pt + rgb("#d9d3cd"))
  v(1.5mm)
  tr[Ann-Kathrin Rahlwes · Martin-Luther-Straße 34 · 60389 Frankfurt am Main · letstalk\@rahlwes.eu · rahlwes.eu][Ann-Kathrin Rahlwes · Martin-Luther-Straße 34 · 60389 Frankfurt am Main, Germany · letstalk\@rahlwes.eu · rahlwes.eu]
})
#set text(font: "PT Sans", fallback: false, fill: ink, size: 9.6pt, lang: lang)
#set par(leading: 0.62em, spacing: 0pt, justify: false)

#let h2(body) = {
  v(5.5mm)
  text(size: 10.5pt, weight: "bold", fill: blue, tracking: 0.08em, upper(body))
  v(1.6mm)
}
#let bullet(body) = grid(columns: (3.2mm, 1fr), row-gutter: 0pt, text(fill: orange, weight: "bold")[·], body)

#grid(columns: (1fr, auto), align: (left + horizon, right + horizon),
  image("build/rahlwes-logo.svg", width: 62mm),
  text(size: 8pt, fill: muted, tracking: 0.12em, upper(tr[Profil][Profile])),
)
#v(3mm)
#line(length: 100%, stroke: 2pt + orange)
#v(5mm)

#grid(columns: (1fr, 47mm), column-gutter: 10mm,
  [
    #block(spacing: 0pt, text(size: 19pt, weight: "bold")[Ann-Kathrin Rahlwes])
    #v(1.6mm)
    #block(spacing: 0pt, text(size: 10pt, fill: muted, tracking: 0.04em)[#tr[Historikerin, Frankfurt am Main][Historian, Frankfurt am Main]])
    #v(4.4mm)
    #tr[
      Seit 2013 bin ich als Historikerin selbständig tätig. Ich helfe Familien, Unternehmen und Museen, historische Themen zu erforschen und aufzuarbeiten. Dabei verbinde ich Objektgeschichten mit Menschen und ihrem Leben, um herauszufinden, wer sie waren, wie sie lebten und was ihnen wichtig war.
    ][
      I have been working as a freelance historian since 2013. I help families, companies and museums to research and reappraise historical topics. I combine object histories with people and their lives to find out who they were, how they lived and what was important to them.
    ]
    #v(3.2mm)
    #tr[
      Meinen Magister in Politikwissenschaft, Mittlere und Neuere Geschichte sowie Philosophie habe ich 2011 abgeschlossen. Von 2003 bis 2013 war ich in der historisch-politischen Bildung engagiert.
    ][
      I completed my master's degree in political science, medieval and modern history and philosophy in 2011, and was involved in historical and political education from 2003 to 2013.
    ]
  ],
  // Portrait slot: filled by the generator when a photo with a named photographer is supplied.
  if sys.inputs.at("portrait", default: "") != "" {
    image(sys.inputs.at("portrait"), width: 47mm)
  },
)

#h2(tr[Leistungen][Services])
#tr[
  #bullet[*Archivrecherche* in Frankfurt, Hessen und darüber hinaus: Akten zu Familien, Unternehmen, Gebäuden und Objekten, Transkription historischer Handschriften auf Deutsch, Französisch und Englisch.]
  #v(1.2mm)
  #bullet[*Familienforschung* in Frankfurt, auch zu Verfolgten des Nationalsozialismus.]
  #v(1.2mm)
  #bullet[*Für Museen:* Recherche und Forschung, Ausstellungskonzepte und Ausstellungstexte, Faktencheck, Wissenschaftskommunikation und Beratung.]
  #v(1.2mm)
  #bullet[*Digitale Kulturvermittlung* und *Unterrichtsmaterial* für Museen, Gedenkstätten, Stiftungen und Bildungsträger.]
][
  #bullet[*Archival research* in Frankfurt, Hesse and beyond: records on families, companies, buildings and objects, transcription of historical manuscripts in German, French and English.]
  #v(1.2mm)
  #bullet[*Family research* in Frankfurt, including people persecuted under National Socialism.]
  #v(1.2mm)
  #bullet[*For museums:* research, exhibition concepts and exhibition texts, fact-checking, science communication and consulting.]
  #v(1.2mm)
  #bullet[*Digital cultural mediation* and *teaching material* for museums, memorial sites, foundations and education providers.]
]

#h2(tr[Ausgewählte Projekte][Selected projects])
#tr[
  #bullet[*Frankfurt History App*, Historisches Museum Frankfurt (2022): wissenschaftliche Redaktion, historische Recherche und Texte zum Themen-Layer „Frankfurt und der Nationalsozialismus“, gemeinsam mit drei weiteren Personen.]
  #v(1.2mm)
  #bullet[*Stadtlabor „Schwierige Dinge“*, Historisches Museum Frankfurt (2018): Begleitung von Teilnehmenden bei Archivrecherchen zu Familienbesitz, gemeinsam mit dem Archivar Johannes Beermann (Fritz Bauer Institut).]
  #v(1.2mm)
  #bullet[*HAUTNAH. Die Filmkostüme von Barbara Baum*, DFF – Deutsches Filminstitut & Filmmuseum (2018/2019): Konzeption, Erhebung und Auswertung der Besucherevaluation der inklusiven Ausstellung.]
  #v(1.2mm)
  #bullet[*Unterrichtsmaterial zum Kurzfilm „DIE FAMILIE WAR JÜDISCH …“*, im Auftrag des Fritz Bauer Instituts.]
][
  #bullet[*Frankfurt History App*, Historisches Museum Frankfurt (2022): scholarly editing, historical research and texts for the theme layer “Frankfurt and National Socialism”, together with three other people.]
  #v(1.2mm)
  #bullet[*Stadtlabor “Schwierige Dinge”*, Historisches Museum Frankfurt (2018): supported participants with archival research on family belongings, together with the archivist Johannes Beermann (Fritz Bauer Institute).]
  #v(1.2mm)
  #bullet[*HAUTNAH. The film costumes of Barbara Baum*, DFF – German Film Institute & Film Museum (2018/2019): design, data collection and analysis of the visitor evaluation of the inclusive exhibition.]
  #v(1.2mm)
  #bullet[*Teaching material for the short film “DIE FAMILIE WAR JÜDISCH …”*, commissioned by the Fritz Bauer Institute.]
]

#h2(tr[Vorträge und Workshops][Talks and workshops])
#tr[
  #bullet[Gaming im Museum. Spielerisch analog und digital vermitteln, Museumsverband Hessen (17.02.2025)]
  #v(1.2mm)
  #bullet[Objektgeschichte vermitteln, Museumsverband Hessen (11.10.2024)]
][
  #bullet[Gaming in the museum. Communicating analog and digital in a playful way, Museumsverband Hessen (17 Feb 2025)]
  #v(1.2mm)
  #bullet[Communicating object history, Museumsverband Hessen (11 Oct 2024)]
]

#h2(tr[Kontakt][Contact])
#grid(columns: (auto, 1fr), column-gutter: 5mm, row-gutter: 1.4mm,
  text(fill: muted)[#tr[E-Mail][Email]], text(weight: "bold")[letstalk\@rahlwes.eu],
  text(fill: muted)[#tr[Telefon][Phone]], [+49 693 487 6377],
  text(fill: muted)[#tr[Web][Web]], [rahlwes.eu],
  text(fill: muted)[LinkedIn], [linkedin.com/in/ann-kathrin-rahlwes-a7359126b],
  text(fill: muted)[Instagram], [\@historahlwes],
)
