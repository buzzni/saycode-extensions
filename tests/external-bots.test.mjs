import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile } from 'node:fs/promises'
import { parseExtensionManifest } from '@buzzni/saycode-extension-sdk/manifest'
import * as host from '@buzzni/saycode-extension-test-host'
const parse = raw => parseExtensionManifest(raw, { supportedApiVersion: 4, minimumSupportedApiVersion: 2 })
const load = async () => JSON.parse(await readFile(new URL('../packages/dots/extension.json', import.meta.url), 'utf8'))
const grant = 'externalBots.registerProvider'

test('Dots and a manual-only provider use the same test host, without activating code', async () => {
  const raw = await load()
  const [dots] = parse(raw).contributes.externalBotProviders
  assert.equal(dots.providerId, 'openai.dots')
  for (const locale of ['ko','en','ja','zh']) {
    const guide = dots.guides[locale]
    assert.match(guide.subscribe,/check_in/)
    assert.match(guide.subscribe,/message.created/)
    assert.doesNotMatch(JSON.stringify(guide), /https?:|@|whsec_|bearer |\{\{/i)
  }
  const manual = structuredClone(raw)
  Object.assign(manual,{id:'example.other'})
  Object.assign(manual.contributes.externalBotProviders[0], { providerId:'example.other',displayName:'두 번째 봇',
    onboarding:'connector',deliveryCandidates:['manual'],eventNames:[], guideKey:'other.connect',
    guides:{en:{connect:'Open Connections',subscribe:'Run check_in',renew:'Check the connection',stop:'Disconnect'}} })
  const options = { supportedApiVersion:4, approvedPermissions:[grant] }
  assert.equal(host.collectExternalBotProviders([raw, manual],options).length,2)
  assert.deepEqual(host.collectExternalBotProviders([raw],{...options,approvedPermissions:[]}),[])
  assert.deepEqual(host.collectExternalBotProviders([raw],{...options,supportedApiVersion:3}),[])
  assert.throws(()=>host.collectExternalBotProviders([raw,raw],options))
})
test('invalid v1 metadata and additional permissions fail validation', async () => {
  const raw = await load()
  for(const override of [{schemaVersion:2},{setupTemplateVersion:2},{providerId:'saycode.admin'},{url:'x'},
    {deliveryCandidates:['manual']},{eventNames:['other']},{guides:{}},{guides:{en:{connect:'x'}}}]){
    const input=structuredClone(raw)
    Object.assign(input.contributes.externalBotProviders[0],override)
    assert.throws(()=>parse(input))
  }
  for(const permissions of [[], [grant,'network.fetch'],['unknown']]) assert.throws(()=>parse({...raw,permissions}))
  assert.throws(()=>parse({...raw,contributes:{}}))
  assert.throws(()=>parse({...raw,apiVersion:3}))
  raw.contributes.externalBotProviders.push(raw.contributes.externalBotProviders[0])
  assert.throws(()=>parse(raw))
})

test('Muse and Claude Duet expose only manual inbox actions alongside Dots', async () => {
  const all = [await load()]
  for (const [folder, id, name, onboarding] of [
    ['muse', 'meta.muse', 'Muse', 'chat'],
    ['claude-duet', 'anthropic.duet', 'Claude Duet', 'connector'],
  ]) {
    const raw = JSON.parse(await readFile(new URL(`../packages/${folder}/extension.json`, import.meta.url), 'utf8'))
    assert.equal(raw.id, 'buzzni.' + folder)
    assert.deepEqual(raw.permissions, [grant])
    assert.deepEqual(raw.activationEvents, [])
    const [p] = parse(raw).contributes.externalBotProviders
    assert.equal(p.providerId, id)
    assert.equal(p.displayName, name)
    assert.equal(p.onboarding, onboarding)
    assert.deepEqual(p.deliveryCandidates, ['manual'])
    assert.deepEqual(p.eventNames, [])
    for (const lang of ['ko', 'en', 'ja', 'zh']) {
      const g = p.guides[lang]
      assert.ok(g.connect.includes(name))
      for (const tool of ['check_in', 'claim_task', 'post_reply']) assert.ok(g.subscribe.includes(tool))
      assert.doesNotMatch(JSON.stringify(g), /message\.created|whsec_|https?:|bearer |@/i)
    }
    all.push(raw)
  }
  const options = { supportedApiVersion: 4, approvedPermissions: [grant] }
  assert.equal(host.collectExternalBotProviders(all, options).length, 3)
  assert.deepEqual(host.collectExternalBotProviders(all, { ...options, approvedPermissions: [] }), [])
  assert.throws(() => host.collectExternalBotProviders([...all, all[1]], options))
})

test('connector pack requires approval and never advertises automatic delivery', async () => {
  const raw = JSON.parse(await readFile(new URL('../packages/bot-connectors/extension.json', import.meta.url)))
  const options = { supportedApiVersion: 4, approvedPermissions: [grant] }
  assert.deepEqual(raw.permissions, [grant])
  assert.deepEqual(raw.activationEvents, [])
  const rows = parse(raw).contributes.externalBotProviders
  assert.deepEqual(rows.map(p => p.providerId), ['xai.grok-bot', 'poke.poke', 'wajo.wajo'])
  for (const p of rows) {
    assert.deepEqual(p.deliveryCandidates, ['manual'])
    assert.deepEqual(p.eventNames, [])
    for (const locale of ['ko', 'en', 'ja', 'zh']) {
      const g = p.guides[locale]
      assert.ok(g.connect.includes(p.displayName))
      assert.match(g.subscribe, /check_in.*claim_task.*post_reply/)
      assert.doesNotMatch(JSON.stringify(g), /message\.created|https?:|whsec_|bearer /i)
    }
  }
  assert.equal(host.collectExternalBotProviders([raw], options).length, 3)
  assert.deepEqual(host.collectExternalBotProviders([raw], {...options, approvedPermissions: []}), [])
})

test('only the quarter-hour provider offers bounded setup and targeted cancellation in every locale', async () => {
  const raw = JSON.parse(await readFile(new URL('../packages/bot-connectors/extension.json', import.meta.url)))
  const rows = parse(raw).contributes.externalBotProviders.filter(p => p.guideKey === 'schedule.quarter-hour')
  assert.deepEqual(rows.map(p => p.providerId), ['wajo.wajo'])
  const checks = {
    ko: [/단발 예약/, /등록 중에는 Saycode 도구를 호출하지/, /이름과 시각/, /등록 내역/, /2차만/, /불분명하면 변경하지/],
    en: [/one-time/i, /no Saycode tools during setup/i, /names and times/i, /registration record/i, /only the second/i, /unclear, change nothing/i],
    ja: [/単発予約/, /登録中はSaycodeのツールを呼び出さ/, /名前と時刻/, /登録内容/, /2回目だけ/, /不明なら変更せず/],
    zh: [/单次预约/, /登记时不要调用 Saycode 工具/, /名称和时间/, /登记记录/, /只取消第2次/, /不明确时不要更改/],
  }
  for (const [locale, patterns] of Object.entries(checks)) {
    const guide = rows[0].guides[locale]
    const [once, noProbe, receipt, record, remaining, ambiguous] = patterns
    assert.match(guide.subscribe, once)
    assert.match(guide.subscribe, noProbe)
    assert.match(guide.subscribe, /-1.*-2/)
    assert.match(guide.renew, receipt)
    assert.match(guide.stop, record)
    assert.match(guide.stop, remaining)
    assert.match(guide.stop, ambiguous)
    assert.match(guide.subscribe, /15.*2.*check_in.*claim_task.*post_reply/)
    assert.match(guide.renew, /Fo/)
    assert.match(guide.stop, /취소|cancel|取り消|取消/i)
    assert.doesNotMatch(guide.stop, /해제|disconnect|解除|断开/i)
  }
})

test('Pickle is a standalone HTTPS polling provider with no activation or event grant', async () => {
  const raw = JSON.parse(await readFile(new URL('../packages/pickle/extension.json', import.meta.url), 'utf8'))
  const entry = raw.contributes.externalBotProviders[0]
  const [provider] = parse(raw).contributes.externalBotProviders
  assert.equal(provider.transport, 'https_api')
  assert.deepEqual(provider.deliveryCandidates, ['manual'])
  assert.deepEqual(raw.permissions, [grant])
  for (const locale of ['ko', 'en', 'ja', 'zh']) {
    const guide = provider.guides[locale]
    for (const word of ['GET', 'POST', 'claim_task', 'post_reply', 'revision', 'requestId']) assert.ok(guide.subscribe.includes(word))
    assert.doesNotMatch(JSON.stringify(guide), /https?:|whsec_|bearer /i)
  }
  entry.deliveryCandidates = ['mcp_events']
  entry.eventNames = ['message.created']
  assert.throws(() => parse(raw))
})
