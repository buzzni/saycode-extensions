const platforms = {
  naver: { name: '네이버 클립', studio: 'https://clipcreators.naver.com/' },
  kakao: { name: '카카오톡 숏폼', studio: 'https://shortform-studio.kakao.com/' },
  youtube: { name: '유튜브 쇼츠', studio: 'https://studio.youtube.com/' },
}

function button(label, run) {
  const element = document.createElement('button')
  element.type = 'button'
  element.textContent = label
  element.addEventListener('click', run)
  return element
}

function labelled(label, control) {
  const element = document.createElement('label')
  element.append(label, control)
  return element
}

export async function copyReviewText(field, trigger, status, success) {
  try {
    if (!navigator.clipboard?.writeText) throw new Error('Clipboard is unavailable')
    await navigator.clipboard.writeText(field.value)
  } catch {
    field.focus()
    field.select()
    let copied = false
    try { copied = document.execCommand?.('copy') === true } catch { /* The selected text remains available. */ }
    if (!copied) {
      status.textContent = '선택된 내용을 복사해 주세요.'
      return
    }
  }
  trigger.focus()
  status.textContent = success
}

export function mountShortsReview({ current, scratch, canChange, saveEntry, message, newId }) {
  const form = document.getElementById('short-form')
  const list = document.getElementById('shorts-list')
  const add = document.getElementById('add-short')
  const empty = document.getElementById('no-shorts')
  const filename = document.getElementById('short-video-name')
  const field = name => form.elements.namedItem(name)
  const state = () => scratch().shorts

  function row(item) {
    const card = document.createElement('li')
    card.className = 'short-release'
    card.dataset.shortId = item.id
    const name = document.createElement('strong')
    const source = document.createElement('p')
    name.textContent = item.name
    source.className = 'hint'
    source.textContent = item.duration ? '세이폼 · ' + item.duration + '초 · 9:16' : item.videoName

    const platform = document.createElement('select')
    for (const [id, details] of Object.entries(platforms)) {
      if (id !== 'youtube' || item.videoPath) platform.add(new Option(details.name, id))
    }
    platform.value = item.naver ? 'naver' : 'kakao'
    const caption = document.createElement('textarea')
    caption.readOnly = true
    caption.rows = 3
    const url = document.createElement('input')
    url.readOnly = true
    const status = document.createElement('output')
    status.className = 'hint'
    const copyCaption = button('문안 복사', () => void copyReviewText(caption, copyCaption, status, '문안을 복사했어요.'))
    const copyUrl = button('스튜디오 주소 복사', () => void copyReviewText(url, copyUrl, status, '스튜디오 주소를 복사했어요.'))
    const edit = button('쇼츠 편집', () => {
      if (!canChange() || state().form) return
      state().form = { ...item }
      drawForm()
      field('name').focus()
    })
    edit.dataset.shortEdit = ''
    const heading = document.createElement('div')
    heading.className = 'bar'
    heading.append(name, edit)
    const actions = document.createElement('div')
    actions.className = 'actions'
    actions.append(copyCaption, copyUrl)
    const update = () => {
      caption.value = item[platform.value] ?? ''
      copyCaption.disabled = !caption.value
      url.value = platforms[platform.value].studio
      status.textContent = ''
    }
    platform.addEventListener('change', update)
    update()
    card.append(heading, source)
    if (item.source) {
      const reference = document.createElement('p')
      reference.className = 'hint'
      reference.textContent = '소재 출처 · ' + item.source
      card.append(reference)
    }
    if (item.videoPath) {
      const file = document.createElement('input')
      file.readOnly = true
      file.value = item.videoPath
      const copyFile = button('영상 경로 복사', () => void copyReviewText(file, copyFile, status, '영상 경로를 복사했어요.'))
      card.append(labelled('프로젝트 영상 경로', file), copyFile)
    }
    card.append(labelled('게시 플랫폼', platform), labelled('복사할 문안', caption),
      labelled('스튜디오 주소', url), actions, status)
    return card
  }

  function drawForm() {
    const draft = state().form
    form.hidden = !draft
    add.disabled = !!draft
    list.hidden = !!draft || !list.children.length
    empty.hidden = !!draft || list.children.length > 0
    form.reset()
    if (draft) {
      document.getElementById('youtube-caption-row').hidden = !draft.videoPath
      field('video').closest('label').hidden = !!draft.videoPath
      for (const name of ['name', ...Object.keys(platforms)]) field(name).value = draft[name] ?? ''
      drawFilename(draft.videoName)
    }
  }

  function drawFilename(name) {
    filename.hidden = !name
    filename.textContent = name ? '선택한 파일 · ' + name : ''
  }

  function draw() {
    const items = current().shorts ?? []
    list.replaceChildren(...items.map(row))
    drawForm()
  }

  function focusList(id) {
    const row = [...list.children].find(item => item.dataset.shortId === id)
    const control = row?.querySelector('[data-short-edit]') ?? add
    control.focus()
  }

  add.addEventListener('click', () => {
    if (!canChange() || state().form) return
    state().form = {}
    drawForm()
    field('name').focus()
  })
  document.getElementById('cancel-short').addEventListener('click', () => {
    if (!canChange()) return
    const id = state().form?.id
    Object.assign(state(), { form: null, dirty: false })
    drawForm()
    focusList(id)
  })
  form.addEventListener('input', event => {
    const input = event.target
    if (input === field('video')) return
    state().form[input.name] = input.value
    state().dirty = true
  })
  field('video').addEventListener('change', () => {
    const input = field('video')
    const file = input.files[0]
    if (!file) return
    if (!/\.mp4$/i.test(file.name) || !file.size || file.name.length > 255) {
      input.value = ''
      return message('비어 있지 않은 MP4 파일을 선택해 주세요.', true)
    }
    state().form.videoName = file.name
    state().dirty = true
    message('')
    drawFilename(file.name)
  })
  document.getElementById('save-short').addEventListener('click', async () => {
    if (!canChange() || !state().form || !form.reportValidity()) return
    const input = state().form
    const item = {
      ...input, id: input.id ?? newId(),
      name: field('name').value.trim(),
      videoName: input.videoName,
      naver: field('naver').value.trim(),
      kakao: field('kakao').value.trim(),
    }
    if (input.videoPath) item.youtube = field('youtube').value.trim()
    if (!item.name || !item.videoName || (!item.naver && !item.kakao && !item.youtube)) {
      return message('쇼츠 이름, MP4 파일과 한 곳 이상의 문안을 입력해 주세요.', true)
    }
    const entry = current(), items = entry.shorts ?? []
    const shorts = input.id ? items.map(old => old.id === item.id ? item : old) : [...items, item]
    if (await saveEntry({ ...entry, shorts })) {
      Object.assign(state(), { form: null, dirty: false })
      draw()
      focusList(item.id)
    }
  })
  return { draw }
}
