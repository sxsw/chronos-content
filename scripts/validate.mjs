#!/usr/bin/env node
// Validates both published documents against images-staging/. Exits 0 on success,
// 1 on any error. Prints every finding before exiting, so a designer who typed
// three bad fields sees three, not one per run — and prints them grouped per file,
// so it is never ambiguous which document a finding came from.
//
// There are two documents on purpose, and they are not interchangeable:
//
//   content.json       the real one. Every build — qa and production alike — reads
//                      it from gh-pages, and publish.yml runs on every push to main,
//                      so what lands here is live on a production map within a minute.
//   content.mock.json  invented data in the real structure, so SCHED-4714 (street
//                      closures) and SCHED-4715 (safety locations) can be built and
//                      QA'd before SXSW delivers the POI data. Published side by side,
//                      and only a non-production build is ever pointed at it.
//
// The split is the safety mechanism: a fake "First Aid Station" at coordinates nobody
// staffs looks exactly like a real one on a map. The `mock` flag below is what makes
// the id-prefix fence (`mock-` required here, refused there) enforceable rather than a
// convention — see MOCK_ID_PREFIX in lib/rules.mjs.

import {readFileSync} from 'node:fs'
import {dirname, join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {validateDocument} from './lib/rules.mjs'

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

/** Every document this repo publishes, and which id-prefix rule each one gets. */
export const DOCUMENTS = [
  {name: 'content.json', mock: false},
  {name: 'content.mock.json', mock: true},
]

export function run({contentPath = join(REPO_ROOT, 'content.json'), assetsDir = join(REPO_ROOT, 'images-staging'), mock = false} = {}) {
  let raw
  try {
    raw = readFileSync(contentPath, 'utf8')
  } catch (error) {
    return {errors: [`could not read ${contentPath}: ${error.message}`], warnings: []}
  }

  let doc
  try {
    doc = JSON.parse(raw)
  } catch (error) {
    return {errors: [`${contentPath} is not valid JSON: ${error.message}`], warnings: []}
  }

  return validateDocument(doc, {assetsDir, mock})
}

/** Validates every document in {@link DOCUMENTS}, keeping each one's findings separate. */
export function runAll({repoRoot = REPO_ROOT, assetsDir = join(repoRoot, 'images-staging')} = {}) {
  return DOCUMENTS.map(({name, mock}) => ({
    name,
    ...run({contentPath: join(repoRoot, name), assetsDir, mock}),
  }))
}

function main() {
  const results = runAll()
  const errorCount = results.reduce((total, result) => total + result.errors.length, 0)

  for (const {name, errors, warnings} of results) {
    if (warnings.length > 0) {
      console.log(`${name}: ${warnings.length} warning(s):`)
      for (const warning of warnings) console.log(`  - ${warning}`)
    }
    if (errors.length > 0) {
      console.error(`${name}: ${errors.length} error(s):`)
      for (const error of errors) console.error(`  - ${error}`)
    }
  }

  if (errorCount > 0) {
    console.error(`\n${errorCount} error(s) across ${results.filter(r => r.errors.length > 0).length} file(s).`)
    process.exit(1)
  }

  console.log(`${results.map(r => r.name).join(' and ')} are valid.`)
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main()
}
