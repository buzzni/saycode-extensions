import { characterFor, createCharacter, mountCharacters, schedules, shortsGoal } from './characters.js'
import { mountReview } from './review.js'
import { mountShortsReview } from './shortsReview.js'
import { drawCampaignReview, mountCampaign } from './campaign.js'
import { createShortsProduction } from './shortsProduction.js'

const byId = id => document.getElementById(id)
const settings = byId('settings')
const instruction = byId('instruction')
const status = byId('status')
const retry = byId('retry')
const feedback = byId('workspace-feedback')
const wizard = byId('wizard')
const campaignWizard = byId('campaign-wizard')
const openWizard = () => [wizard, campaignWizard].find(dialog => dialog.open)
const feedbackHome = feedback.parentElement
const editor = byId('editor')
const tabs = [...editor.querySelectorAll('[data-tab]')]
const call = (command, args = []) => window.saycodePanel.invokeCommand('buzzni.seima.' + command, args)
const drafts = new Map()
const hasPendingEdits = () => [...drafts.values()].some(draft => draft.settingsDirty || draft.replyDirty || draft.shorts.dirty || draft.instruction.trim())
const conflictMessage = '다른 창에서 작업이 바뀌었습니다. 입력을 복사해 두고 다시 불러와 주세요.'
const wizardDraftMessage = '다른 캐릭터에 저장하지 않은 입력이 있어요. 만들기를 닫아 기존 입력을 확인해 주세요.'
const entryFor = id => workspace.tasks.find(entry => entry.id === id)
const current = () => entryFor(selected)
const canChange = () => !busy
for (const value of schedules) settings.elements.namedItem('schedule').add(new Option(value, value))

let workspace = { version: 1, tasks: [] }
let revision = 0
let selected = null
let activeTab = 'chat'
let busy = false

for (const dialog of [wizard, campaignWizard]) dialog.addEventListener('close', () => {
  feedbackHome.insertBefore(feedback, campaignWizard)
  if (status.textContent === wizardDraftMessage) message(conflictMessage, true)
})

function message(text, error = false) {
  const dialog = openWizard()
  if (error && dialog && feedback.parentElement !== dialog) dialog.append(feedback)
  status.textContent = text
  status.toggleAttribute('data-error', error)
}

function newId() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('')
}

function scratch() {
  if (!drafts.has(selected)) {
    drafts.set(selected, {
      settings: { ...current().settings, schedule: currentCharacter().schedule },
      settingsDirty: false,
      reply: {},
      replyDirty: false,
      editingReply: null,
      prompt: '',
      reviewKind: 'replies',
      shorts: { form: null, dirty: false },
      instruction: '',
      runRequest: '',
    })
  }
  return drafts.get(selected)
}

function readSettings() {
  return scratch().settings
}

function currentCharacter() {
  const entry = current()
  return characterFor(entry, workspace.tasks.indexOf(entry))
}

async function saveEntry(entry) {
  if (busy) return false
  busy = true
  const fields = [...byId('workspace').querySelectorAll('input:not([readonly]), textarea:not([readonly]), select, button')]
    .filter(field => !field.disabled)
  const active = document.activeElement
  for (const field of fields) field.disabled = true
  const nextWorkspace = { ...workspace, tasks: workspace.tasks.some(item => item.id === entry.id)
    ? workspace.tasks.map(item => item.id === entry.id ? entry : item) : [...workspace.tasks, entry] }
  try {
    const saved = await call('save', [revision, nextWorkspace])
    if (saved.conflict === true) {
      message(conflictMessage, true)
      retry.hidden = false
      return false
    }
    revision = saved.revision
    workspace = nextWorkspace
    message(saved.persistent ? '' : '이 앱을 실행하는 동안 저장됩니다.')
    return true
  } catch {
    message('저장에 실패했습니다. 다시 시도해 주세요.', true)
    return false
  } finally {
    busy = false
    for (const field of fields) field.disabled = false
    if (active instanceof HTMLElement) active.focus()
    characters.draw(workspace.tasks, selected)
  }
}

