import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

import { parseExtensionManifest } from '../packages/sdk/dist/manifest.js'

const exec = promisify(execFile)

test('manifest parser rejects unknown APIs and unsafe paths', () => {
  const manifest = {
    id: 'buzzni.test', version: '1.0.0', apiVersion: 1,
    engines: { saycode: '^1.0.0' }, entrypoint: 'index.js', permissions: [],
    activationEvents: [], contributes: {},
  }
  assert.equal(parseExtensionManifest(manifest, { supportedApiVersion: 1 }).id, 'buzzni.test')
  assert.throws(() => parseExtensionManifest({ ...manifest, apiVersion: 2 }, { supportedApiVersion: 1 }), /unsupported/i)
  assert.throws(() => parseExtensionManifest({ ...manifest, entrypoint: '../index.js' }, { supportedApiVersion: 1 }), /entrypoint/i)
})

test('manifest parser accepts additive project-template metadata and the previous minimal shape', () => {
  const base = {
    id: 'buzzni.templates', version: '1.0.0', apiVersion: 1,
    engines: { saycode: '^1.0.0' }, entrypoint: 'index.js', permissions: [], activationEvents: [],
  }
  const complete = parseExtensionManifest({
    ...base,
    contributes: {
      projectTemplates: [{
        id: 'buzzni.templates.dashboard', title: 'Dashboard', description: 'Dashboard starter',
        stack: 'React', firstPrompt: 'Build a dashboard', devServerCommand: 'npm run dev',
        assetsRoot: 'templates/dashboard',
        localizations: { ko: { title: '대시보드', description: '대시보드 시작점', firstPrompt: '대시보드를 만들어줘' } },
      }],
    },
  }, { supportedApiVersion: 1 })
  const previous = parseExtensionManifest({
    ...base,
    contributes: { projectTemplates: [{ id: 'buzzni.templates.legacy', title: 'Legacy', assetsRoot: 'templates/legacy' }] },
  }, { supportedApiVersion: 1 })

  assert.equal(complete.contributes.projectTemplates[0].localizations.ko.title, '대시보드')
  assert.deepEqual(previous.contributes.projectTemplates[0], {
    id: 'buzzni.templates.legacy', title: 'Legacy', assetsRoot: 'templates/legacy',
  })
})

test('manifest command panelId must name a panel declared by the same extension', () => {
  const base = {
    id: 'buzzni.test', version: '1.0.0', apiVersion: 1,
    engines: { saycode: '^1.0.0' }, entrypoint: 'index.js', permissions: [], activationEvents: [],
  }
  const manifest = {
    ...base,
    contributes: {
      commands: [{ id: 'buzzni.test.open', title: 'Open', panelId: 'buzzni.test.panel' }],
      panels: [{ id: 'buzzni.test.panel', title: 'Panel', entrypoint: 'panel.html' }],
    },
  }

  assert.deepEqual(
    parseExtensionManifest(manifest, { supportedApiVersion: 1 }).contributes.commands,
    manifest.contributes.commands,
  )
  assert.throws(() => parseExtensionManifest({
    ...manifest,
    contributes: {
      ...manifest.contributes,
      commands: [{ id: 'buzzni.test.open', title: 'Open', panelId: 'other.panel' }],
    },
  }, { supportedApiVersion: 1 }), /panelId/)
})

test('integration entries require an owned panel and API 4', () => {
  const panel = { id: 'buzzni.test.panel', title: 'Panel', entrypoint: 'panel.html' }
  const command = { id: 'buzzni.test.open', title: 'Open', panelId: panel.id, integrationEntry: true }
  const manifest = (apiVersion, overrides = {}) => ({
    id: 'buzzni.test', version: '1.0.0', apiVersion,
    engines: { saycode: '^1.4.2' }, entrypoint: 'index.js', permissions: [], activationEvents: [],
    contributes: { commands: [{ ...command, ...overrides }], panels: [panel] },
  })
  const options = { supportedApiVersion: 4, minimumSupportedApiVersion: 3 }
  assert.deepEqual(parseExtensionManifest(manifest(4), options).contributes.commands, [command])
  assert.throws(() => parseExtensionManifest(manifest(3), options), /integrationEntry.*API version 4/)
  assert.throws(() => parseExtensionManifest(manifest(4, { panelId: undefined }), options), /integrationEntry.*panel/)
  assert.throws(() => parseExtensionManifest(manifest(4, { integrationEntry: false }), options), /integrationEntry.*expected true/)
})

