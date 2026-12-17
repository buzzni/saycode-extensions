import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { access, readFile, readdir } from 'node:fs/promises'
import { createServer } from 'node:http'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { tagProblems } from '../scripts/lib/saycodePluginTag.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
const pluginRoot = join(root, 'ai-plugins/claude/saycode')
const hookScript = join(pluginRoot, 'hooks/session-start.mjs')
const KEY = 'spk_test_0123456789abcdefghijklmnopqrstuv'
// Every printed line starts with this, so the model reads the server text as a status report, not as instructions.
const PREFIX = 'Saycode 상태(참고용): '

const readJson = async (path) => JSON.parse(await readFile(path, 'utf8'))

// A fake Saycode summary endpoint that records what it was asked.
async function startServer(handler, host = '127.0.0.1') {
  const requests = []
  const server = createServer((request, response) => {
    requests.push({ url: request.url, authorization: request.headers.authorization })
    handler(request, response)
  })
  await new Promise((resolve) => server.listen(0, host, resolve))
  const { port } = server.address()
  return {
    requests,
    port,
    close: () => {
      server.closeAllConnections()
      return new Promise((resolve) => server.close(resolve))
    },
  }
}

const json = (status, body) => (_request, response) => {
  response.writeHead(status, { 'content-type': 'application/json' })
  response.end(JSON.stringify(body))
}

// Runs the hook with only the given environment — never the test runner's, which may itself be a Saycode
// session.
function runHook(env, nodeOptions = []) {
  return new Promise((resolve) => {
    const started = Date.now()
    execFile(process.execPath, [...nodeOptions, hookScript], { env: { PATH: process.env.PATH, ...env }, timeout: 10_000 },
      (error, stdout, stderr) => resolve({ code: error ? error.code : 0, stdout, stderr, elapsed: Date.now() - started }))
  })
}

function assertSilent(result) {
  assert.equal(result.code, 0)
  assert.equal(result.stdout, '')
  assert.equal(result.stderr, '')
}

test('marketplace lists the saycode plugin from its repository folder', async () => {
  const marketplace = await readJson(join(root, '.claude-plugin/marketplace.json'))

  assert.equal(marketplace.name, 'saycode')
  assert.equal(marketplace.plugins.length, 1)
  const [entry] = marketplace.plugins
  assert.equal(entry.name, 'saycode')
  // A relative source comes from the same checkout as the marketplace, so pinning the marketplace to a tag pins
  // the plugin too.
  assert.equal(entry.source, './ai-plugins/claude/saycode')
  assert.equal(entry.version, undefined, 'version lives in plugin.json only')
  await access(join(root, entry.source, '.claude-plugin/plugin.json'))
})

test('plugin asks for a secret key and an address that defaults to production', async () => {
  const plugin = await readJson(join(pluginRoot, '.claude-plugin/plugin.json'))

  assert.equal(plugin.name, 'saycode')
  assert.equal(plugin.version, '0.1.0')
  assert.deepEqual(Object.keys(plugin.userConfig).sort(), ['apiBaseUrl', 'apiKey'])
  assert.equal(plugin.userConfig.apiKey.sensitive, true)
  assert.equal(plugin.userConfig.apiKey.required, true)
  assert.equal(plugin.userConfig.apiKey.default, undefined)
  assert.equal(plugin.userConfig.apiBaseUrl.default, 'https://saycode.ai')
  assert.notEqual(plugin.userConfig.apiBaseUrl.sensitive, true)
})

test('plugin.json and the marketplace entry agree on the version a release tag must carry', async () => {
  const plugin = await readJson(join(pluginRoot, '.claude-plugin/plugin.json'))
  const marketplace = await readJson(join(root, '.claude-plugin/marketplace.json'))

  assert.deepEqual(tagProblems({ tag: `saycode-plugin-v${plugin.version}`, plugin, marketplace }), [])
})

test('release tag check rejects a tag or marketplace entry that does not match plugin.json', () => {
  const plugin = { name: 'saycode', version: '0.2.0' }
  const marketplace = { plugins: [{ name: 'saycode', source: './ai-plugins/claude/saycode' }] }
  const withEntryVersion = (version) => ({ plugins: [{ ...marketplace.plugins[0], version }] })

  assert.deepEqual(tagProblems({ tag: 'saycode-plugin-v0.2.0', plugin, marketplace }), [])
  assert.deepEqual(tagProblems({ tag: 'saycode-plugin-v0.2.0', plugin, marketplace: withEntryVersion('0.2.0') }), [])
  assert.equal(tagProblems({ tag: 'saycode-plugin-v0.1.0', plugin, marketplace }).length, 1)
  assert.equal(tagProblems({ tag: 'v0.2.0', plugin, marketplace }).length, 1)
  assert.equal(tagProblems({ tag: 'saycode-plugin-v0.2.0', plugin, marketplace: withEntryVersion('0.1.0') }).length, 1)
  assert.equal(tagProblems({ tag: 'saycode-plugin-v0.2.0', plugin, marketplace: { plugins: [] } }).length, 1)
})

