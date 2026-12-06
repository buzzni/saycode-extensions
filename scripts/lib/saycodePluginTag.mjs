/**
 * Checks that a `saycode-plugin-v<version>` release tag names the version the tagged commit actually ships.
 *
 * Users pin the Claude Code plugin marketplace to a release tag or its commit SHA, and Claude Code reads the
 * plugin version from `plugin.json` (a marketplace entry `version`, if one is ever added, must agree). A tag
 * whose name disagrees with those files would publish one version under another's name.
 */

export const TAG_PREFIX = 'saycode-plugin-v'

/**
 * @param {{ tag: string, plugin: { name: string, version: string }, marketplace: { plugins: Array<{ name: string, version?: string }> } }} release
 * @returns {string[]} what is wrong; empty when the tag may stand
 */
export function tagProblems({ tag, plugin, marketplace }) {
  if (!tag.startsWith(TAG_PREFIX)) return [`tag ${tag} does not start with ${TAG_PREFIX}`]

  const problems = []
  const tagVersion = tag.slice(TAG_PREFIX.length)
  if (tagVersion !== plugin.version) {
    problems.push(`tag ${tag} names version ${tagVersion}, but plugin.json says ${plugin.version}`)
  }
  const entry = marketplace.plugins.find((candidate) => candidate.name === plugin.name)
  if (!entry) {
    problems.push(`marketplace.json has no entry named ${plugin.name}`)
  } else if (entry.version !== undefined && entry.version !== plugin.version) {
    problems.push(`marketplace.json lists ${plugin.name} ${entry.version}, but plugin.json says ${plugin.version}`)
  }
  return problems
}
