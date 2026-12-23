import { defineExtension, type JsonValue } from '@buzzni/saycode-extension-sdk'

const rows = [
  ['dots', 'OpenAI Dots', '닷츠|닷|Dot|Dots', 'existing'],
  ['duet', 'Claude Duet', '클로드 듀엣', 'existing'],
  ['muse', 'Muse', '뮤즈|메타 뮤즈', 'existing'],
  ['grokbot', 'Grok Bot', '그록봇|그록', 'connector'],
  ['poke', 'Poke', '포크', 'connector'],
  ['wajo', 'Wajo', '와조', 'connector'],
  ['pickle', 'Pickle', '피클', 'prompt'],
  ['instinct', 'Instinct', '인스팅트', 'prompt'],
  ['vooy', 'Vooy', '부이|보이', 'prompt'],
  ['cue', 'Cue', '큐이|큐|Cue by Manus|quey', 'prompt'],
  ['click', 'Click', '클릭', 'prompt'],
  ['claude', 'Claude', '클로드', 'api'],
  ['chatgpt', 'ChatGPT', '챗GPT|챗지피티', 'api'],
  ['gemini', 'Gemini', '제미나이', 'api'],
  ['exaone', 'EXAONE', '엑사원|LG K-EXAONE', 'api'],
  ['nvidia', 'NVIDIA NIM', '엔비디아 NIM', 'api'],
  ['manus', 'Manus', '마누스', 'api'],
  ['groq', 'Groq', '그로크', 'api'],
  ['openrouter', 'OpenRouter', '오픈라우터', 'api'],
  ['claude-code', 'Claude Code', '클로드 코드|claude_code', 'pc'],
  ['codex', 'Codex', '코덱스', 'pc'],
  ['keyring', 'Keyring', '키링', 'other'],
  ['martin', 'Martin', '마틴', 'other'],
  ['szn', 'Szn', '시즌', 'other'],
  ['pally', 'Pally', '팰리', 'other'],
  ['caddy', 'Caddy', '캐디', 'other'],
  ['iris', 'Iris', '아이리스', 'other'],
  ['tab', 'Tab', '탭', 'other'],
  ['rene', 'Rene', '르네', 'other'],
  ['skye', 'Skye', '스카이', 'other'],
  ['stanley', 'Stanley', '스탠리', 'other'],
  ['tomo', 'Tomo', '토모', 'other'],
  ['town', 'Town', '타운', 'other'],
  ['miso', 'Miso', '미소', 'other'],
  ['ohai', 'Ohai', '오하이', 'other'],
  ['ollie', 'Ollie', '올리', 'other'],
  ['orbits', 'Orbits', '오빗', 'other'],
  ['fambot', 'Fambot', '팸봇', 'other'],
]
const catalog = rows.map(([id, name, aliases, kind]) => ({ id, name, aliases: aliases.split('|'), kind }))
const known = new Set(catalog.map(row => row.id))
const normalize = (s: string) => s.normalize('NFKC').replace(/\s/g, '').toLowerCase()
const reserved = new Set(catalog.flatMap(row => [row.id, row.name, ...row.aliases]).map(normalize))
function validName(name: string) {
  return /^[\p{L}\p{N}][\p{L}\p{M}\p{N} ._()-]{0,39}$/u.test(name) &&
    !/^(sk-|gh[pousr]_|github_pat_|whsec_|Bearer |xox[baprs]-)/i.test(name)
}
const customId = (name: string) => 'local:' + name
function selection(value: JsonValue): string[] {
  if (value === null) return []
  // Saved names are checked for shape only: the catalog may later gain an entry with the same name.
  if (!Array.isArray(value) || !value.every((id): id is string => typeof id === 'string' &&
    (known.has(id) || (id.startsWith('local:') && validName(id.slice(6)))))) throw Error('INVALID_LIST')
  return value
}

export default defineExtension({
  activate(context) {
    context.commands.register('buzzni.bot-directory.open', () => null)
    context.commands.register('buzzni.bot-directory.manage', async input => {
      if (!input || typeof input !== 'object' || Array.isArray(input)) throw Error('INVALID_INPUT')
      const state = await context.invokeCapability('storage.read', 'read', { key: 'workspace' })
      if (!state || typeof state !== 'object' || Array.isArray(state) || typeof state.revision !== 'number')
        throw Error('INVALID_STATE')
      const selected = new Set(selection(state.value))
      const result = () => ({ catalog, selected: [...selected], revision: state.revision, persistent: state.persistent })
      const { op, id, name } = input
      if (op === 'list') return result()
      if (input.revision !== state.revision) throw Error('STALE')
      if (op === 'all') {
        for (const item of known) selected.add(item)
        if (selected.size === selection(state.value).length) return result()
      } else if (op === 'add' && typeof id === 'string' && known.has(id)) {
        selected.add(id)
      } else if (op === 'remove' && typeof id === 'string' && selected.has(id)) {
        selected.delete(id)
      } else if (op === 'custom' && typeof name === 'string') {
        const label = name.trim().normalize('NFC')
        if (!validName(label) || reserved.has(normalize(label)) || [...selected].some(v => normalize(v) === normalize(customId(label))) ||
          [...selected].filter(v => !known.has(v)).length >= 60) throw Error('INVALID_NAME')
        selected.add(customId(label))
      } else throw Error('INVALID_INPUT')
      const ack = await context.invokeCapability('storage.write', 'write',
        { key: 'workspace', revision: state.revision, value: [...selected] })
      if (!ack || typeof ack !== 'object' || Array.isArray(ack) || typeof ack.revision !== 'number')
        throw Error('INVALID_ACK')
      return { ...result(), revision: ack.revision, persistent: ack.persistent }
    })
  },
})
