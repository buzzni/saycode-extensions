// Saycode SessionStart hook: prints one line about the user's open Saycode requests so the model starts the
// session knowing it. Whatever goes wrong, it prints nothing and exits 0 — a status line must never block or
// clutter a session. Dependency-free on purpose: it runs from the plugin cache with no install step.

const DEFAULT_BASE_URL = 'https://saycode.ai'
const SUMMARY_PATH = '/api/external-mcp/summary'
const TIMEOUT_MS = 2000
const MAX_LINE_LENGTH = 120
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1'])
// Control characters, line/paragraph separators and bidi overrides: anything that could break the line or
// disguise what the model reads.
const UNSAFE_CHARACTERS = /[\p{Cc}\p{Zl}\p{Zp}‪-‮⁦-⁩]/gu

// Saycode work-PC sessions already know their requests; the happy daemon exports the Saycode session id to
// every session it runs and a plain terminal never has it.
function isSaycodeSession(env) {
  return Boolean(env.APLUS_SESSION_ID)
}

function summaryUrl(baseUrl) {
  let url
  try {
    url = new URL(`${baseUrl.trim().replace(/\/+$/, '')}${SUMMARY_PATH}`)
  } catch {
    return null
  }
  if (url.protocol === 'https:') return url
  if (url.protocol === 'http:' && LOCAL_HOSTS.has(url.hostname)) return url
  return null
}

function sanitizeLine(value) {
  if (typeof value !== 'string') return ''
  const flat = value.replace(UNSAFE_CHARACTERS, ' ').replace(/\s+/g, ' ').trim()
  return Array.from(flat).slice(0, MAX_LINE_LENGTH).join('').trim()
}

async function main(env) {
  if (isSaycodeSession(env)) return
  const apiKey = (env.CLAUDE_PLUGIN_OPTION_APIKEY ?? '').trim()
  if (!apiKey) return
  const url = summaryUrl(env.CLAUDE_PLUGIN_OPTION_APIBASEURL || DEFAULT_BASE_URL)
  if (!url) return

  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' },
    redirect: 'error',
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })
  if (!response.ok) return
  const line = sanitizeLine((await response.json())?.line)
  if (!line || line.includes(apiKey)) return
  process.stdout.write(`${line}\n`)
}

main(process.env).catch(() => {})
