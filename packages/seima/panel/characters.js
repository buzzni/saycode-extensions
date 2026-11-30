const portraits = [
  { id: 'fox', image: '🦊', label: '여우' },
  { id: 'owl', image: '🦉', label: '부엉이' },
  { id: 'otter', image: '🦦', label: '수달' },
]
export const schedules = ['6시간마다', '매일 오전 9시', '매일 오후 4시']
export const shortsGoal = '쇼츠 만들기'

const steps = [
  { key: 'goal', question: '무슨 일을 할까요?', options: ['업무 자동화 질문 찾기', '사내 도구 질문 찾기', shortsGoal] },
  { key: 'voice', question: '어떤 말투로 답할까요?', options: ['차분하게', '친근하게', '짧고 또렷하게'] },
  { key: 'schedule', question: '얼마나 자주 확인할까요?', options: schedules },
  { key: 'portrait', question: '어떤 모습이 좋을까요?', options: portraits.map(item => item.id) },
]

const portraitFor = id => portraits.find(item => item.id === id) ?? portraits[0]
const clamp = value => Math.min(1, Math.max(0, value))
const defaultPosition = index => index < 6
  ? { x: [.16, .69, .43][index % 3], y: [.25, .58][index % 2] }
  : { x: (index * .618) % 1, y: (index * .414) % 1 }

export function characterFor(entry, index) {
  const stored = entry.character
  const fallback = defaultPosition(index)
  return {
    portrait: portraitFor(stored?.portrait).id,
    schedule: schedules.includes(stored?.schedule) ? stored.schedule : schedules[0],
    x: Number.isFinite(stored?.x) ? clamp(stored.x) : fallback.x,
    y: Number.isFinite(stored?.y) ? clamp(stored.y) : fallback.y,
  }
}

export function createCharacter(answers, index, id) {
  return {
    id,
    settings: {
      name: portraitFor(answers.portrait).label + ' ' + (index + 1),
      goal: answers.goal,
      voice: answers.voice,
      concept: answers.goal === shortsGoal
        ? '질문 하나와 개발 화면 하나를 10~15초 영상에 담습니다.'
        : '질문에 도움이 되는 방법과 실무 예시를 먼저 안내합니다.',
    },
    character: { portrait: answers.portrait, schedule: answers.schedule, ...defaultPosition(index) },
    replies: [],
  }
}

function node(tag, className, text) {
  const result = document.createElement(tag)
  result.className = className
  if (text !== undefined) result.textContent = text
  return result
}

function button(className, text, action) {
  const result = node('button', className, text)
  result.type = 'button'
  result.addEventListener('click', action)
  return result
}

