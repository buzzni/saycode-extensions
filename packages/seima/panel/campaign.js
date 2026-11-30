import { copyReviewText } from './shortsReview.js'

const errors = {
  'binding-mismatch': '프로젝트 작업 패널에서 세이마를 열고 다시 시작해 주세요.',
  'unsupported-daemon': '공개 웹 조사를 지원하는 Happy 작업PC가 필요합니다.',
  'unsupported-platform': '캠페인 제작은 macOS 작업PC에서 지원합니다.',
  'tool-missing': '작업PC에 세이마 제작 도구와 Codex CLI가 설치되어 있는지 확인해 주세요.',
  'declined': '작업 폴더 승인이 취소되었습니다. 다시 시작할 수 있습니다.',
  'workspace-busy': '이 프로젝트에서 다른 제작이 진행 중입니다. 끝난 뒤 다시 시도해 주세요.',
}

const webErrors = {
  SEIMA_CAMPAIGN_AI_MISSING: '작업PC에 Codex CLI를 설치한 뒤 다시 시작해 주세요.',
  SEIMA_CAMPAIGN_AI_AUTH: '작업PC의 Codex 로그인을 확인한 뒤 다시 시작해 주세요.',
  SEIMA_CAMPAIGN_AI_FAILED: 'Codex에서 공개 웹 조사를 완료하지 못했습니다. 작업PC의 로그인과 네트워크를 확인해 주세요.',
  SEIMA_CAMPAIGN_AI_RESULT: 'AI가 반환한 기획과 초안을 확인하지 못했습니다. 다시 시작해 주세요.',
  SEIMA_CAMPAIGN_NO_WEB_SOURCE: '검증할 수 있는 공개 웹 출처를 찾지 못했습니다. 목표에 제품명이나 공개 주소를 넣고 다시 시작해 주세요.',
  SEIMA_CAMPAIGN_NO_SOURCE: 'README, 릴리스 노트 또는 프로젝트 제품 문서에서 조사할 내용을 찾지 못했습니다.',
}

function reviewResult(stdout, run) {
  const result = JSON.parse(stdout?.trim().split('\n').at(-1) ?? '')
  const web = run.research === 'web'
  const bounded = (value, max) => typeof value === 'string' && value.trim() !== '' && value.length <= max
  const validSource = source => source && bounded(source.title, 120) && bounded(source.detail, 500) && (web
    ? bounded(source.url, 1200) && /^https:\/\/\S+$/i.test(source.url)
    : /^(?:README\.md|CHANGELOG\.md|(?:marketing|release-notes\/unreleased)\/[\p{L}\p{N}][\p{L}\p{N}._-]{0,100}\.md)$/iu.test(source.path))
  const validDraft = draft => draft && bounded(draft.channel, 40) && bounded(draft.title, 120) && bounded(draft.body, 3000)
  if (!result || result.kind !== 'seima-campaign-review' || result.version !== (web ? 2 : 1) || result.id !== run.runId ||
    result.goal !== run.goal || result.direction !== run.direction ||
    !['audience', 'message', 'action', 'reason'].every(key => bounded(result.plan?.[key], 500)) ||
    !Array.isArray(result.sources) || result.sources.length < 1 || result.sources.length > (web ? 4 : 3) || !result.sources.every(validSource) ||
    !Array.isArray(result.drafts) || result.drafts.length < 2 || result.drafts.length > 3 || !result.drafts.every(validDraft)) {
    throw new Error('INVALID_CAMPAIGN_RESULT')
  }
  const { audience, message, action, reason } = result.plan
  return {
    goal: result.goal, plan: { audience, message, action, reason },
    sources: result.sources.map(({ title, path, url, detail }) => web ? { title, url, detail } : { title, path, detail }),
    drafts: result.drafts.map(({ channel, title, body }) => ({ channel, title, body })),
  }
}

