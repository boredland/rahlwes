// Stands in for .claude/skills/archivsuche/archivsuche.mjs in test/suchabo.test.ts: answers
// from the JSON file in $FAKE_ANTWORTEN instead of the archives, and logs each search.
import { appendFileSync, readFileSync } from 'node:fs'

const answers = () => JSON.parse(readFileSync(process.env.FAKE_ANTWORTEN, 'utf8'))

export function catalog() {
  return answers().quellen
}

export async function search(params) {
  appendFileSync(process.env.FAKE_PROTOKOLL, `${JSON.stringify(params)}\n`)
  const a = answers()
  if (a.fehler) throw new Error(a.fehler)
  return a.seiten[params.cursor ?? 'start']
}