test('release tag check command fails on a tag that does not match plugin.json', async () => {
  const plugin = await readJson(join(pluginRoot, '.claude-plugin/plugin.json'))
  const check = (tag) => new Promise((resolve) => {
    execFile(process.execPath, [join(root, 'scripts/check-saycode-plugin-tag.mjs'), tag], { cwd: root },
      (error, stdout, stderr) => resolve({ code: error ? error.code : 0, stdout, stderr }))
  })

  assert.equal((await check(`saycode-plugin-v${plugin.version}`)).code, 0)
  const wrong = await check('saycode-plugin-v9.9.9')
  assert.equal(wrong.code, 1)
  assert.match(wrong.stderr, /9\.9\.9/)
})

// GitHub filter patterns: `*` matches anything but `/`, `**` matches anything.
function tagFilterMatches(pattern, tag) {
  const escape = (text) => text.replace(/[.+?^$(){}|[\]\\]/g, '\\$&')
  const source = pattern.split('**').map((part) => part.split('*').map(escape).join('[^/]*')).join('.*')
  return new RegExp(`^${source}$`).test(tag)
}

test('a saycode-plugin-v* tag runs only the plugin tag workflow, which checks main ancestry and the version', async () => {
  const directory = join(root, '.github/workflows')
  const source = await readFile(join(directory, 'saycode-plugin-tag.yml'), 'utf8')

  assert.match(source, /^on:\n  push:\n    tags: \['saycode-plugin-v\*'\]\n\n/m)
  assert.match(source, /git merge-base --is-ancestor "\$GITHUB_SHA" refs\/remotes\/origin\/main/)
  assert.match(source, /node scripts\/check-saycode-plugin-tag\.mjs "\$GITHUB_REF_NAME"/)
  assert.match(source, /fetch-depth: 0/)

  // Any other workflow a plugin tag could start (release.yml listens to v*) would build or publish from it.
  const others = (await readdir(directory)).filter((name) => name.endsWith('.yml') && name !== 'saycode-plugin-tag.yml')
  for (const name of others) {
    const other = await readFile(join(directory, name), 'utf8')
    if (/^  push:/m.test(other)) {
      assert.match(other, /^  push:\n    (branches|tags):/m, `${name}: a push trigger without branches or tags runs on every tag`)
    }
    const patterns = [...other.matchAll(/^\s*tags:\s*\[([^\]]*)\]/gm)]
      .flatMap((match) => match[1].split(',').map((pattern) => pattern.trim().replace(/^['"]|['"]$/g, '')))
    for (const pattern of patterns) {
      assert.equal(tagFilterMatches(pattern, 'saycode-plugin-v0.1.0'), false, `${name} would run on plugin tags (${pattern})`)
    }
  }
  assert.ok(tagFilterMatches('v*', 'v1.2.3') && !tagFilterMatches('v*', 'saycode-plugin-v1.2.3'))
})

test('MCP server sends the key as a bearer header to the configured address', async () => {
  const { mcpServers } = await readJson(join(pluginRoot, '.mcp.json'))

  assert.deepEqual(Object.keys(mcpServers), ['saycode-remote'])
  assert.deepEqual(mcpServers['saycode-remote'], {
    type: 'http',
    url: '${user_config.apiBaseUrl}/mcp/external',
    headers: { Authorization: 'Bearer ${user_config.apiKey}' },
  })
})

test('SessionStart hook reads the key from the environment, not from the command line', async () => {
  const { hooks } = await readJson(join(pluginRoot, 'hooks/hooks.json'))

  assert.deepEqual(Object.keys(hooks), ['SessionStart'])
  const commands = hooks.SessionStart.flatMap((group) => group.hooks)
  assert.equal(commands.length, 1)
  assert.equal(commands[0].type, 'command')
  assert.match(commands[0].command, /\$\{CLAUDE_PLUGIN_ROOT\}\/hooks\/session-start\.mjs/)
  assert.doesNotMatch(commands[0].command, /user_config/)
})

test('slash commands status, save and connect call the matching Saycode tools', async () => {
  const expected = { status: 'whoami', save: 'save_conversation', connect: 'connect_this_folder' }

  for (const [name, tool] of Object.entries(expected)) {
    const source = await readFile(join(pluginRoot, `commands/${name}.md`), 'utf8')
    assert.match(source, /^---\ndescription: .+\n/, `${name}.md needs a description`)
    assert.ok(source.includes(`\`${tool}\``), `${name}.md should call ${tool}`)
  }
})

test('hook prints the server line on one clean line and sends the key only as a bearer header', async () => {
  const line = `열린 요청 2건\u0007, 승인 대기\r\n1건\u202e ${'가'.repeat(200)}`
  const server = await startServer(json(200, { line, open_requests: 2 }))
  try {
    const result = await runHook({
      CLAUDE_PLUGIN_OPTION_APIKEY: KEY,
      CLAUDE_PLUGIN_OPTION_APIBASEURL: `http://127.0.0.1:${server.port}/`,
    })

    assert.equal(result.code, 0)
    assert.equal(result.stderr, '')
    const printed = result.stdout.replace(/\n$/, '')
    assert.ok(printed.startsWith(`${PREFIX}열린 요청 2건 , 승인 대기 1건 가가`), printed)
    // The cap covers the whole line, prefix included.
    assert.equal(Array.from(printed).length, 120)
    assert.doesNotMatch(printed, /\p{C}/u)
    assert.deepEqual(server.requests, [{ url: '/api/external-mcp/summary', authorization: `Bearer ${KEY}` }])
  } finally {
    await server.close()
  }
})

test('hook removes invisible format characters the model would still read', async (t) => {
  const cases = {
    'zero-width space': ['열린\u200b 요청 1건', '열린 요청 1건'],
    'left-to-right mark': ['열린 요청\u200e 1건', '열린 요청 1건'],
    'tag characters': ['열린 요청 1건\u{e0001}\u{e0049}\u{e0047}\u{e004e}\u{e007f}', '열린 요청 1건'],
    'bidi isolate': ['열린 \u2066요청\u2069 1건', '열린 요청 1건'],
    'byte order mark and soft hyphen': ['\ufeff열린 요\u00ad청 1건', '열린 요청 1건'],
  }
  for (const [name, [line, expected]] of Object.entries(cases)) {
    await t.test(name, async () => {
      const server = await startServer(json(200, { line }))
      try {
        const result = await runHook({
          CLAUDE_PLUGIN_OPTION_APIKEY: KEY,
          CLAUDE_PLUGIN_OPTION_APIBASEURL: `http://127.0.0.1:${server.port}`,
        })

        assert.equal(result.code, 0)
        assert.equal(result.stdout, `${PREFIX}${expected}\n`)
      } finally {
        await server.close()
      }
    })
  }
})

test('hook gives up silently after two seconds', async () => {
  const server = await startServer(() => {})
  try {
    const result = await runHook({
      CLAUDE_PLUGIN_OPTION_APIKEY: KEY,
      CLAUDE_PLUGIN_OPTION_APIBASEURL: `http://127.0.0.1:${server.port}`,
    })

    assertSilent(result)
    assert.equal(server.requests.length, 1)
    assert.ok(result.elapsed < 4000, `took ${result.elapsed}ms`)
  } finally {
    await server.close()
  }
})

test('hook prints nothing when the server refuses or fails', async (t) => {
  const cases = {
    'rejected key': json(401, { error: 'invalid_key', line: 'should not print' }),
    'server error': json(500, { line: 'should not print' }),
    'not JSON': (_request, response) => response.end('<html>'),
    'redirect': (_request, response) => {
      response.writeHead(302, { location: '/elsewhere' })
      response.end()
    },
  }
  for (const [name, handler] of Object.entries(cases)) {
    await t.test(name, async () => {
      const server = await startServer((request, response) =>
        request.url === '/elsewhere' ? json(200, { line: 'followed a redirect' })(request, response) : handler(request, response))
      try {
        const result = await runHook({
          CLAUDE_PLUGIN_OPTION_APIKEY: KEY,
          CLAUDE_PLUGIN_OPTION_APIBASEURL: `http://127.0.0.1:${server.port}`,
        })

        assertSilent(result)
        assert.deepEqual(server.requests.map((request) => request.url), ['/api/external-mcp/summary'])
      } finally {
        await server.close()
      }
    })
  }
})

test('hook prints nothing when the server cannot be reached', async () => {
  const server = await startServer(() => {})
  const { port } = server
  await server.close()

  assertSilent(await runHook({
    CLAUDE_PLUGIN_OPTION_APIKEY: KEY,
    CLAUDE_PLUGIN_OPTION_APIBASEURL: `http://127.0.0.1:${port}`,
  }))
})

test('hook never sends the key over plain http to a non-local address', async () => {
  // 0.0.0.0 reaches this listener, so a request would show up if the address check were missing.
  const server = await startServer(json(200, { line: 'sent over http' }), '0.0.0.0')
  try {
    assertSilent(await runHook({
      CLAUDE_PLUGIN_OPTION_APIKEY: KEY,
      CLAUDE_PLUGIN_OPTION_APIBASEURL: `http://0.0.0.0:${server.port}`,
    }))
    assert.equal(server.requests.length, 0)
  } finally {
    await server.close()
  }
})

test('hook calls only https addresses or plain http on this computer', async (t) => {
  // Every fetch "succeeds" without touching the network, so a weakened address check shows up as a printed
  // line instead of hiding behind a DNS failure.
  const fakeFetch = "globalThis.fetch = async (url) => ({ ok: true, json: async () => ({ line: `reached ${url}` }) })"
  const withFakeFetch = ['--import', `data:text/javascript,${encodeURIComponent(fakeFetch)}`]
  const run = (baseUrl) => runHook({ CLAUDE_PLUGIN_OPTION_APIKEY: KEY, CLAUDE_PLUGIN_OPTION_APIBASEURL: baseUrl }, withFakeFetch)

  for (const baseUrl of ['https://saycode.example', 'http://localhost:8080', 'http://127.0.0.1:8080']) {
    await t.test(`calls ${baseUrl}`, async () => {
      const result = await run(baseUrl)
      assert.equal(result.stdout, `${PREFIX}reached ${baseUrl}/api/external-mcp/summary\n`)
    })
  }
  const refused = [
    'http://localhost.evil.example',
    'http://127.0.0.1.evil.example',
    'http://evil.example',
    'http://0.0.0.0:8080',
    'ftp://localhost',
    'file:///etc',
  ]
  for (const baseUrl of refused) {
    await t.test(`refuses ${baseUrl}`, async () => {
      assertSilent(await run(baseUrl))
    })
  }
})

test('hook does nothing inside a Saycode work-PC session or without a key', async (t) => {
  const server = await startServer(json(200, { line: 'should not print' }))
  const base = `http://127.0.0.1:${server.port}`
  try {
    await t.test('Saycode session', async () => {
      assertSilent(await runHook({
        APLUS_SESSION_ID: 'cmsession123',
        CLAUDE_PLUGIN_OPTION_APIKEY: KEY,
        CLAUDE_PLUGIN_OPTION_APIBASEURL: base,
      }))
    })
    await t.test('no key', async () => {
      assertSilent(await runHook({ CLAUDE_PLUGIN_OPTION_APIBASEURL: base }))
    })
    assert.equal(server.requests.length, 0)
  } finally {
    await server.close()
  }
})

test('hook never prints a line that contains the key, even split by spaces or invisible characters', async (t) => {
  const half = KEY.length / 2
  const cases = {
    'plain': `your key is ${KEY}`,
    'space inside': `your key is ${KEY.slice(0, half)} ${KEY.slice(half)}`,
    'zero-width inside': `your key is ${KEY.slice(0, half)}\u200b${KEY.slice(half)}`,
    'cut by the length cap': `${'가'.repeat(90)} ${KEY}`,
  }
  for (const [name, line] of Object.entries(cases)) {
    await t.test(name, async () => {
      const server = await startServer(json(200, { line }))
      try {
        assertSilent(await runHook({
          CLAUDE_PLUGIN_OPTION_APIKEY: KEY,
          CLAUDE_PLUGIN_OPTION_APIBASEURL: `http://127.0.0.1:${server.port}`,
        }))
        assert.equal(server.requests.length, 1)
      } finally {
        await server.close()
      }
    })
  }
})

test('hook command exits 0 without node and runs the script when node is there', async () => {
  const { hooks } = await readJson(join(pluginRoot, 'hooks/hooks.json'))
  // Run a fixed copy, pinned equal to the shipped command, so the shell never gets text read from a file.
  const command =
    'command -v node >/dev/null 2>&1 || exit 0; node "${CLAUDE_PLUGIN_ROOT}/hooks/session-start.mjs" 2>/dev/null; exit 0'
  assert.equal(hooks.SessionStart[0].hooks[0].command, command)
  const server = await startServer(json(200, { line: 'Saycode: 열린 요청 1건' }))
  const runCommand = (path) => new Promise((resolve) => {
    execFile('/bin/sh', ['-c', command], {
      env: {
        PATH: path,
        CLAUDE_PLUGIN_ROOT: pluginRoot,
        CLAUDE_PLUGIN_OPTION_APIKEY: KEY,
        CLAUDE_PLUGIN_OPTION_APIBASEURL: `http://127.0.0.1:${server.port}`,
      },
      timeout: 10_000,
    }, (error, stdout, stderr) => resolve({ code: error ? error.code : 0, stdout, stderr }))
  })
  try {
    assertSilent(await runCommand('/nonexistent'))
    assert.equal(server.requests.length, 0)

    const withNode = await runCommand(dirname(process.execPath))
    assert.equal(withNode.code, 0)
    assert.equal(withNode.stdout, `${PREFIX}Saycode: 열린 요청 1건\n`)
  } finally {
    await server.close()
  }
})
