import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { readFile } from 'node:fs/promises'
import { JSDOM } from 'jsdom'

const root = new URL('../packages/bot-directory/', import.meta.url)
async function host(value = null) {
  const { outputFiles } = await build({ entryPoints: [new URL('src/index.ts', root).pathname],
    bundle: true, write: false, format: 'esm' })
  const { default: extension } = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].text).toString('base64'))
  let revision = 0
  const commands = new Map()
  extension.activate({ commands: { register: (id, handler) => commands.set(id, handler) },
    async invokeCapability(permission, action, args) {
      assert.equal(permission, 'storage.' + action)
      assert.equal(args.key, 'workspace')
      if (action === 'read') return { revision, value, persistent: true }
      assert.equal(action, 'write')
      if (revision !== args.revision) throw Error('STORAGE_CONFLICT')
      value = structuredClone(args.value)
      return { revision: ++revision, persistent: true }
    } })
  return { run: commands.get('buzzni.bot-directory.manage'), saved: () => value }
}

test('38 distinct entries, one-click add, custom names and stale edits', async () => {
  const { run, saved } = await host()
  const { catalog } = await run({ op: 'list' })
  assert.equal(catalog.length, 38)
  assert.equal(new Set(catalog.map(row => row.id)).size, 38)
  const all = await run({ op: 'all', revision: 0 })
  assert.equal(all.selected.length, 38)
  assert.equal((await run({ op: 'all', revision: 1 })).selected.length, 38)
  await assert.rejects(run({ op: 'remove', id: 'cue', revision: 0 }))
  const next = await run({ op: 'remove', id: 'cue', revision: all.revision })
  assert.equal(next.selected.length, 37)
  for (const name of ['뮤즈', '  mUsE ', 'https://example.org', '비밀\n키', '']) {
    await assert.rejects(run({ op: 'custom', name, revision: next.revision }))
  }
  const custom = await run({ op: 'custom', name: ' 기획 도우미 ', revision: next.revision })
  assert.equal(custom.selected.length, 38)
  assert.ok(JSON.stringify(saved()).includes('기획 도우미'))
  assert.deepEqual((await run({ op: 'list' })).selected, custom.selected)
  await assert.rejects(run({ op: 'add', id: 'unknown', revision: custom.revision }))
})

test('a saved custom name survives a catalog entry with the same name added later', async () => {
  const { run } = await host(['local:Cue', 'dots'])
  const list = await run({ op: 'list' })
  assert.deepEqual(list.selected, ['local:Cue', 'dots'])
  const next = await run({ op: 'remove', id: 'local:Cue', revision: list.revision })
  assert.deepEqual(next.selected, ['dots'])
  const broken = await host(['local:https://example.org'])
  await assert.rejects(broken.run({ op: 'list' }), /INVALID_LIST/)
})

test('panel filters by aliases, keeps drafts out of storage and renders names safely', async () => {
  const { run, saved } = await host()
  const dom = new JSDOM(await readFile(new URL('panel.html', root), 'utf8'), {
    url: 'https://example.invalid/?language=ko', runScripts: 'dangerously',
    beforeParse(win) {
      win.saycodePanel = { ready: Promise.resolve(), invokeCommand: (_, [request]) => run(request) }
    },
  })
  const doc = dom.window.document
  const tick = () => new Promise(resolve => setImmediate(resolve))
  await tick()
  const search = doc.querySelector('#search')
  search.value = '큐이'
  search.dispatchEvent(new dom.window.Event('input'))
  assert.equal(doc.querySelectorAll('#rows li').length, 1)
  doc.querySelector('#rows button').click()
  await tick()
  assert.ok(doc.querySelector('#recipient').textContent.includes('Cue'))
  doc.querySelector('#template').click()
  assert.match(doc.querySelector('#draft').value, /Cue/)
  assert.doesNotMatch(doc.querySelector('#draft').value, /https?:|check_in/)
  doc.querySelector('#draft').value = '자료를 검토해 줘'
  doc.querySelector('#draft').dispatchEvent(new dom.window.Event('input'))
  assert.equal(doc.querySelector('#template').disabled, true)
  doc.querySelector('#copy').click()
  assert.match(doc.querySelector('#feedback').textContent, /직접 복사/)
  assert.equal(doc.querySelector('#draft').selectionEnd, '자료를 검토해 줘'.length)
  doc.querySelector('#all').click()
  await tick()
  assert.ok(!JSON.stringify(saved()).includes('검토'))
  assert.equal(doc.querySelector('#draft').value, '자료를 검토해 줘')
  assert.equal(doc.querySelector('#recipient').options.length, 38)
  dom.window.close()
})
