import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { promisify } from 'node:util'
import { findSeimaTopic } from '../lib/seimaTopic.mjs'

const exec = promisify(execFile)
const cli = new URL('../bin/shorts-director.mjs', import.meta.url).pathname
const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))

test('web campaign uses the AI search evidence and rejects unobserved sources', () => inProject(async root => {
  // A portable CLI fixture emits the same JSONL envelope as the hosted-search runner.
  const goal = '세이코드 홍보해줘'
  const direction = '작은 개발팀에 맞춰줘'
  const url = 'https://example.com/product/workflows'
  const fixture = join(root, 'codex')
  const events = [
    { type: 'item.completed', item: { type: 'web_search', action: { type: 'search' }, results: [{ url, title: '공개 제품 안내' }] } },
    { type: 'item.completed', item: { type: 'agent_message', text: JSON.stringify({
      plan: { audience: direction, message: '검토 흐름을 한곳에서 관리합니다.', action: '공개 가이드 읽기', reason: '가이드의 예시 동선을 사용합니다.' },
      findings: [{ url, detail: '프로젝트를 열어 작업 흐름을 확인할 수 있습니다.' }],
      drafts: [{ channel: '블로그', title: '팀을 위한 안내', body: '공개 가이드의 예시를 따라 해 보세요.' },
        { channel: 'SNS', title: '작은 팀의 검토 흐름', body: '공개 가이드에서 첫 단계부터 확인하세요.' }],
    }) } },
    { type: 'turn.completed' },
  ]
  const brief = Buffer.from(JSON.stringify({ goal, direction })).toString('base64url')
  await writeFile(join(root, 'README.md'), 'PROJECT_ONLY_SECRET_FIXTURE')
  async function run(response) {
    await writeFile(fixture, [
      '#!' + process.execPath,
      "const fs = require('node:fs'); const assert = require('node:assert/strict');",
      'const input = fs.readFileSync(0, "utf8");',
      'assert.notEqual(process.cwd(), ' + JSON.stringify(root) + ');',
      'assert.ok(process.argv.includes("--ignore-user-config"));',
      'assert.ok(process.argv.includes("read-only"));',
      'assert.ok(process.argv.includes("web_search=\\"live\\""));',
      'assert.ok(input.includes(' + JSON.stringify(goal) + '));',
      'assert.ok(input.includes(' + JSON.stringify(direction) + '));',
      'assert.ok(!input.includes("PROJECT_ONLY_SECRET_FIXTURE"));',
      'console.log(' + JSON.stringify(response.map(event => JSON.stringify(event)).join('\n')) + ');',
    ].join('\n'), { mode: 0o700 })
    return exec(process.execPath, [cli, 'web-campaign-review', 'a'.repeat(32), '--brief=' + brief],
      { cwd: root, env: { ...process.env, PATH: root } })
  }
  const { stdout } = await run(events)
  const result = JSON.parse(stdout.trim().split('\n').at(-1))
  assert.equal(result.version, 2)
  assert.equal(result.plan.audience, direction)
  assert.deepEqual(result.sources, [{ url, title: '공개 제품 안내', detail: '프로젝트를 열어 작업 흐름을 확인할 수 있습니다.' }])
  assert.equal(result.drafts.length, 2)
  await assert.rejects(run(events.slice(1)), /SEIMA_CAMPAIGN_NO_WEB_SOURCE/)
  const invented = structuredClone(events)
  invented[0].item.results[0].url = 'https://example.com/elsewhere'
  await assert.rejects(run(invented), /SEIMA_CAMPAIGN_NO_WEB_SOURCE/)
  await assert.rejects(run([events[0], { type: 'item.started', item: { type: 'command_execution' } }, ...events.slice(1)]),
    /SEIMA_CAMPAIGN_AI_FAILED/)
  await assert.rejects(run([{ type: 'turn.failed', error: { message: 'API token secret-fixture' } }]), error => {
    assert.match(error.stderr, /SEIMA_CAMPAIGN_AI_FAILED/)
    assert.doesNotMatch(error.stderr + error.stdout, /secret-fixture/)
    return true
  })
  assert.deepEqual((await readdir(root)).sort(), ['README.md', 'codex'])
}))