const stages = {
  research: 'AI가 목표에 맞는 공개 웹 자료를 조사하고 있습니다.',
  planning: '조사한 자료로 캠페인 방향을 정하고 있습니다.',
  drafting: '정한 방향에 맞춰 채널별 초안을 작성하고 있습니다.',
}

function campaignLog(entry, live) {
  const run = entry.campaignRun
  return live?.message ?? ({
    starting: '작업PC 시작을 준비하고 있습니다.',
    running: stages[live?.stage ?? run?.stage] ?? stages.research,
    ready: '자료 조사와 기획이 끝났습니다. 초안을 캠페인 검토함에 넣었습니다.',
    failed: run?.message,
  }[run?.state] ?? '시작하면 AI가 공개 웹을 조사하고 콘텐츠 초안을 준비합니다.')
}

export function mountCampaign({ entryFor, canChange, saveEntry, call, newId, onReady, onStatus }) {
  const watching = new Set()
  const live = new Map()
  const delay = () => new Promise(resolve => setTimeout(resolve, 1200))

  function report(id, state) {
    live.set(id, state)
    onStatus(id)
  }

  async function update(id, run, result) {
    while (!canChange()) await delay()
    const entry = entryFor(id)
    if (!entry?.campaign) return false
    const saved = await saveEntry({ ...entry, campaignRun: run, ...(result ? { campaignResult: result } : {}) })
    if (saved) onStatus(id)
    return saved
  }

  async function finish(id, run, result) {
    if (await update(id, { ...run, state: 'ready' }, result)) {
      live.delete(id)
      onReady(id)
    } else {
      report(id, { result, run, message: '초안은 생성됐지만 저장하지 못했습니다. 검토함에서 복사하거나 실행 상태 확인을 눌러 다시 저장해 주세요.' })
      onReady(id)
    }
  }

  async function poll(id, run) {
    for (;;) {
      let status
      try { status = await call('render-status', [run.operationId]) } catch { /* The operation may still be running. */ }
      if (!['running', 'passed', 'failed', 'cancelled'].includes(status?.state)) {
        report(id, { message: status?.code === 'binding-mismatch'
          ? '실행을 시작한 프로젝트에서 세이마를 열어 상태를 확인해 주세요. 원래 창을 닫았다면 만들기에서 새 캠페인을 시작할 수 있습니다.'
          : '작업PC 상태를 확인하지 못했습니다. 실행 상태 확인을 눌러 이어서 확인해 주세요.' })
        return
      }
      if (status.state === 'running') {
        const stage = (status.stdout ?? '').match(/^SEIMA_CAMPAIGN_STAGE (research|planning|drafting)$/gm)?.at(-1)?.split(' ')[1]
        if (stage !== live.get(id)?.stage) report(id, { stage })
        await delay()
        continue
      }
      if (status.state !== 'passed' || status.exitCode !== 0 || status.truncated) {
        const failure = status.stderr?.match(/\bSEIMA_CAMPAIGN_[A-Z_]+\b/)?.[0]
        throw new Error(webErrors[failure] ?? errors[status.code] ?? '캠페인 제작에 실패했습니다. 작업PC의 설치와 연결 상태를 확인해 주세요.')
      }
      await finish(id, run, reviewResult(status.stdout, run))
      return
    }
  }

  async function run(id, resumeOnly = false) {
    const entry = entryFor(id)
    if (!entry?.campaign || watching.has(id)) return
    const previous = entry.campaignRun
    const pending = live.get(id)
    const resume = previous?.state === 'running' && previous.operationId
    if (!resume && resumeOnly) return
    const goal = entry.settings.goal.trim()
    const direction = (entry.instructions?.at(-1)?.text ?? '').replace(/\s+/g, ' ').trim().slice(0, 400)
    const retrySame = previous?.research === 'web' && !previous.operationId && previous.goal === goal && previous.direction === direction
    let next = resume ? previous : { runId: retrySame ? previous.runId : newId(), goal, direction, research: 'web', state: 'starting' }
    watching.add(id)
    try {
      if (pending?.result) {
        if (previous?.runId === pending.run.runId && previous.state === 'running') return await finish(id, pending.run, pending.result)
        report(id, { ...pending, message: '다른 창에 더 최근 실행이 있습니다. 이 초안은 검토함에서 복사할 수 있습니다.' })
        onReady(id)
        return
      }
      live.delete(id)
      if (resume) return await poll(id, next)
      if (!await update(id, next)) return
      const operation = await call('campaign-start', [next.runId, goal, direction])
      if (operation.state !== 'accepted' || typeof operation.operationId !== 'string') {
        throw new Error(errors[operation.code] ?? '작업PC에서 캠페인 제작을 시작하지 못했습니다.')
      }
      next = { ...next, state: 'running', operationId: operation.operationId }
      if (await update(id, next)) await poll(id, next)
    } catch (error) {
      const message = error instanceof SyntaxError || error.message === 'INVALID_CAMPAIGN_RESULT'
        ? '작업PC에서 돌아온 캠페인 결과를 확인하지 못했습니다.'
        : errors[error.code] ?? error.message
      if (!await update(id, { ...next, state: 'failed', message })) report(id, { message })
    } finally {
      watching.delete(id)
    }
  }

  return { run, log: entry => campaignLog(entry, live.get(entry.id)), pending: id => live.get(id)?.result,
    hasUnsavedResults: () => [...live.values()].some(state => state.result) }
}

