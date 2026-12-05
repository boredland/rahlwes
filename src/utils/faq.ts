export type FaqItem = { question: string; answer: string }

/** The heading each locale's FAQ section carries; `translate` renders the German one into these. */
const FAQ_HEADING = /^(?:häufige fragen|frequently asked questions|foire aux questions|faq)$/i

/**
 * Flattens the inline markdown a visible answer may contain, so the markup carries the same text.
 * Astro's typography pass renders `c'est` as `c’est`; the apostrophe is mirrored so the
 * markup stays character-identical to what a reader sees.
 */
function plain(markdown: string): string {
  return markdown
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[*_`]/g, '')
    .replace(/(\p{L})'(\p{L})/gu, '$1\u2019$2')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * Reads question/answer pairs from the visible FAQ section of an entry's markdown, so
 * the FAQPage markup cannot drift from what the page shows. The section is the
 * `##` heading named above; each `###` below it is a question and the prose up to the
 * next heading is its answer.
 */
export function extractFaq(body: string | undefined): FaqItem[] {
  if (!body) return []

  const items: FaqItem[] = []
  let inSection = false
  let question: string | null = null
  let answer: string[] = []

  const flush = () => {
    if (question && answer.length > 0) items.push({ question, answer: plain(answer.join(' ')) })
    question = null
    answer = []
  }

  for (const line of body.split('\n')) {
    const heading = line.match(/^(#{2,3})\s+(.+?)\s*$/)
    if (heading) {
      const [, hashes, text] = heading
      if (hashes === '##') {
        flush()
        inSection = FAQ_HEADING.test(plain(text))
        continue
      }
      if (inSection) {
        flush()
        question = plain(text)
        continue
      }
    }
    if (inSection && question && line.trim()) answer.push(line.trim())
  }
  flush()

  return items
}
