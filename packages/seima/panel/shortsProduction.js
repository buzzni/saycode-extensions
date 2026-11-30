const failures = {
  'binding-mismatch': '세이폼 프로젝트의 작업PC에서 세이마를 열어 주세요.',
  'unsupported-daemon': '선택한 작업PC에 세이폼 제작을 지원하는 Happy가 필요합니다.',
  'unsupported-platform': '세이폼 영상 제작은 macOS 작업PC에서 실행할 수 있습니다.',
  'tool-missing': '작업PC에 shorts-director, FFmpeg와 FFprobe가 설치되어 있는지 확인해 주세요.',
  'declined': '작업 폴더 쓰기 승인이 취소되었습니다. 시작을 눌러 다시 실행할 수 있습니다.',
  'workspace-busy': '이 작업 폴더에서 다른 제작이 실행 중입니다. 끝난 뒤 다시 시도해 주세요.',
}

function resultFrom(stdout, id) {
  const value = JSON.parse(stdout?.trim().split('\n').at(-1) ?? '')
  const path = 'out/seima-' + id + '.mp4'
  if (value.kind !== 'sayform-review' || value.version !== 1 || value.id !== id || value.videoPath !== path ||
    !/^[a-f0-9]{64}$/.test(value.sha256) || typeof value.duration !== 'number' ||
    !(value.duration >= 10 && value.duration <= 15) || !Number.isSafeInteger(value.width) || !Number.isSafeInteger(value.height) ||
    !(value.width > 0 && value.width * 16 === value.height * 9) ||
    typeof value.title !== 'string' || !value.title.trim() || value.title.length > 100 ||
    typeof value.caption !== 'string' || value.caption.length > 2500 || typeof value.tags !== 'string' || value.tags.length > 500) {
    throw new Error('INVALID_REVIEW_RESULT')
  }
  const copy = [value.caption, value.tags].filter(Boolean).join('\n\n') || value.title
  const source = value.source?.path
  const validSource = typeof source === 'string' &&
    /^(?:README\.md|CHANGELOG\.md|release-notes\/unreleased\/[\p{L}\p{N}][\p{L}\p{N}._-]{0,100}\.md)$/iu.test(source)
  return {
    id, name: value.title, videoName: path.split('/').at(-1), videoPath: path, duration: value.duration,
    width: value.width, height: value.height, sha256: value.sha256,
    naver: copy, kakao: copy, youtube: [value.title, copy].join('\n\n'),
    ...(validSource ? { source } : {}),
  }
}

export function createShortsProduction({ entryFor, canChange, saveEntry, call, newId, onReady, onStatus }) {
  const watching = new Set()
  const delay = () => new Promise(resolve => setTimeout(resolve, 1200))

  async function update(id, updateEntry) {
    while (!canChange()) await delay()
    const entry = entryFor(id)
    if (!entry) return false
    const saved = await saveEntry(updateEntry(entry))
    if (saved) onStatus(id)
    return saved
  }

  async function poll(id, production) {
    const { runId, operationId } = production
    for (;;) {
      let status
      try { status = await call('render-status', [operationId]) } catch { return }
      if (!['running', 'passed', 'failed', 'cancelled'].includes(status?.state)) return
      if (status.state === 'running') {
        await delay()
        continue
      }
      if (status.state !== 'passed' || status.exitCode !== 0 || status.truncated) {
        if (status.stderr?.includes('SEIMA_NO_NEW_SOURCE:')) throw new Error('이 프로젝트의 확인 가능한 소재를 모두 사용했습니다.')
        if (status.stderr?.includes('SEIMA_NO_SOURCE:')) throw new Error('프로젝트에서 사용할 릴리스 노트, 변경 기록 또는 README 내용을 찾지 못했습니다.')
        throw new Error(failures[status.code] ?? '세이폼 영상 제작에 실패했습니다. 작업PC 설치 상태를 확인해 주세요.')
      }
      const item = resultFrom(status.stdout, runId)
      if (await update(id, entry => {
        const shorts = entry.shorts ?? []
        return {
          ...entry, production: { runId, state: 'ready' },
          shorts: shorts.some(short => short.id === runId) ? shorts : [...shorts, item],
        }
      })) onReady(id)
      return
    }
  }

  async function run(id, resumeOnly = false) {
    const entry = entryFor(id)
    if (!entry || watching.has(id)) return
    const previous = entry.production
    const resume = previous?.state === 'running' && previous.operationId
    if (!resume && resumeOnly) return
    const runId = previous && previous.state !== 'ready' ? previous.runId : newId()
    watching.add(id)
    try {
      if (resume) return await poll(id, previous)
      if (!await update(id, value => ({ ...value, production: { runId, state: 'starting' } }))) return
      const operation = await call('render-short', [runId])
      if (operation.state !== 'accepted' || typeof operation.operationId !== 'string') {
        throw new Error(failures[operation.code] ?? '작업PC에서 세이폼 제작을 시작하지 못했습니다.')
      }
      const production = { runId, operationId: operation.operationId, state: 'running' }
      if (await update(id, value => ({ ...value, production }))) await poll(id, production)
    } catch (error) {
      await update(id, value => ({ ...value, production: {
        runId, state: 'failed', message: error.message === 'INVALID_REVIEW_RESULT' || error instanceof SyntaxError
          ? '10~15초 세로 MP4 결과를 확인하지 못했습니다.' : '제작 확인 필요. ' + (failures[error.code] ?? error.message),
      } }))
    } finally {
      watching.delete(id)
    }
  }
  return { run }
}