async function inProject(run) {
  const root = await mkdtemp(join(tmpdir(), 'sd-cli-'))
  try {
    await run(root)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
}

test('--version prints the package version', async () => {
  const { stdout } = await exec(process.execPath, [cli, '--version'])
  assert.equal(stdout.trim(), pkg.version)
})

test('usage names the shorts-director command', async () => {
  const { stdout } = await exec(process.execPath, [cli])
  assert.match(stdout, /^usage: shorts-director </)
})

test('init prepares any project folder once: ignore rules and an env example, never overwriting', () => inProject(async (root) => {
  await writeFile(join(root, '.gitignore'), 'node_modules/\n.env\n')
  const first = await exec(process.execPath, [cli, 'init', '--offline'], { cwd: root })
  assert.match(first.stdout, /\.env\.example/)
  const ignore = await readFile(join(root, '.gitignore'), 'utf8')
  assert.ok(ignore.startsWith('node_modules/\n.env\n'), 'existing rules are kept')
  for (const entry of ['knowledge/', 'takes/', 'audio/', 'out/', 'jobs/', '.work/', 'stills/']) assert.ok(ignore.split('\n').includes(entry), entry)
  assert.equal(ignore.split('\n').filter((line) => line === '.env').length, 1, 'no duplicate lines')
  const example = await readFile(join(root, '.env.example'), 'utf8')
  assert.match(example, /^LTX_URL=/m)
  assert.match(example, /^QWEN_TTS_URL=/m)
  assert.match(example, /^# QWEN_TTS_TOKEN=/m)

  await writeFile(join(root, '.env.example'), 'mine\n')
  await exec(process.execPath, [cli, 'init', '--offline'], { cwd: root })
  assert.equal(await readFile(join(root, '.env.example'), 'utf8'), 'mine\n')
  assert.equal(await readFile(join(root, '.gitignore'), 'utf8'), ignore)
}))

test('music lists the CC0 tracks a plan can pick, with their mood, without downloading anything', async () => {
  const { stdout } = await exec(process.execPath, [cli, 'music'], { env: { PATH: process.env.PATH, HOME: tmpdir() } })
  assert.match(stdout, /be-chillin\s+느긋한 그루브/)
  assert.match(stdout, /CC0/)
  assert.match(stdout, /"music": \{ "track"/)
})

test('looks lists the genre looks a plan can pick', async () => {
  const { stdout } = await exec(process.execPath, [cli, 'looks'])
  for (const id of ['clean', 'vlog', 'news', 'recipe', 'review', 'ad', 'drama', 'calm']) assert.match(stdout, new RegExp(`^${id}\\s`, 'm'))
  assert.match(stdout, /"look": "/)
})

test('review rejects an invalid run ID and a plan outside the short review length', () => inProject(async (root) => {
  const run = (id) => exec(process.execPath, [cli, 'review', id], { cwd: root })
  await assert.rejects(run('../outside'), /실행 ID/)
  await writeFile(join(root, 'plan.json'), JSON.stringify({ moments: [{ seconds: 16 }] }))
  await assert.rejects(run('a'.repeat(32)), /10~15초/)
}))

test('auto-review reports that it found no source without requiring a plan file', () => inProject(async (root) => {
  await assert.rejects(
    exec(process.execPath, [cli, 'auto-review', 'a'.repeat(32)], { cwd: root }),
    /SEIMA_NO_SOURCE/,
  )
}))

test('chooses release notes ahead of README and skips used topics and symbolic sources', () => inProject(async (root) => {
  await mkdir(join(root, 'release-notes', 'unreleased'), { recursive: true })
  await mkdir(join(root, 'out'))
  await writeFile(join(root, 'README.md'), '# 파일 검색\n프로젝트에서 이름으로 파일을 빠르게 찾습니다.\n')
  const note = 'release-notes/unreleased/review.md'
  await writeFile(join(root, note), '# 설정 변경 보기 <\n## 변경 내용\n변경한 설정을 <strong>목록</strong>에서 바로 확인할 수 있습니다.\n## 사용 방법\n<a href="https://example.test">파일 이름</a>을 눌러 바뀐 줄을 확인합니다.\n')
  await symlink(join(root, 'README.md'), join(root, 'CHANGELOG.md'))
  const first = await findSeimaTopic(root)
  assert.equal(first.path, note)
  assert.equal(first.title, '설정 변경 보기')
  assert.equal(first.detail, '변경한 설정을 목록에서 바로 확인할 수 있습니다.')
  assert.equal(first.how, '파일 이름을 눌러 바뀐 줄을 확인합니다.')
  const markUsed = topic => writeFile(join(root, 'out', 'seima-' + topic.topicId.slice(0, 32) + '.json'),
    JSON.stringify({ kind: 'sayform-review', source: { topicId: topic.topicId } }))
  await markUsed(first)
  const second = await findSeimaTopic(root)
  assert.equal(second.path, 'README.md')
  await markUsed(second)
  await assert.rejects(findSeimaTopic(root), /SEIMA_NO_NEW_SOURCE/)
}))

test('campaign-review researches project evidence and drafts according to the goal', () => inProject(async (root) => {
  await writeFile(join(root, 'README.md'), '# 세이코드\n\n기획 내용을 바탕으로 미리보기를 열어 수정할 수 있습니다.\n아이디어를 한 문장으로 설명하고 첫 화면을 확인하세요.\n')
  await mkdir(join(root, 'marketing'))
  await writeFile(join(root, 'marketing', 'customer-questions.md'), '# 고객 질문\n\n처음 써보는 분들이 어떤 프로젝트로 시작해야 할지 자주 물어봅니다.\n')
  async function campaign(id, goal, direction = '') {
    const { stdout } = await exec(process.execPath, [cli, 'campaign-review', id, '--brief=' + Buffer.from(JSON.stringify({ goal, direction })).toString('base64url')], { cwd: root })
    return JSON.parse(stdout.trim().split('\n').at(-1))
  }
  const promotion = await campaign('a'.repeat(32), '세이코드를 더 많은 사람에게 알리고 싶어')
  assert.equal(promotion.kind, 'seima-campaign-review')
  assert.equal(promotion.sources[0].path, 'README.md')
  assert.ok(promotion.sources.some(source => source.path === 'marketing/customer-questions.md'))
  assert.ok(promotion.drafts.some(draft => draft.body.includes('미리보기')))
  assert.ok(promotion.drafts.length >= 2)
  const adoption = await campaign('b'.repeat(32), '기존 고객에게 새 기능을 알리고 재사용을 늘리고 싶어')
  assert.notEqual(adoption.plan.audience, promotion.plan.audience)
  assert.notDeepEqual(adoption.drafts.map(draft => draft.channel), promotion.drafts.map(draft => draft.channel))
  const revised = await campaign('c'.repeat(32), promotion.goal, '작은 개발팀에 맞춰줘')
  assert.match(revised.plan.audience, /작은 개발팀/)
  assert.match(revised.drafts[0].body, /작은 개발팀/)
  assert.deepEqual((await readdir(root)).sort(), ['README.md', 'marketing'])
}))

test('campaign-review refuses missing product evidence without writing project files', () => inProject(async (root) => {
  await mkdir(join(root, 'marketing'))
  await writeFile(join(root, 'marketing', 'customer-feedback.md'), '# 고객 반응\n\n우리가 원하는 내용을 기능으로 만들어 주세요.\n')
  const brief = Buffer.from(JSON.stringify({ goal: '세이코드를 알리고 싶어', direction: '' })).toString('base64url')
  await assert.rejects(exec(process.execPath, [cli, 'campaign-review', 'd'.repeat(32), '--brief=' + brief], { cwd: root }), /SEIMA_CAMPAIGN_NO_SOURCE/)
  assert.deepEqual(await readdir(root), ['marketing'])
}))
