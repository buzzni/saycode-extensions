import { collectCampaignTopics } from './seimaTopic.mjs'

export function parseBrief(args) {
  const [id, encoded] = args
  if (args.length !== 2 || !/^[a-f0-9]{32}$/.test(id) || !/^--brief=[A-Za-z0-9_-]{1,3500}$/.test(encoded)) {
    throw new Error('SEIMA_CAMPAIGN_INVALID: 실행 ID와 캠페인 목표가 필요합니다.')
  }
  const brief = JSON.parse(Buffer.from(encoded.slice(8), 'base64url').toString('utf8'))
  if (!brief || typeof brief.goal !== 'string' || !brief.goal.trim() || brief.goal.length > 400 ||
    typeof brief.direction !== 'string' || brief.direction.length > 400 || /[\r\n\0]/.test(brief.goal + brief.direction)) {
    throw new Error('SEIMA_CAMPAIGN_INVALID: 목표와 수정 방향을 각각 한 줄로 입력해 주세요.')
  }
  return { id, goal: brief.goal.trim(), direction: brief.direction.trim() }
}

function words(text) {
  return new Set(text.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) ?? [])
}

function score(topic, terms) {
  const title = words(topic.title)
  const detail = words(topic.detail + ' ' + (topic.how ?? ''))
  return [...terms].reduce((total, term) => total + (title.has(term) ? 3 : detail.has(term) ? 1 : 0), 0)
}

function campaignPlan(brief, topic, customer) {
  const direction = brief.direction || brief.goal
  const adoption = /기존|재사용|재방문|활성화|새 기능|업데이트|retention|adoption/i.test(direction)
  const trial = !adoption && /체험|가입|신청|전환|trial|signup/i.test(direction)
  const explicitTeam = /개발팀|소규모 팀|작은 팀|팀 리더|small teams?/i.test(direction)
  const explicitBeginner = /초보|처음|입문|비개발자|beginners?/i.test(direction)
    || (!adoption && !trial && /처음|시작|입문/.test(customer?.detail ?? ''))
  const audience = explicitTeam ? '작은 개발팀에서 제품과 작업 방식을 검토하는 사람'
    : explicitBeginner ? '도구를 처음 써 보려는 사람'
      : adoption ? '이미 제품을 쓰고 있는 사용자'
        : trial ? '사용을 검토하고 첫 체험을 준비하는 사람' : '제품을 처음 알아보는 잠재 고객'
  const action = adoption ? '소개한 기능을 다음 작업에서 한 번 써 보기'
    : trial ? '제품 안내에서 체험 방법 확인하기' : '제품 소개 페이지 둘러보기'
  const reason = customer
    ? '프로젝트에서 확인한 고객 질문을 참고했습니다. ' + customer.detail.slice(0, 310)
    : '프로젝트 문서로 확인할 수 있는 제품 사례를 골랐습니다. 예상 독자는 첫 캠페인의 가정입니다.'
  return { audience, message: topic.detail, action, reason, adoption, trial, explicitTeam }
}

function draftContent(topic, plan) {
  const example = topic.how ?? '제품 안내에서 이 기능이 내 작업에 어떻게 쓰일 수 있는지 확인해 보세요.'
  const opening = plan.explicitTeam ? '작은 개발팀이라면 최근에 반복한 작업 한 가지에 이 기능을 적용해 보세요.'
    : plan.adoption ? '이미 제품으로 작업하고 있다면 다음 작업에 이 기능을 써 보세요.'
      : '도구를 처음 살펴볼 때는 내 작업 한 가지에 어떻게 쓸 수 있는지 보는 게 가장 쉽습니다.'
  const article = {
    channel: '블로그', title: topic.title.slice(0, 120),
    body: [
      opening,
      '## 무엇을 할 수 있나요?\n' + topic.detail,
      '## 이렇게 시작해 보세요\n' + example,
      '다음 단계 · ' + plan.action,
    ].join('\n\n'),
  }
  const compact = {
    channel: plan.adoption ? '뉴스레터' : 'SNS',
    title: (plan.adoption ? '다음 작업에 써볼 기능 · ' : '') + topic.title.slice(0, 92),
    body: [topic.detail, example, plan.action + '.'].join('\n\n'),
  }
  if (plan.adoption || plan.trial || !topic.how) return [article, compact]
  return [article, compact, {
    channel: '화면 데모 구성안', title: (topic.title.slice(0, 98) + ' · 짧은 데모'),
    body: [
      '0–3초 · 시작 화면에서 “' + topic.title.slice(0, 80) + '”를 소개합니다.',
      '3–10초 · 실제 앱 화면에서 다음 동작을 보여줍니다. ' + example,
      '10–15초 · 결과 화면을 보여주고, “' + plan.action + '”로 끝냅니다.',
    ].join('\n\n'),
  }]
}

async function buildReview(root, brief) {
  const topics = await collectCampaignTopics(root)
  console.log('SEIMA_CAMPAIGN_STAGE planning')
  const terms = words(brief.goal + ' ' + brief.direction)
  topics.sort((a, b) => score(b, terms) - score(a, terms))
  const customer = topics.find(topic => /^marketing\/(?:customer|research|feedback|survey|고객|조사)/i.test(topic.path))
  const customerTerms = words(customer?.detail ?? '')
  const products = topics.filter(topic => !topic.path.startsWith('marketing/') || /^marketing\/product[-_.]/i.test(topic.path))
  const relevance = topic => 3 * score(topic, terms) + score(topic, customerTerms)
  products.sort((a, b) => relevance(b) - relevance(a))
  const [product] = products
  if (!product) throw new Error('SEIMA_CAMPAIGN_NO_SOURCE: 읽을 수 있는 프로젝트 제품 문서가 없습니다.')
  const sources = customer ? [product, customer] : [product]
  const supporting = topics.find(topic => sources.every(source => source.path !== topic.path))
  if (supporting) sources.push(supporting)
  const { adoption, trial, explicitTeam, ...plan } = campaignPlan(brief, product, customer)
  console.log('SEIMA_CAMPAIGN_STAGE drafting')
  return {
    kind: 'seima-campaign-review', version: 1, id: brief.id, goal: brief.goal, direction: brief.direction,
    plan,
    sources: sources.map(({ path, title, detail }) => ({ path, title: title.slice(0, 120), detail: detail.slice(0, 500) })),
    drafts: draftContent(product, { ...plan, adoption, trial, explicitTeam }),
  }
}

export async function runCampaignReview(root, args) {
  const brief = parseBrief(args)
  console.log('SEIMA_CAMPAIGN_STAGE research')
  console.log(JSON.stringify(await buildReview(root, brief)))
}