const review = mountReview({ current, scratch, canChange, readSettings, saveEntry, message, newId })
const shortsReview = mountShortsReview({ current, scratch, canChange, saveEntry, message, newId })
const production = createShortsProduction({
  entryFor, canChange, saveEntry, call, newId,
  onStatus: id => { if (selected === id && activeTab === 'logs') renderEditor() },
  onReady: id => {
    if (selected !== id || activeTab !== 'logs') return
    scratch().reviewKind = 'shorts'
    activeTab = 'review'
    renderEditor()
    byId('shorts-heading').focus()
  },
})
const campaign = mountCampaign({
  entryFor, canChange, saveEntry, call, newId,
  onStatus: id => { if (selected === id && activeTab === 'logs') renderEditor() },
  onReady: id => {
    if (selected !== id || !['logs', 'review'].includes(activeTab)) return
    activeTab = 'review'
    renderEditor()
    byId('campaign-heading').focus()
  },
})
const characters = mountCharacters({
  canChange,
  onCreate: async answers => {
    const entry = createCharacter(answers, workspace.tasks.length, newId())
    return await saveEntry(entry) ? entry.id : null
  },
  onCampaignCreate: async goal => {
    const entry = createCharacter({ goal, portrait: 'fox', voice: '차분하게', schedule: schedules[0] }, workspace.tasks.length, newId())
    return await saveEntry({ ...entry, campaign: true, settings: { ...entry.settings, concept: '캠페인 조사와 기획' } }) ? entry.id : null
  },
  onSelect: id => select(id, entryFor(id)?.campaignResult || campaign.pending(id) ? 'review' : 'chat'),
  onStart: id => {
    if (entryFor(id)?.campaign) {
      select(id, 'logs')
      void campaign.run(id)
      return
    }
    if (entryFor(id)?.settings.goal === shortsGoal) {
      select(id, 'logs')
      void production.run(id)
      return
    }
    select(id, 'settings')
    byId('execution-note').textContent = '시작하려면 먼저 Saycode 대화와 예약 실행을 연결해야 합니다.'
    settings.elements.namedItem('machine').focus()
  },
  onMove: async (id, position) => {
    const index = workspace.tasks.findIndex(item => item.id === id)
    if (index < 0) return false
    const entry = workspace.tasks[index]
    const previous = characterFor(entry, index)
    return saveEntry({ ...entry, character: { ...previous, ...position } })
  },
})

function select(id, tab) {
  if (busy) return
  selected = id
  activeTab = tab
  editor.hidden = !id
  characters.draw(workspace.tasks, selected)
  if (!id) return
  renderEditor()
  byId('task-heading').focus()
}

function renderEditor() {
  const entry = current(), draft = scratch()
  byId('task-heading').textContent = entry.settings.name
  editor.toggleAttribute('data-campaign', !!entry.campaign)
  settings.elements.namedItem('goal').maxLength = entry.campaign ? 400 : 1500
  instruction.maxLength = entry.campaign ? 400 : 1000
  for (const button of tabs) {
    const pressed = button.dataset.tab === activeTab
    button.setAttribute('aria-pressed', String(pressed))
    byId(button.dataset.tab).hidden = !pressed
  }
  byId('execution').hidden = activeTab !== 'settings' || !!entry.campaign
  if (activeTab === 'chat') {
    byId('chat-hint').textContent = entry.campaign
      ? '저장한 수정 방향은 다음 캠페인을 실행할 때 작업PC의 Codex에 전달합니다.'
      : '대화 연결을 준비하는 동안 이 캐릭터에게 전달할 지시를 저장할 수 있습니다.'
    instruction.value = draft.instruction
    byId('instructions').replaceChildren(...(entry.instructions ?? []).map(item => {
      const row = document.createElement('li')
      row.textContent = item.text
      return row
    }))
  } else if (activeTab === 'settings') {
    settings.reset()
    for (const [key, value] of Object.entries(draft.settings)) {
      const field = settings.elements.namedItem(key)
      if (field) field.value = value
    }
    byId('run-request-row').hidden = !draft.runRequest
    byId('run-request').value = draft.runRequest
    byId('execution-note').textContent = '예약을 실행하려면 Saycode 대화와 실행 환경을 연결해야 합니다.'
  } else if (activeTab === 'review') {
    drawReview()
  } else if (activeTab === 'logs') {
    const run = entry.production
    byId('execution-log').textContent = entry.campaign ? campaign.log(entry) : entry.settings.goal !== shortsGoal ? '예약 실행 이력이 없습니다.' : ({
      starting: '작업PC에 세이폼 제작을 요청하고 있습니다.',
      running: '프로젝트에서 소재를 찾고 세이폼이 검토할 영상을 만들고 있습니다.',
      ready: '세이폼 영상이 쇼츠 검토함에 추가되었습니다.',
      failed: run?.message,
    }[run?.state] ?? '시작을 누르면 프로젝트 문서에서 소재를 찾고 쇼츠를 만듭니다.')
  }
}

const reviewKinds = [
  { kind: 'replies', button: byId('review-replies'), panel: byId('reply-review'), draw: review.draw },
  { kind: 'shorts', button: byId('review-shorts'), panel: byId('shorts-review'), draw: shortsReview.draw },
]
function drawReview() {
  const isCampaign = !!current().campaign
  byId('campaign-review').hidden = !isCampaign
  byId('legacy-review-kinds').hidden = isCampaign
  if (isCampaign) drawCampaignReview(current(), campaign.pending(current().id))
  for (const { kind, button, panel, draw } of reviewKinds) {
    const active = !isCampaign && scratch().reviewKind === kind
    button.setAttribute('aria-pressed', String(active))
    panel.hidden = !active
    if (active) draw()
  }
}
for (const { kind, button } of reviewKinds) button.addEventListener('click', () => {
  if (!canChange() || !current()) return
  scratch().reviewKind = kind
  drawReview()
})

