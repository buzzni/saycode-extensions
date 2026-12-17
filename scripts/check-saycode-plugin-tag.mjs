#!/usr/bin/env node
/**
 * Fails unless the given `saycode-plugin-v<version>` tag matches the Claude Code plugin's version in this
 * checkout. Run from the tagged checkout: `node scripts/check-saycode-plugin-tag.mjs saycode-plugin-v0.1.0`.
 */
import { readFile } from 'node:fs/promises'

import { tagProblems } from './lib/saycodePluginTag.mjs'

const readJson = async (path) => JSON.parse(await readFile(new URL(path, import.meta.url), 'utf8'))

const tag = process.argv[2] ?? ''
const problems = tagProblems({
  tag,
  plugin: await readJson('../ai-plugins/claude/saycode/.claude-plugin/plugin.json'),
  marketplace: await readJson('../.claude-plugin/marketplace.json'),
})

if (problems.length > 0) {
  for (const problem of problems) console.error(problem)
  process.exit(1)
}
console.log(`${tag} matches the saycode plugin version`)
