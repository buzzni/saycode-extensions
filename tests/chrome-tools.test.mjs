import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
test('Chrome Tools attaches only through the Chrome approval dialog', () => {
  const manifest = JSON.parse(readFileSync(new URL('../packages/chrome-tools/extension.json', import.meta.url), 'utf8'))
  assert.deepEqual(manifest.permissions, ['sessions.launchEnvironment'])
  assert.deepEqual(manifest.contributes.sessionHooks[0].mcpServers, [{
    name: 'chrome-tools', transport: 'stdio', command: 'npx',
    args: ['-y', 'chrome-devtools-mcp@1.16.0', '--autoConnect', '--no-usage-statistics', '--no-performance-crux'],
  }])
})