for (const button of tabs) button.addEventListener('click', () => {
  if (busy || !current()) return
  activeTab = button.dataset.tab
  renderEditor()
})
byId('close-pane').addEventListener('click', () => {
  const id = selected
  select(null, 'chat')
  document.querySelector('[data-character="' + id + '"] [data-pick]')?.focus()
})
settings.addEventListener('input', () => {
  const draft = scratch()
  draft.settings = Object.fromEntries(new FormData(settings))
  draft.settingsDirty = true
})
byId('save-settings').addEventListener('click', async () => {
  if (!canChange() || !settings.reportValidity()) return
  const draft = scratch()
  const { schedule, ...input } = Object.fromEntries([...new FormData(settings)].map(([key, value]) => [key, value.trim()]))
  if (current().campaign && (/[\r\n\0]/.test(input.goal) || input.goal.length > 400)) return message('마케팅 목표는 400자 이내의 한 줄로 입력해 주세요.', true)
  if (!input.name || !input.goal || !input.concept) return message('이름, 목표와 콘텐츠 콘셉트를 입력해 주세요.', true)
  if (await saveEntry({ ...current(), settings: input, character: { ...currentCharacter(), schedule } })) {
    draft.settings = { ...input, schedule }
    draft.settingsDirty = false
    draft.runRequest = ''
    renderEditor()
  }
})
instruction.addEventListener('input', () => { scratch().instruction = instruction.value })
byId('save-instruction').addEventListener('click', async () => {
  const text = instruction.value.trim()
  if (!canChange() || !text) return
  const entry = current()
  const next = [...(entry.instructions ?? []), { text, created: new Date().toISOString() }]
  if (await saveEntry({ ...entry, instructions: next })) {
    scratch().instruction = ''
    renderEditor()
    instruction.focus()
  }
})
byId('prepare-run').addEventListener('click', () => {
  const entry = current()
  const { name, goal, voice, concept, role, machine, aiConnection, model, browserProfile, schedule } = readSettings()
  const fields = [
    ['작업', name], ['반복 일정', schedule], ['작업PC', machine], ['AI 연결', aiConnection], ['모델', model],
    ['브라우저 프로필', browserProfile], ['할 일', goal], ['말투', voice], ['답글 방향', concept], ['작성자 역할·소속', role],
  ]
  const request = [
    '세이마에서 준비한 예약 요청입니다. 작업PC, AI 연결, 읽기 권한과 일정을 먼저 확인해 주세요.',
    ...fields.filter(([, value]) => value).map(([key, value]) => key + ': ' + value),
    '사용자가 제공한 원댓글이나 승인된 읽기 연결에서 확인한 질문을 바탕으로 검토용 답글 초안을 작성해 주세요. 유튜브 댓글은 사용자가 직접 게시합니다.',
    ...(entry.instructions ?? []).map(item => '저장된 지시: ' + item.text),
  ].join('\n')
  scratch().runRequest = request
  const output = byId('run-request')
  output.value = request
  byId('run-request-row').hidden = false
  output.focus()
  output.select()
})
settings.addEventListener('keydown', event => {
  if (event.key !== 'Enter' || event.isComposing || !(event.target instanceof HTMLInputElement)) return
  event.preventDefault()
  byId('save-settings').click()
})
window.addEventListener('saycode:panel-before-close', event => {
  if (busy || characters.wizardOpen() || hasPendingEdits() || campaign.hasUnsavedResults()) event.preventDefault()
})

async function load() {
  if (busy) return
  busy = true
  retry.hidden = true
  try {
    const saved = await call('read')
    if (saved.value !== null && (saved.value.version !== 1 || !Array.isArray(saved.value.tasks))) throw new Error('INVALID_WORKSPACE')
    revision = saved.revision
    workspace = saved.value ?? { version: 1, tasks: [] }
    drafts.clear()
    selected = null
    editor.hidden = true
    byId('workspace').hidden = false
    characters.draw(workspace.tasks, selected)
    message(saved.persistent ? '' : '이 앱을 실행하는 동안 저장됩니다.')
  } catch {
    message('작업을 불러오지 못했습니다. 확장 설정에서 저장소 권한을 확인한 뒤 다시 시도해 주세요.', true)
    retry.hidden = false
  } finally {
    busy = false
    if (wizard.open && retry.hidden) wizard.querySelector(':checked')?.focus()
    if (retry.hidden) for (const entry of workspace.tasks) void (entry.campaign ? campaign : production).run(entry.id, true)
  }
}
retry.addEventListener('click', () => {
  if (openWizard() && hasPendingEdits()) {
    message(wizardDraftMessage, true)
    return
  }
  void load()
})
window.saycodePanel.ready.then(load)
