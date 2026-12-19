#!/usr/bin/env node
// Stands in for .claude/skills/archivsuche/search.mjs in test/suchabo.test.ts: answers from
// the JSON file in $FAKE_ANTWORTEN instead of the network, and logs each call's arguments.
import { appendFileSync, readFileSync } from 'node:fs'

const args = process.argv.slice(2)
appendFileSync(process.env.FAKE_PROTOKOLL, `${JSON.stringify(args)}\n`)
const answers = JSON.parse(readFileSync(process.env.FAKE_ANTWORTEN, 'utf8'))

if (args.includes('--quellen')) {
  console.log(JSON.stringify(answers.quellen))
  process.exit(0)
}
if (answers.fehler) {
  console.error(answers.fehler)
  process.exit(1)
}
const at = args.indexOf('--cursor')
console.log(JSON.stringify(answers.seiten[at === -1 ? 'start' : args[at + 1]]))