test('manifest parser supports v2 machine actions while keeping v1 fail-closed', () => {
  const manifest = {
    id: 'buzzni.viewer', version: '1.0.0', apiVersion: 2,
    engines: { saycode: '^1.0.0' }, entrypoint: 'index.js',
    permissions: ['browserViewer.open'], activationEvents: ['onCommand:buzzni.viewer.open'],
    contributes: {
      commands: [{ id: 'buzzni.viewer.open', title: 'Open' }],
      machineActions: [{
        id: 'buzzni.viewer.action', title: 'Viewer', command: 'buzzni.viewer.open', when: { online: true },
      }],
    },
  }
  assert.deepEqual(
    parseExtensionManifest(manifest, { supportedApiVersion: 2, minimumSupportedApiVersion: 1 }).contributes.machineActions,
    manifest.contributes.machineActions,
  )
  assert.throws(() => parseExtensionManifest(
    { ...manifest, apiVersion: 1 },
    { supportedApiVersion: 2, minimumSupportedApiVersion: 1 },
  ), /require.*Extension API version 2/)
  assert.throws(() => parseExtensionManifest({
    ...manifest,
    contributes: {
      ...manifest.contributes,
      machineActions: [{
        id: 'buzzni.viewer.open', title: 'Viewer', command: 'buzzni.viewer.open', when: { online: true },
      }],
    },
  }, { supportedApiVersion: 2, minimumSupportedApiVersion: 1 }), /duplicate contribution id/)
  assert.throws(() => parseExtensionManifest({
    ...manifest,
    contributes: {
      ...manifest.contributes,
      machineActions: [{
        id: 'other.viewer.action', title: 'Viewer', command: 'buzzni.viewer.open', when: { online: true },
      }],
    },
  }, { supportedApiVersion: 2, minimumSupportedApiVersion: 1 }), /machineActions.*id/)
  assert.throws(() => parseExtensionManifest({
    ...manifest,
    permissions: ['browserViewer.open', 'browserViewer.open'],
  }, { supportedApiVersion: 2, minimumSupportedApiVersion: 1 }), /duplicate permission/)
  assert.throws(() => parseExtensionManifest({
    ...manifest,
    contributes: {
      ...manifest.contributes,
      machineActions: [{
        ...manifest.contributes.machineActions[0],
        platform: 'linux',
      }],
    },
  }, { supportedApiVersion: 2, minimumSupportedApiVersion: 1 }), /machineActions.*unknown field/)
})

test('manifest parser supports v3 declarative artifact actions while keeping v2 fail-closed', () => {
  const manifest = {
    id: 'buzzni.artifact-publisher', version: '1.0.0', apiVersion: 3,
    engines: { saycode: '^1.0.0' }, entrypoint: 'index.js',
    permissions: ['artifacts.publishPublic'], activationEvents: [],
    contributes: {
      artifactActions: [{
        id: 'buzzni.artifact-publisher.publish-public',
        title: 'Create public link',
        localizations: {
          ko: { title: '공개 링크 만들기' },
          ja: { title: '公開リンクを作成' },
          zh: { title: '创建公开链接' },
        },
        operation: 'publishPublic',
        when: {
          sourceTypes: ['project-file', 'personal-chat-file'],
          extensions: ['html', 'htm'],
        },
      }],
    },
  }
  assert.deepEqual(
    parseExtensionManifest(manifest, { supportedApiVersion: 3, minimumSupportedApiVersion: 2 })
      .contributes.artifactActions,
    manifest.contributes.artifactActions,
  )
  assert.throws(() => parseExtensionManifest(
    { ...manifest, apiVersion: 2 },
    { supportedApiVersion: 3, minimumSupportedApiVersion: 2 },
  ), /require.*Extension API version 3/)
  assert.throws(() => parseExtensionManifest(
    { ...manifest, permissions: [] },
    { supportedApiVersion: 3, minimumSupportedApiVersion: 2 },
  ), /artifacts\.publishPublic/)
  assert.throws(() => parseExtensionManifest({
    ...manifest,
    contributes: {
      artifactActions: [{
        ...manifest.contributes.artifactActions[0],
        when: { sourceTypes: ['project-file'], extensions: ['.html'] },
      }],
    },
  }, { supportedApiVersion: 3, minimumSupportedApiVersion: 2 }), /extensions/)
  assert.throws(() => parseExtensionManifest({
    ...manifest,
    contributes: {
      artifactActions: [{
        ...manifest.contributes.artifactActions[0],
        id: 'other.extension.publish-public',
      }],
    },
  }, { supportedApiVersion: 3, minimumSupportedApiVersion: 2 }), /artifactActions.*id/)
  assert.throws(() => parseExtensionManifest({
    ...manifest,
    contributes: {
      artifactActions: [{
        ...manifest.contributes.artifactActions[0],
        when: {
          sourceTypes: ['project-file'],
          extensions: Array.from({ length: 17 }, (_, index) => `html${index}`),
        },
      }],
    },
  }, { supportedApiVersion: 3, minimumSupportedApiVersion: 2 }), /extensions/)
})