export function mountCharacters({ canChange, onCreate, onCampaignCreate, onSelect, onMove, onStart }) {
  const canvas = document.getElementById('canvas')
  const cards = document.getElementById('characters')
  const wizard = document.getElementById('wizard')
  const campaignWizard = document.getElementById('campaign-wizard')
  const campaignForm = document.getElementById('campaign-form')
  const goal = document.getElementById('campaign-goal')
  const startCampaign = document.getElementById('start-campaign')
  const choices = document.getElementById('answers')
  const previous = document.getElementById('previous')
  const next = document.getElementById('next')
  const createFirst = document.getElementById('create-first')
  const createMore = document.getElementById('create-more')
  let trigger = null
  let step = 0
  let answers = {}
  let entries = []

  function renderStep() {
    const question = steps[step]
    const imageStep = question.key === 'portrait'
    document.getElementById('step').textContent = (step + 1) + ' / ' + steps.length
    document.getElementById('question').textContent = question.question
    previous.disabled = step === 0
    next.textContent = imageStep ? '만들기' : '다음'
    choices.classList.toggle('images', imageStep)
    choices.replaceChildren(...question.options.map(option => {
      const label = node('label', '')
      const input = document.createElement('input')
      Object.assign(input, { name: 'answer', type: 'radio', value: option, checked: answers[question.key] === option })
      if (imageStep) {
        const portrait = portraitFor(option)
        const image = node('span', 'avatar', portrait.image)
        image.setAttribute('aria-hidden', 'true')
        label.append(image, node('span', '', portrait.label), input)
      } else {
        label.append(input, node('span', '', option))
      }
      return label
    }))
    choices.querySelector(':checked').focus()
  }

  function remember() {
    answers[steps[step].key] = choices.querySelector(':checked').value
  }

  function open(event) {
    if (!canChange()) return
    trigger = event.currentTarget
    step = 0
    answers = Object.fromEntries(steps.map(question => [question.key, question.options[0]]))
    wizard.showModal()
    renderStep()
  }

  function close() {
    if (canChange()) wizard.close()
  }

  function openCampaign(event) {
    if (!canChange()) return
    trigger = event.currentTarget
    campaignWizard.showModal()
    goal.focus()
  }
  createFirst.addEventListener('click', openCampaign)
  createMore.addEventListener('click', openCampaign)
  goal.addEventListener('input', () => goal.setCustomValidity(''))
  document.getElementById('close-campaign-wizard').addEventListener('click', () => {
    if (canChange()) campaignWizard.close()
  })
  campaignWizard.addEventListener('cancel', event => {
    if (!canChange()) event.preventDefault()
  })
  campaignWizard.addEventListener('close', () => {
    if (!wizard.open && trigger?.isConnected && !trigger.closest('[hidden]')) trigger.focus()
  })
  document.getElementById('legacy-create').addEventListener('click', () => {
    if (!canChange()) return
    campaignWizard.close()
    open({ currentTarget: trigger })
  })
  goal.addEventListener('keydown', event => {
    if (event.key !== 'Enter' || event.isComposing) return
    event.preventDefault()
    startCampaign.click()
  })
  startCampaign.addEventListener('click', async () => {
    if (!canChange()) return
    const text = goal.value.trim()
    if (!text) {
      goal.setCustomValidity('마케팅 목표를 입력해 주세요.')
      goal.reportValidity()
      return
    }
    startCampaign.disabled = true
    const id = await onCampaignCreate(text)
    startCampaign.disabled = false
    if (!id) return
    campaignForm.reset()
    campaignWizard.close()
    onStart(id)
  })
  document.getElementById('close-wizard').addEventListener('click', close)
  wizard.addEventListener('close', () => {
    if (trigger?.isConnected && !trigger.closest('[hidden]')) trigger.focus()
    else createMore.focus()
  })
  document.addEventListener('keydown', event => {
    if (!wizard.open || event.key !== 'Escape' || event.isComposing) return
    event.preventDefault()
    close()
  }, true)
  previous.addEventListener('click', () => { remember(); step--; renderStep() })
  next.addEventListener('click', async () => {
    if (!canChange()) return
    remember()
    if (step < steps.length - 1) { step++; renderStep(); return }
    next.disabled = true
    previous.disabled = true
    const created = await onCreate(answers)
    next.disabled = false
    previous.disabled = false
    if (created) {
      trigger = cards.querySelector('[data-character="' + created + '"] [data-pick]')
      wizard.close()
    }
  })

  function size(card) {
    return [Math.max(1, canvas.clientWidth - card.offsetWidth), Math.max(1, canvas.clientHeight - card.offsetHeight)]
  }

  function place(card, position) {
    const [width, height] = size(card)
    card.style.transform = 'translate(' + position.x * width + 'px, ' + position.y * height + 'px)'
  }

  function positionAll() {
    for (const [index, entry] of entries.entries()) {
      const card = cards.children[index]
      if (card) place(card, characterFor(entry, index))
    }
  }

  function bindMovement(pick, card, entry, position) {
    let drag = null
    let skipClick = false
    async function finish(next) {
      if (!await onMove(entry.id, next)) place(card, position)
    }

    pick.addEventListener('pointerdown', event => {
      if (event.button !== 0 || !canChange()) return
      skipClick = false
      drag = { id: event.pointerId, x: event.clientX, y: event.clientY, position: null }
      pick.setPointerCapture(event.pointerId)
    })
    pick.addEventListener('pointermove', event => {
      if (!drag || event.pointerId !== drag.id) return
      const x = event.clientX - drag.x
      const y = event.clientY - drag.y
      if (!drag.position && Math.hypot(x, y) < 5) return
      const [width, height] = size(card)
      drag.position = { x: clamp(position.x + x / width), y: clamp(position.y + y / height) }
      place(card, drag.position)
    })
    pick.addEventListener('pointerup', event => {
      if (!drag || event.pointerId !== drag.id) return
      const moved = drag.position
      drag = null
      if (!moved) return
      skipClick = true
      void finish(moved)
    })
    pick.addEventListener('pointercancel', () => { drag = null; place(card, position) })
    pick.addEventListener('click', () => {
      if (!skipClick && canChange()) onSelect(entry.id)
      skipClick = false
    })
    pick.addEventListener('keydown', event => {
      const vector = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key]
      if (!vector || !canChange()) return
      event.preventDefault()
      const [width, height] = size(card)
      void finish({ x: clamp(position.x + vector[0] * 16 / width), y: clamp(position.y + vector[1] * 16 / height) })
    })
  }

  function draw(tasks, selected) {
    entries = tasks
    const active = document.activeElement
    const activeId = active?.closest('[data-character]')?.dataset.character
    cards.replaceChildren(...tasks.map((entry, index) => {
      const position = characterFor(entry, index)
      const card = node('article', 'character')
      card.dataset.character = entry.id
      card.toggleAttribute('data-selected', selected === entry.id)
      const pick = document.createElement('button')
      pick.type = 'button'
      pick.dataset.pick = ''
      pick.setAttribute('aria-label', entry.settings.name + ' 대화 열기')
      pick.setAttribute('aria-pressed', String(selected === entry.id))
      const image = node('span', 'avatar', portraitFor(position.portrait).image)
      image.setAttribute('aria-hidden', 'true')
      pick.append(image, node('strong', '', entry.settings.name))
      bindMovement(pick, card, entry, position)
      const start = button('', '시작', () => { if (canChange()) onStart(entry.id) })
      start.dataset.start = ''
      const short = entry.settings.goal === shortsGoal
      const state = entry.campaign ? entry.campaignRun?.state : entry.production?.state
      const hint = entry.campaign ? ({
        running: '캠페인 준비 중', starting: '실행 확인 중', ready: '검토 대기', failed: '실행 확인 필요',
      }[state] ?? '캠페인 대기') : short ? ({ running: '쇼츠 제작 중', starting: '제작 시작 중', ready: '검토 대기', failed: '제작 확인 필요' }[state] ?? '쇼츠 제작 대기') : '대기 · ' + position.schedule
      if ((short || entry.campaign) && (state === 'running' || state === 'starting')) {
        start.textContent = entry.campaign ? '실행 상태 확인' : '제작 상태 확인'
      }
      card.append(pick, node('span', 'hint', hint), start)
      return card
    }))
    document.getElementById('empty').hidden = tasks.length > 0
    createMore.hidden = tasks.length === 0
    positionAll()
    if (activeId) {
      const activeCard = [...cards.children].find(card => card.dataset.character === activeId)
      activeCard?.querySelector(active.hasAttribute('data-start') ? '[data-start]' : '[data-pick]').focus()
    }
  }

  new ResizeObserver(positionAll).observe(canvas)
  return { draw, wizardOpen: () => wizard.open || campaignWizard.open }
}
