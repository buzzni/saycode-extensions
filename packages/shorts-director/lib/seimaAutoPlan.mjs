import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadConfig } from './config.mjs'
import { ffmpeg, run } from './media.mjs'
import { renderVideo } from './render.mjs'
import { findSeimaTopic } from './seimaTopic.mjs'

const captionScript = fileURLToPath(new URL('./caption.jxa.js', import.meta.url))
const width = 720
const height = 1280
const font = 'AppleSDGothicNeo-Bold'
const backgrounds = ['0x131E31', '0x1B304F', '0x173A3B', '0x202B43']

function wrap(text, columns, maxLines) {
  const lines = []
  let remaining = Array.from(text)
  while (remaining.length > columns && lines.length < maxLines - 1) {
    const space = remaining.lastIndexOf(' ', columns)
    const end = space >= columns / 2 ? space : columns
    lines.push(remaining.splice(0, end).join('').trim())
    if (remaining[0] === ' ') remaining.shift()
  }
  const shortened = remaining.length > columns
  lines.push(remaining.slice(0, shortened ? columns - 1 : columns).join('').trim() + (shortened ? '…' : ''))
  return lines.join('\n')
}

export async function prepareSeimaAutoPlan(root) {
  const topic = await findSeimaTopic(root)
  const stage = await mkdtemp(join(root, '.work', 'seima-auto-'))
  const dispose = () => rm(stage, { recursive: true, force: true })
  try {
    await mkdir(join(stage, 'materials'))
    const isKorean = /[가-힣]/.test(topic.title + topic.detail)
    const labels = isKorean
      ? ['무엇이 달라졌을까요?', '달라진 점', '이렇게 써보세요', '한 줄 정리']
      : ['What changed?', 'The change', 'How to try it', 'Takeaway']
    const ending = isKorean ? '다음 작업에 써보세요' : 'Try it on your next task'
    const segments = [topic.title, topic.detail, topic.how ?? topic.title, ending]
    if (!topic.how) labels[2] = isKorean ? '기억할 기능' : 'Feature to remember'
    const frames = segments.map((text, index) => ({
      text: wrap(text, index === 0 ? 13 : 16, 3), fontSize: index === 0 ? 48 : 37,
      y: 460, h: 350, anchor: 'center', style: 'styled',
      design: { font, ink: '#F4F8FF' },
      label: labels[index], labelDesign: { font, ink: '#CBEDFF', fill: '#2B5272', shape: 'pill' },
      frames: [{ scale: 1, alpha: 1 }],
      out: join(stage, 'type-' + index),
    }))
    const spec = join(stage, 'scene-text.json')
    await writeFile(spec, JSON.stringify({ width, height, font, items: frames }))
    await run('osascript', ['-l', 'JavaScript', captionScript, spec])

    const moments = []
    for (const [index, label] of labels.entries()) {
      const file = 'materials/scene-' + (index + 1) + '.png'
      await ffmpeg(['-f', 'lavfi', '-i', 'color=c=' + backgrounds[index] + ':s=' + width + 'x' + height,
        '-i', frames[index].out + '-00.png',
        '-filter_complex', '[0:v]drawbox=x=62:y=320:w=596:h=490:t=fill:color=0x0C1423@0.55,drawbox=x=62:y=320:w=596:h=490:t=2:color=0x608CAC[v];[v][1:v]overlay',
        '-frames:v', '1', '-threads', '1', join(stage, file)])
      moments.push({ id: 'scene-' + (index + 1), kind: 'photo', file, seconds: 3,
        shots: [{ seconds: 3, framing: label }] })
    }
    const question = labels[0]
    const title = topic.title.slice(0, 100)
    const text = [topic.detail, topic.how].filter(Boolean).join('\n\n')
    const plan = {
      version: 1, title, language: isKorean ? 'ko' : 'en', aspect: '9:16', target_seconds: 12, moments,
      hook: { chosen: 0, options: [
        { line: question, question, mechanism: 'gap' },
        { line: title, question, mechanism: 'proof' },
        { line: isKorean ? '다음 작업 전에 확인할 점' : 'Before your next task', question, mechanism: 'situation' },
      ] },
      ending: { type: 'peak' },
      post: { shorts: { title, text, tags: [isKorean ? '개발팁' : 'devtips', 'Saycode'] } },
    }
    await writeFile(join(stage, 'plan.json'), JSON.stringify(plan))
    const config = { ...await loadConfig(stage), width, height, fake: true }
    return {
      cut: { plan },
      render: ({ final }) => renderVideo({ root: stage, plan, config, mode: 'final', out: join(root, final) }),
      source: { path: topic.path, topicId: topic.topicId },
      dispose,
    }
  } catch (error) {
    await dispose()
    throw error
  }
}