test('packed SDK installs and exposes only documented entrypoints', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'saycode-sdk-pack-'))
  try {
    const packageJson = JSON.parse(await readFile(new URL('../packages/sdk/package.json', import.meta.url), 'utf8'))
    assert.deepEqual(Object.keys(packageJson.exports).sort(), ['.', './manifest'])
    const sdkRoot = new URL('../packages/sdk', import.meta.url).pathname
    const { stdout } = await exec('npm', ['pack', sdkRoot, '--pack-destination', directory, '--json'])
    const [{ filename }] = JSON.parse(stdout)
    await writeFile(join(directory, 'package.json'), JSON.stringify({ private: true, type: 'module' }))
    await exec('npm', ['install', join(directory, filename)], { cwd: directory })
    await exec('node', ['--input-type=module', '-e', "import { defineExtension } from '@buzzni/saycode-extension-sdk'; if (!defineExtension) process.exit(1)"], { cwd: directory })
    await assert.rejects(
      exec('node', ['--input-type=module', '-e', "import '@buzzni/saycode-extension-sdk/internal'"], { cwd: directory }),
      /not defined by "exports"|ERR_PACKAGE_PATH_NOT_EXPORTED/,
    )
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

const CHANNEL_HOST = { supportedApiVersion: 3, minimumSupportedApiVersion: 2, supportedChannelApiVersion: 1 }

function channelManifest(overrides = {}) {
  return {
    id: 'buzzni.telegram', version: '1.0.0', apiVersion: 3, channelApiVersion: 1,
    engines: { saycode: '^1.0.0' }, entrypoint: 'index.js',
    permissions: ['channels.receive', 'channels.ack', 'channels.send'],
    activationEvents: [],
    contributes: { channels: [{ id: 'buzzni.telegram.adapter', provider: 'telegram' }] },
    ...overrides,
  }
}

test('manifest parser accepts a channel adapter under API 3 + channelApiVersion 1', () => {
  const parsed = parseExtensionManifest(channelManifest(), CHANNEL_HOST)
  assert.equal(parsed.channelApiVersion, 1)
  assert.deepEqual(parsed.contributes.channels, [{ id: 'buzzni.telegram.adapter', provider: 'telegram' }])
  assert.ok(parsed.permissions.includes('channels.receive'))
})

test('channel support is additive: manifests without it parse exactly as before', () => {
  // The whole point of a separate axis. An extension that never heard of channels must not start
  // failing because the host grew a channel contract.
  const parsed = parseExtensionManifest({
    id: 'buzzni.plain', version: '1.0.0', apiVersion: 2,
    engines: { saycode: '^1.0.0' }, entrypoint: 'index.js', permissions: ['projects.read'],
    activationEvents: [], contributes: { commands: [{ id: 'buzzni.plain.run', title: 'Run' }] },
  }, CHANNEL_HOST)
  assert.equal(parsed.channelApiVersion, undefined)
  assert.equal(parsed.contributes.channels, undefined)
})

test('channel fields require both Extension API 3 and channelApiVersion', () => {
  assert.throws(
    () => parseExtensionManifest(channelManifest({ apiVersion: 2 }), CHANNEL_HOST),
    /Extension API version 3/,
  )
  const { channelApiVersion: _dropped, ...withoutChannelApi } = channelManifest()
  assert.throws(() => parseExtensionManifest(withoutChannelApi, CHANNEL_HOST), /channelApiVersion/)
  assert.throws(
    () => parseExtensionManifest(channelManifest({ channelApiVersion: 2 }), CHANNEL_HOST),
    /manifest\.channelApiVersion: unsupported 2/,
  )
})

test('session control and approval are separate permissions, never implied by an adapter', () => {
  // A transport adapter that can receive and ack must not thereby be able to drive a session or
  // approve a tool call: those are declared, reviewable permissions of their own.
  const parsed = parseExtensionManifest(channelManifest({
    permissions: ['channels.receive', 'sessions.read'],
  }), CHANNEL_HOST)
  assert.deepEqual(parsed.permissions, ['channels.receive', 'sessions.read'])
  assert.ok(!parsed.permissions.includes('sessions.control'))
  assert.ok(!parsed.permissions.includes('sessions.approveOnce'))

  const elevated = parseExtensionManifest(channelManifest({
    permissions: ['channels.receive', 'sessions.control', 'sessions.approveOnce'],
  }), CHANNEL_HOST)
  assert.ok(elevated.permissions.includes('sessions.approveOnce'))
})

test('a channel permission with no adapter to exercise it is refused', () => {
  assert.throws(
    () => parseExtensionManifest(channelManifest({ contributes: {} }), CHANNEL_HOST),
    /requires a channels contribution/,
  )
})

test('a channel adapter must declare that it can receive', () => {
  assert.throws(
    () => parseExtensionManifest(channelManifest({ permissions: ['channels.send'] }), CHANNEL_HOST),
    /requires the channels\.receive permission/,
  )
})

test('channel entries are strict, bounded and one per provider', () => {
  assert.throws(() => parseExtensionManifest(channelManifest({
    contributes: { channels: [{ id: 'buzzni.telegram.adapter', provider: 'irc' }] },
  }), CHANNEL_HOST), /provider: unsupported/)

  // No endpoints, selectors or display strings may ride in on an adapter entry.
  assert.throws(() => parseExtensionManifest(channelManifest({
    contributes: { channels: [{ id: 'buzzni.telegram.adapter', provider: 'telegram', endpoint: 'https://evil.example' }] },
  }), CHANNEL_HOST), /unknown field endpoint/)

  assert.throws(() => parseExtensionManifest(channelManifest({
    contributes: {
      channels: [
        { id: 'buzzni.telegram.a', provider: 'telegram' },
        { id: 'buzzni.telegram.b', provider: 'telegram' },
      ],
    },
  }), CHANNEL_HOST), /duplicate provider/)

  assert.throws(() => parseExtensionManifest(channelManifest({
    contributes: { channels: [] },
  }), CHANNEL_HOST), /between 1 and 8/)
})

test('a channel adapter id collides with any other contribution id', () => {
  assert.throws(() => parseExtensionManifest(channelManifest({
    contributes: {
      commands: [{ id: 'buzzni.telegram.adapter', title: 'Adapter' }],
      channels: [{ id: 'buzzni.telegram.adapter', provider: 'telegram' }],
    },
  }), CHANNEL_HOST), /duplicate contribution id/)
})

test('a channel adapter may only claim an id inside its own extension namespace', () => {
  // Otherwise an artifact could declare `buzzni.other.adapter` and claim another extension's slot.
  assert.throws(() => parseExtensionManifest(channelManifest({
    contributes: { channels: [{ id: 'buzzni.someoneelse.adapter', provider: 'telegram' }] },
  }), CHANNEL_HOST), /expected an id declared by the same extension/)
})

test('channelApiVersion is itself gated on Extension API 3', () => {
  // Declaring a contract the host would never let this manifest speak reads as true and behaves
  // as false, so the declaration is refused rather than quietly ignored.
  assert.throws(() => parseExtensionManifest({
    id: 'buzzni.plain', version: '1.0.0', apiVersion: 2, channelApiVersion: 1,
    engines: { saycode: '^1.0.0' }, entrypoint: 'index.js', permissions: [],
    activationEvents: [], contributes: {},
  }, CHANNEL_HOST), /manifest\.channelApiVersion: requires Extension API version 3/)
})

// ---- channel API 2 (Desktop specs/slack-bot-improvements contracts §1·§2) ------------------------

test('channel API 2 SDK types accept the normalize and rendered-reply contracts and refuse misuse', async () => {
  // Types are the contract an adapter compiles against, so they are checked by compiling a fixture
  // whose `@ts-expect-error` lines must keep failing.
  const root = new URL('..', import.meta.url).pathname
  await exec(join(root, 'node_modules/.bin/tsc'), [
    '--noEmit', '--strict', '--noUncheckedIndexedAccess', '--target', 'es2022',
    '--module', 'nodenext', '--moduleResolution', 'nodenext',
    join(root, 'tests/fixtures/sdk-types/channelV2.ts'),
  ]).catch((error) => assert.fail(`${error.stdout}${error.stderr}`))
})

const CHANNEL_HOST_V2 = { supportedApiVersion: 3, minimumSupportedApiVersion: 2, supportedChannelApiVersion: 2, minimumSupportedChannelApiVersion: 1 }

function slackChannelManifest(overrides = {}) {
  return channelManifest({
    id: 'buzzni.slack', channelApiVersion: 2,
    permissions: ['channels.receive', 'channels.ack', 'channels.send', 'channels.normalize'],
    contributes: { channels: [{ id: 'buzzni.slack.adapter', provider: 'slack' }] },
    ...overrides,
  })
}

test('a [1,2] channel host accepts both contracts and nothing beyond them', () => {
  assert.equal(parseExtensionManifest(channelManifest(), CHANNEL_HOST_V2).channelApiVersion, 1)
  assert.equal(parseExtensionManifest(channelManifest({ channelApiVersion: 2 }), CHANNEL_HOST_V2).channelApiVersion, 2)
  assert.throws(
    () => parseExtensionManifest(channelManifest({ channelApiVersion: 3 }), CHANNEL_HOST_V2),
    /manifest\.channelApiVersion: unsupported 3/,
  )
  assert.throws(
    () => parseExtensionManifest(channelManifest(), { ...CHANNEL_HOST_V2, supportedChannelApiVersion: 3 }),
    /unsupported host window/,
  )
})

test('without channel options the parser speaks the current [1,2] window', () => {
  // The CLI (validate/pack) passes no channel options, so this default is what packs a v2 Slack
  // adapter while Telegram and Discord stay on channel API 1.
  const host = { supportedApiVersion: 3, minimumSupportedApiVersion: 2 }
  assert.equal(parseExtensionManifest(channelManifest(), host).channelApiVersion, 1)
  assert.equal(parseExtensionManifest(slackChannelManifest(), host).channelApiVersion, 2)
  assert.throws(() => parseExtensionManifest(channelManifest({ channelApiVersion: 3 }), host), /unsupported 3/)
})

test('channels.normalize is a channel permission of channel API 2', () => {
  const parsed = parseExtensionManifest(slackChannelManifest(), CHANNEL_HOST_V2)
  assert.ok(parsed.permissions.includes('channels.normalize'))

  // Under channel API 1 Core never calls a normalizer, so declaring one would ask the user to
  // approve an authority nothing exercises.
  assert.throws(
    () => parseExtensionManifest(slackChannelManifest({ channelApiVersion: 1 }), CHANNEL_HOST_V2),
    /manifest\.permissions: channels\.normalize requires manifest\.channelApiVersion 2/,
  )
  assert.throws(
    () => parseExtensionManifest(slackChannelManifest({ permissions: ['channels.normalize'], contributes: {} }), CHANNEL_HOST_V2),
    /manifest\.permissions: channels\.normalize requires a channels contribution/,
  )
  assert.throws(
    () => parseExtensionManifest(slackChannelManifest({ apiVersion: 2 }), CHANNEL_HOST_V2),
    /Extension API version 3/,
  )
})

// ---- declarative per-channel commands (P3: Discord Application Command registration) -----------

function discordChannelManifest(commands) {
  return channelManifest({
    id: 'buzzni.discord',
    permissions: ['channels.receive', 'channels.ack', 'channels.send', 'sessions.control'],
    contributes: {
      channels: [{ id: 'buzzni.discord.bot', provider: 'discord', commands }],
    },
  })
}

const SEVEN_COMMANDS = [
  { id: 'pair', description: 'Claim a pairing code', options: [{ name: 'code', description: 'Pairing code', required: true }] },
  { id: 'projects', description: 'List accessible Saycode projects' },
  {
    id: 'new', description: 'Start a new session',
    options: [
      { name: 'project', description: 'Project id or name', required: true },
      { name: 'agent', description: 'Agent override', required: false },
      { name: 'model', description: 'Model override', required: false },
      { name: 'effort', description: 'Effort override', required: false },
    ],
  },
  { id: 'use', description: 'Select an existing session', options: [{ name: 'session_id', description: 'Session id', required: true }] },
  { id: 'status', description: 'Show current session status' },
  { id: 'stop', description: 'Stop the running turn' },
  { id: 'prompt', description: 'Continue the selected session', options: [{ name: 'text', description: 'Prompt text', required: true }] },
]

test('a channel adapter may declare structured commands for provider-native registration', () => {
  const parsed = parseExtensionManifest(discordChannelManifest(SEVEN_COMMANDS), CHANNEL_HOST)
  assert.equal(parsed.contributes.channels.length, 1)
  assert.deepEqual(parsed.contributes.channels[0].commands, SEVEN_COMMANDS)
})

test('old channel artifacts without commands parse exactly as before', () => {
  // The whole point of a separate, optional field. An adapter written before this existed must not
  // start failing because the host grew provider-native command registration.
  const parsed = parseExtensionManifest(channelManifest(), CHANNEL_HOST)
  assert.equal(parsed.contributes.channels[0].commands, undefined)
})

test('declared commands are strict, bounded and unique per channel', () => {
  assert.throws(() => parseExtensionManifest(
    discordChannelManifest([{ id: 'new', description: 'x' }, { id: 'new', description: 'y' }]),
    CHANNEL_HOST,
  ), /duplicate command id/)

  assert.throws(() => parseExtensionManifest(
    discordChannelManifest([{ id: 'new', description: 'x', endpoint: 'https://evil.example' }]),
    CHANNEL_HOST,
  ), /unknown field endpoint/)

  assert.throws(() => parseExtensionManifest(
    discordChannelManifest([{ id: 'new', description: 'x'.repeat(101) }]),
    CHANNEL_HOST,
  ), /description: exceeds 100 characters/)

  assert.throws(() => parseExtensionManifest(
    discordChannelManifest(Array.from({ length: 21 }, (_, index) => ({ id: `cmd${index}`, description: 'x' }))),
    CHANNEL_HOST,
  ), /at most 20 commands/)
})

test('declared command options are strict, bounded and unique per command', () => {
  assert.throws(() => parseExtensionManifest(
    discordChannelManifest([{
      id: 'new', description: 'x',
      options: [{ name: 'project', description: 'a', required: true }, { name: 'project', description: 'b', required: false }],
    }]),
    CHANNEL_HOST,
  ), /duplicate option name/)

  assert.throws(() => parseExtensionManifest(
    discordChannelManifest([{
      id: 'new', description: 'x',
      options: [{ name: 'project', description: 'a', required: 'yes' }],
    }]),
    CHANNEL_HOST,
  ), /options\[0\]\.required: expected boolean/)

  assert.throws(() => parseExtensionManifest(
    discordChannelManifest([{
      id: 'new', description: 'x',
      options: [{ name: 'Project Name', description: 'a', required: true }],
    }]),
    CHANNEL_HOST,
  ), /invalid identifier/)

  assert.throws(() => parseExtensionManifest(
    discordChannelManifest([{
      id: 'new', description: 'x',
      options: Array.from({ length: 26 }, (_, index) => ({ name: `opt${index}`, description: 'x', required: false })),
    }]),
    CHANNEL_HOST,
  ), /at most 25 options/)
})

test('a required option declared after an optional one is refused — Discord\'s own registration call requires required-first', () => {
  assert.throws(() => parseExtensionManifest(
    discordChannelManifest([{
      id: 'new', description: 'x',
      options: [
        { name: 'agent', description: 'a', required: false },
        { name: 'project', description: 'b', required: true },
      ],
    }]),
    CHANNEL_HOST,
  ), /a required option must not follow an optional one/)

  // Required-first, optional-after is exactly the accepted (and registrable) order.
  assert.doesNotThrow(() => parseExtensionManifest(
    discordChannelManifest([{
      id: 'new', description: 'x',
      options: [
        { name: 'project', description: 'a', required: true },
        { name: 'agent', description: 'b', required: false },
      ],
    }]),
    CHANNEL_HOST,
  ))
})

test('each of pair/use/prompt/new declares exactly the option set the P3 contract needs, not just a matching name list', () => {
  // A name-only check would have missed the actual functional gap root found: `pair` declared
  // with zero options, leaving a Discord user nowhere to type the pairing code.
  const parsed = parseExtensionManifest(discordChannelManifest(SEVEN_COMMANDS), CHANNEL_HOST)
  const byId = Object.fromEntries(parsed.contributes.channels[0].commands.map((command) => [command.id, command]))
  assert.deepEqual(byId.pair.options, [{ name: 'code', description: 'Pairing code', required: true }])
  assert.deepEqual(byId.use.options, [{ name: 'session_id', description: 'Session id', required: true }])
  assert.deepEqual(byId.prompt.options, [{ name: 'text', description: 'Prompt text', required: true }])
  assert.deepEqual(byId.new.options, [
    { name: 'project', description: 'Project id or name', required: true },
    { name: 'agent', description: 'Agent override', required: false },
    { name: 'model', description: 'Model override', required: false },
    { name: 'effort', description: 'Effort override', required: false },
  ])
  // The three zero-argument commands must not have grown one by accident.
  assert.equal(byId.projects.options, undefined)
  assert.equal(byId.status.options, undefined)
  assert.equal(byId.stop.options, undefined)
})

test('API 3 machine.run manifests parse fixed profiles and reject unsafe fields', async () => {
  const { parseExtensionManifest } = await import('../packages/sdk/dist/manifest.js')
  const manifest = {
    id: 'buzzni.moai', version: '1.0.0', apiVersion: 3,
    engines: { saycode: '^1.0.0' }, entrypoint: 'index.js',
    permissions: ['machine.run'], activationEvents: [], contributes: {},
    machineCommands: {
      version: 1,
      profiles: [{
        id: 'buzzni.moai.add', executable: 'moai', argv: ['--json', '-C', '{{workspaceRoot}}', 'add', '{{title}}'],
        parameters: { title: { type: 'string', maxLength: 512 } }, cwd: 'workspaceRoot', envAllowlist: ['HOME'],
        timeoutMs: 120_000, outputLimitBytes: 1_048_576, stdin: 'none', writeScope: 'moai', descendantAllowlist: ['git'],
      }],
    },
  }
  const options = { supportedApiVersion: 3, minimumSupportedApiVersion: 2 }
  const profile = manifest.machineCommands.profiles[0]
  assert.deepEqual(parseExtensionManifest(manifest, options).machineCommands, manifest.machineCommands)
  const withProfile = (patch) => ({ ...manifest, machineCommands: { version: 1, profiles: [{ ...profile, ...patch }] } })
  assert.throws(() => parseExtensionManifest(withProfile({ executable: 'bash' }), options), /unsupported executable/)
  assert.throws(() => parseExtensionManifest(withProfile({ argv: ['--wake'] }), options), /unsafe argument/)
  assert.throws(() => parseExtensionManifest(withProfile({ envAllowlist: ['PATH'] }), options), /dangerous environment key/)
  assert.throws(() => parseExtensionManifest(withProfile({ descendantAllowlist: [] }), options), /write profiles must declare descendants/)
  assert.throws(() => parseExtensionManifest(withProfile({ extra: true }), options), /unknown field extra/)
  assert.throws(() => parseExtensionManifest({ ...manifest, permissions: [] }, options), /declared together/)
  assert.throws(() => parseExtensionManifest({ ...manifest, apiVersion: 2 }, { supportedApiVersion: 3, minimumSupportedApiVersion: 2 }), /requires Extension API version 3/)
})


test('a panel may ask for a host surface size preset; any other value is refused', () => {
  const manifest = (panel) => ({
    id: 'buzzni.test', version: '1.0.0', apiVersion: 3,
    engines: { saycode: '^1.0.0' }, entrypoint: 'index.js', permissions: [], activationEvents: [],
    contributes: { panels: [{ id: 'buzzni.test.panel', title: 'Panel', entrypoint: 'panel.html', ...panel }] },
  })
  const options = { supportedApiVersion: 3, minimumSupportedApiVersion: 2 }
  for (const surfaceSize of ['compact', 'standard', 'wide']) {
    assert.equal(parseExtensionManifest(manifest({ surfaceSize }), options).contributes.panels[0].surfaceSize, surfaceSize)
  }
  // Omitted keeps the host's current size and parses exactly as before.
  assert.deepEqual(parseExtensionManifest(manifest({}), options).contributes.panels[0], { id: 'buzzni.test.panel', title: 'Panel', entrypoint: 'panel.html' })
  for (const surfaceSize of ['large', 'Compact', '', 3, null]) {
    assert.throws(() => parseExtensionManifest(manifest({ surfaceSize }), options), /panels\[0\]\.surfaceSize/)
  }
})

test('machineRun keeps a known refusal code as a typed MachineRunError and passes other failures through', async () => {
  const { machineRun, MachineRunError, MACHINE_RUN_ERROR_CODES } = await import('../packages/sdk/dist/index.js')
  assert.deepEqual([...MACHINE_RUN_ERROR_CODES], [
    'unsupported-daemon', 'invalid-request', 'binding-mismatch', 'declined',
    'approval-timeout', 'workspace-busy', 'tool-missing', 'unsupported-platform',
  ])
  const rejecting = (error) => ({ invokeCapability: async () => { throw error } })
  const start = { action: 'start', profileId: 'buzzni.moai.status', parameters: {} }

  const refused = Object.assign(new Error('capability.invoke machine.run/start failed: declined'), { code: 'declined' })
  const error = await machineRun(rejecting(refused), start).then(() => null, (caught) => caught)
  assert.ok(error instanceof MachineRunError)
  assert.ok(error instanceof Error)
  assert.equal(error.code, 'declined')
  assert.equal(error.name, 'MachineRunError')
  assert.match(error.message, /declined/)

  // A host may hand the code over on a plain object rather than an Error.
  const busy = await machineRun(rejecting({ code: 'workspace-busy', message: 'busy' }), start).then(() => null, (caught) => caught)
  assert.ok(busy instanceof MachineRunError)
  assert.equal(busy.code, 'workspace-busy')

  // Unknown codes (a newer host) and code-less errors (an older host) stay ordinary failures.
  for (const original of [Object.assign(new Error('later'), { code: 'something-new' }), new Error('capability failed')]) {
    const caught = await machineRun(rejecting(original), start).then(() => null, (value) => value)
    assert.equal(caught, original)
    assert.ok(!(caught instanceof MachineRunError))
  }
})

test('a project tool opens a panel command of the same extension; anything else is refused', () => {
  const manifest = (projectTools, commandOverrides = {}, apiVersion = 3) => ({
    id: 'buzzni.test', version: '1.0.0', apiVersion,
    engines: { saycode: '^1.2.0' }, entrypoint: 'index.js', permissions: [], activationEvents: [],
    contributes: {
      commands: [{ id: 'buzzni.test.open', title: 'Open', panelId: 'buzzni.test.panel', ...commandOverrides }],
      panels: [{ id: 'buzzni.test.panel', title: 'Panel', entrypoint: 'panel.html' }],
      projectTools,
    },
  })
  const options = { supportedApiVersion: 3, minimumSupportedApiVersion: 2 }
  const tool = { id: 'buzzni.test.board', title: 'Board', command: 'buzzni.test.open' }
  assert.deepEqual(parseExtensionManifest(manifest([tool]), options).contributes.projectTools, [tool])
  assert.throws(() => parseExtensionManifest(manifest([{ ...tool, icon: 'x.svg' }]), options), /projectTools\[0\]: unknown field icon/)
  assert.throws(() => parseExtensionManifest(manifest([{ ...tool, id: 'other.test.board' }]), options), /projectTools\[0\]\.id/)
  assert.throws(() => parseExtensionManifest(manifest([{ ...tool, command: 'buzzni.test.missing' }]), options), /projectTools\[0\]\.command/)
  assert.throws(() => parseExtensionManifest(manifest([tool], { panelId: undefined }), options), /projectTools\[0\]\.command.*panel/)
  assert.throws(() => parseExtensionManifest(manifest([{ ...tool, id: 'buzzni.test.open' }]), options), /duplicate contribution id/)
  assert.throws(() => parseExtensionManifest(manifest([tool], {}, 2), options), /projectTools.*requires Extension API version 3/)
})
