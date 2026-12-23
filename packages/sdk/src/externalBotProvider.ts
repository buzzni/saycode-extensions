// External bot provider v1. Data only, parsed independently at packaging and installation.
export type BotGuide = { connect: string; subscribe: string; renew: string; stop: string }
export interface ExternalBotProvider {
  schemaVersion: 1
  providerId: string
  displayName: string
  onboarding: 'plugin_then_chat' | 'connector' | 'chat'
  transport: 'remote_mcp' | 'https_api'
  deliveryCandidates: ('manual' | 'mcp_events')[]
  eventNames: 'message.created'[]
  guideKey: string
  setupTemplateVersion: 1
  guides: { en: BotGuide; ko?: BotGuide; ja?: BotGuide; zh?: BotGuide }
}

const grant = 'externalBots.registerProvider'
const identifier = /^[a-z][a-z0-9-]*(?:\.[a-z][a-z0-9-]*)+$/
function requireField(ok: unknown): asserts ok {
  if (!ok) throw new Error('Invalid manifest.contributes.externalBotProviders')
}
function fields(value: unknown, allowed: string[]) {
  requireField(value && typeof value === 'object' && !Array.isArray(value))
  requireField(Object.keys(value).every(k => allowed.includes(k)))
  return value as Record<string, unknown>
}
function label(value: unknown, max: number) {
  requireField(typeof value === 'string' && value.length <= max && !!value.trim())
  requireField(!/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]|:\/\/|whsec_|\{\{|bearer\s/i.test(value))
  return value
}
function parseGuide(value: unknown): BotGuide {
  const g = fields(value, ['connect', 'subscribe', 'renew', 'stop'])
  return { connect: label(g.connect, 600), subscribe: label(g.subscribe, 1400),
    renew: label(g.renew, 600), stop: label(g.stop, 600) }
}

export function parseExternalBotProviders(raw: unknown, apiVersion: number, permissions: readonly string[], activation: unknown) {
  if (raw === undefined && !permissions.includes(grant)) return undefined
  requireField(apiVersion >= 4 && permissions.length === 1 && permissions[0] === grant)
  requireField(Array.isArray(activation) && !activation.length)
  requireField(Array.isArray(raw) && raw.length > 0 && raw.length <= 12)
  const ids = new Set<string>()
  return raw.map((item): ExternalBotProvider => {
    const p = fields(item, ['schemaVersion', 'providerId', 'displayName', 'onboarding', 'transport',
      'deliveryCandidates', 'eventNames', 'guideKey', 'setupTemplateVersion', 'guides'])
    const providerId = label(p.providerId, 80), guideKey = label(p.guideKey, 80)
    requireField(identifier.test(providerId) && identifier.test(guideKey) && !ids.has(providerId))
    requireField(!/^(saycode|core|internal)\./.test(providerId))
    ids.add(providerId)
    requireField(p.schemaVersion === 1 && p.setupTemplateVersion === 1 && (p.transport === 'remote_mcp' || p.transport === 'https_api'))
    requireField(p.onboarding === 'plugin_then_chat' || p.onboarding === 'connector' || p.onboarding === 'chat')
    const modes = p.deliveryCandidates, events = p.eventNames
    requireField(Array.isArray(modes) && modes.length > 0 && modes.length <= 2 && new Set(modes).size === modes.length)
    requireField(modes.every(m => m === 'mcp_events' || m === 'manual'))
    if (p.transport === 'https_api') requireField(modes.length === 1 && modes[0] === 'manual')
    requireField(Array.isArray(events) && (modes.includes('mcp_events')
      ? events.length === 1 && events[0] === 'message.created' : !events.length))
    const locales = fields(p.guides, ['ko', 'en', 'ja', 'zh'])
    const guides: ExternalBotProvider['guides'] = { en: parseGuide(locales.en) }
    for (const lang of ['ko','ja','zh'] as const) if (lang in locales) guides[lang] = parseGuide(locales[lang])
    return { schemaVersion: 1, providerId, displayName: label(p.displayName, 60), onboarding: p.onboarding,
      transport: p.transport, deliveryCandidates: [...modes], eventNames: [...events], guideKey,
      setupTemplateVersion: 1, guides }
  })
}
