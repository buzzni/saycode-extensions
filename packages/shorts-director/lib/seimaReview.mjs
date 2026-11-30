import { randomUUID } from 'node:crypto'
import { lstat, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { LTX_TAKE_SECONDS } from './backends/ltx.mjs'
import { probe } from './media.mjs'
import { planSeconds, validatePlan } from './plan.mjs'
import { sha256 } from './takeState.mjs'

export async function renderSeimaReview({ root, id, prepare }) {
  for (const directory of ['out', '.work']) {
    const path = join(root, directory)
    await mkdir(path, { recursive: true })
    if (!(await lstat(path)).isDirectory()) throw new Error('제작 폴더 안의 실제 출력 디렉터리가 필요합니다.')
  }
  const base = 'seima-' + id
  const final = 'out/' + base + '.mp4'
  const receipt = join(root, 'out', base + '.json')
  const previous = await lstat(receipt).catch(error => {
    if (error.code !== 'ENOENT') throw error
    return null
  })
  if (previous) {
    const video = join(root, final)
    if (!previous.isFile() || !(await lstat(video)).isFile()) throw new Error('검토 결과는 제작 폴더의 실제 파일이어야 합니다.')
    const result = JSON.parse(await readFile(receipt, 'utf8'))
    if (result.kind === 'sayform-review' && result.version === 1 && result.id === id &&
      result.videoPath === final && result.sha256 === sha256(await readFile(video))) return result
    throw new Error('기존 검토 결과와 영상이 일치하지 않습니다.')
  }

  const { cut, render, source, dispose } = await prepare()
  const { plan } = cut
  const temporary = base + '-' + randomUUID()
  const intermediate = {
    ...cut, suffix: '-' + temporary, final: 'out/' + temporary + '.mp4', viewer: 'out/' + temporary + '.md',
  }
  const draftPath = join(root, intermediate.final)
  const pendingReceipt = join(root, 'out', temporary + '.json')
  try {
    const plannedSeconds = planSeconds(plan)
    if (!(plannedSeconds >= 10 && plannedSeconds <= 15)) throw new Error('검토용 쇼츠는 10~15초여야 합니다.')
    const validation = validatePlan(plan, { take: LTX_TAKE_SECONDS })
    if (!validation.ok) throw new Error('세이폼 기획안을 확인하세요: ' + validation.issues
      .filter(issue => issue.level === 'error').map(issue => issue.code).join(', '))
    await render(intermediate)
    const { duration, width, height } = await probe(draftPath)
    if (!(duration >= 10 && duration <= 15 && width > 0 && width * 16 === height * 9)) {
      throw new Error('렌더링 결과는 10~15초·9:16 세로 영상이어야 합니다.')
    }
    const copy = plan.post?.shorts
    const tags = (copy?.tags ?? []).map(tag => '#' + String(tag).trim().replace(/^#+/, '')).join(' ')
    const result = {
      kind: 'sayform-review', version: 1, id, videoPath: final, duration, width, height,
      sha256: sha256(await readFile(draftPath)),
      title: String(copy?.title || plan.title || '세이폼 쇼츠').trim().slice(0, 100),
      caption: String(copy?.text ?? '').trim().slice(0, 2500),
      tags,
      ...(source ? { source } : {}),
    }
    await writeFile(pendingReceipt, JSON.stringify(result) + '\n', { flag: 'wx' })
    await rename(draftPath, join(root, final))
    await rename(pendingReceipt, receipt)
    return result
  } finally {
    await dispose?.()
    await Promise.all([draftPath, pendingReceipt, join(root, intermediate.viewer),
      join(root, 'out', 'text-check' + intermediate.suffix + '.json')].map(path => rm(path, { force: true })))
    await rm(join(root, '.work', 'final' + intermediate.suffix), { recursive: true, force: true })
  }
}