function node(tag, text) {
  const element = document.createElement(tag)
  if (text !== undefined) element.textContent = text
  return element
}

export function drawCampaignReview(entry, pending) {
  const container = document.getElementById('campaign-result')
  const review = pending ?? entry.campaignResult
  if (!review) {
    container.replaceChildren(node('p', '검토할 캠페인 초안이 없습니다.'))
    return
  }
  const summary = node('dl')
  summary.className = 'campaign-plan'
  for (const [label, value] of [
    ['목표', review.goal], ['대상', review.plan.audience], ['핵심 메시지', review.plan.message],
    ['첫 행동 목표', review.plan.action], ['선정 이유', review.plan.reason],
  ]) summary.append(node('dt', label), node('dd', value))
  const sources = node('ul')
  sources.className = 'list'
  for (const source of review.sources) {
    const row = node('li')
    row.append(node('strong', source.title))
    if (source.url) {
      const field = node('input')
      field.readOnly = true
      field.value = source.url
      field.setAttribute('aria-label', source.title + ' 출처 URL')
      const copy = node('button', '출처 URL 복사')
      copy.type = 'button'
      const status = node('output')
      copy.addEventListener('click', () => void copyReviewText(field, copy, status, '출처 URL을 복사했어요.'))
      const actions = node('div')
      actions.className = 'actions'
      actions.append(copy, status)
      row.append(node('p', source.detail), field, actions)
    } else {
      row.append(node('p', source.path), node('p', source.detail))
    }
    sources.append(row)
  }
  const drafts = node('ul')
  drafts.className = 'list'
  for (const draft of review.drafts) {
    const row = node('li')
    row.className = 'campaign-draft'
    const field = node('textarea')
    field.readOnly = true
    field.rows = 5
    field.value = [draft.title, draft.body].join('\n\n')
    field.setAttribute('aria-label', draft.channel + ' 초안')
    const copy = node('button', '초안 복사')
    copy.type = 'button'
    const status = node('output')
    copy.addEventListener('click', () => void copyReviewText(field, copy, status, '초안을 복사했어요.'))
    row.append(node('strong', draft.channel), field, copy, status)
    drafts.append(row)
  }
  const blocks = [summary, node('h2', '조사 출처'), sources, node('h2', '콘텐츠 초안'), drafts]
  if (pending) blocks.unshift(node('p', '아직 저장되지 않은 초안입니다. 필요한 내용을 복사하거나 다시 저장해 주세요.'))
  container.replaceChildren(...blocks)
}
