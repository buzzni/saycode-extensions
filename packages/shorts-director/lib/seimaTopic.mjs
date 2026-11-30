import { constants } from 'node:fs'
import { lstat, open, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { sha256 } from './takeState.mjs'

const MAX_BYTES = 64 * 1024
const FILE_NAME = /^[\p{L}\p{N}][\p{L}\p{N}._-]{0,100}\.md$/iu
const SECRET = /[\w.+-]+@[\w.-]+\.[a-z]{2,}|(?:sk-|ghp_|github_pat_|AKIA)[\w-]{12,}|(?:token|password|secret|api[_ -]?key|비밀번호)\s*[:=]/i
const NOTE_DIR = 'release-notes/unreleased'

async function optional(operation) {
  try {
    return await operation()
  } catch (error) {
    if (['ENOENT', 'ENOTDIR', 'ELOOP'].includes(error.code)) return null
    throw error
  }
}

async function list(root, directory) {
  const metadata = await optional(() => lstat(join(root, directory)))
  return metadata?.isDirectory() ? await readdir(join(root, directory), { withFileTypes: true }) : []
}

async function read(root, path) {
  const file = await optional(() => open(join(root, path), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK))
  if (!file) return ''
  try {
    const stat = await file.stat()
    if (!stat.isFile() || stat.size > MAX_BYTES) return ''
    const bytes = Buffer.alloc(MAX_BYTES)
    const { bytesRead } = await file.read(bytes, 0, bytes.length, 0)
    return bytes.subarray(0, bytesRead).toString('utf8')
  } finally {
    await file.close()
  }
}

function plain(text) {
  const labels = text.replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
  const words = labels.split(/<[^<>]*>|[<>]|https?:\/\/\S+/g).join('')
  return words
    .replace(/^[\s*+-]+/, '')
    .replace(/[*_`]/g, '')
    .replace(/\s+/g, ' ').trim()
}

function useful(text) {
  return text.length >= 10 && text.length <= 500 && /[\p{L}]/u.test(text) && !SECRET.test(text) &&
    !/^(npm|pnpm|yarn|curl|export|sudo|cd|git)\s/i.test(text)
}

function sections(markdown) {
  const result = []
  let section
  let fenced = false
  for (const line of markdown.replace(/<!--[\s\S]*?(?:-->|$)/g, '').split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(line)) { fenced = !fenced; continue }
    if (fenced || !line.trim() || /^\s*(<!--|\||!\[)/.test(line)) continue
    const heading = /^ {0,3}#{1,5}\s+(.+)$/.exec(line)
    if (heading) {
      section = { title: plain(heading[1]), lines: [] }
      result.push(section)
      continue
    }
    const text = plain(line)
    if (section && useful(text)) section.lines.push(text)
  }
  return result
}

function sourceTopics(text, path) {
  const headings = sections(text)
  if (path.startsWith(NOTE_DIR + '/')) {
    const title = headings[0]?.title
    const change = headings.find(section => /^(변경 내용|changes?)$/i.test(section.title))?.lines
    const how = headings.find(section => /^(사용 방법|usage|how to use)$/i.test(section.title))?.lines[0]
    return title && !SECRET.test(title) && change?.length ? [{ title, detail: change[0], how: how ?? change[1], path }] : []
  }
  return headings.filter(section => section.lines.length && section.title && !SECRET.test(section.title)
    && !/^(index|table of contents|license|라이선스|목차|contributors|testing|테스트|개발 환경)$/i.test(section.title))
    .map(section => ({ title: section.title, detail: section.lines[0], how: section.lines[1], path }))
}

async function productPaths(root) {
  const notes = (await list(root, 'release-notes')).some(entry => entry.isDirectory() && entry.name === 'unreleased')
    ? (await list(root, NOTE_DIR)).filter(entry => entry.isFile() && FILE_NAME.test(entry.name)).map(entry => entry.name)
    : []
  const changes = await Promise.all(notes.map(async name => {
    const path = NOTE_DIR + '/' + name
    return { path, updated: (await optional(() => lstat(join(root, path))))?.mtimeMs ?? 0 }
  }))
  changes.sort((left, right) => right.updated - left.updated || left.path.localeCompare(right.path))
  return [...changes.slice(0, 80).map(entry => entry.path), 'CHANGELOG.md', 'README.md']
}

export async function collectCampaignTopics(root) {
  const paths = await productPaths(root)
  const marketing = (await list(root, 'marketing')).filter(entry => entry.isFile() && FILE_NAME.test(entry.name))
    .map(entry => 'marketing/' + entry.name).sort().slice(0, 24)
  return (await Promise.all([...paths, ...marketing].map(async path =>
    sourceTopics(await read(root, path), path).slice(0, 10),
  ))).flat()
}

export async function findSeimaTopic(root) {
  const used = new Set()
  for (const entry of await list(root, 'out')) {
    if (!entry.isFile() || !/^seima-[a-f0-9]{32}\.json$/.test(entry.name)) continue
    try {
      const result = JSON.parse(await read(root, 'out/' + entry.name))
      if (result.kind === 'sayform-review' && result.source) used.add(result.source.topicId)
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error
    }
  }

  let found = false
  for (const path of await productPaths(root)) {
    for (const topic of sourceTopics(await read(root, path), path)) {
      found = true
      const topicId = sha256(JSON.stringify([topic.title, topic.detail]))
      if (!used.has(topicId)) return { ...topic, topicId }
    }
  }
  throw new Error(found ? 'SEIMA_NO_NEW_SOURCE: 아직 다루지 않은 소재가 없습니다.' : 'SEIMA_NO_SOURCE: 읽을 수 있는 프로젝트 소개나 변경 내용이 없습니다.')
}
