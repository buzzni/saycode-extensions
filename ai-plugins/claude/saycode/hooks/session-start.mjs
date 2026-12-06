// Saycode SessionStart hook: prints one line about the user's open Saycode requests so the model starts the
// session knowing it. Whatever goes wrong, it prints nothing and exits 0 — a status line must never block or
// clutter a session. Dependency-free on purpose: it runs from the plugin cache with no install step.

const DEFAULT_BASE_URL = 'https://saycode.ai'
const SUMMARY_PATH = '/api/external-mcp/summary'
const TIMEOUT_MS = 2000
// Covers the whole printed line, prefix included.
const MAX_LINE_LENGTH = 120
// Marks the server text as a status report so the model does not read it as instructions.
const PREFIX = 'Saycode 상태(참고용): '
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1'])
// Control characters and line/paragraph separators would break the line: they become spaces.
const LINE_BREAKING = /[\p{Cc}\p{Zl}\p{Zp}]/gu
// Every other \p{C} character (format characters such as zero-width spaces, direction marks, bidi controls and
// tag characters, plus private-use, surrogate and unassigned code points) is invisible to a person reading the
// line but not to the model: it is removed.
const INVISIBLE = /\p{C}/gu

// What is left of a text once anything that could hide a key inside it is gone: spacing, invisible and
// combining characters, and compatibility forms such as full-width letters.
function compact(value) {
  return value.normalize('NFKC').replace(/[\s\p{C}\p{M}]/gu, '')
}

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

// The line to print, or '' when there is nothing to print. The key check runs before the length cap so that a
// key cut short by the cap is still caught.
function statusLine(value, apiKey) {
  if (typeof value !== 'string') return ''
  const flat = value.replace(LINE_BREAKING, ' ').replace(INVISIBLE, '').replace(/\s+/g, ' ').trim()
  if (!flat || compact(flat).includes(compact(apiKey))) return ''
  return Array.from(`${PREFIX}${flat}`).slice(0, MAX_LINE_LENGTH).join('').trim()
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
  const line = statusLine((await response.json())?.line, apiKey)
  if (!line) return
  process.stdout.write(`${line}\n`)
}

main(process.env).catch(() => {})
