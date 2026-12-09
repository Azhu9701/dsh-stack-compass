// AI 解读：复用 DSH 的 LLM 服务（ctx.get('llm')），把组件事实交给模型，
// 让它输出「升级的好处 / 风险 / 行动建议」。
//
// 边界：
// - 模型只拿到版本差距等事实，拿不到发布说明；输出属于观点，不是事实。
// - 输出强制走 JSON，解析失败就报错，不做文本兜底糊弄。
// - 没有可用模型时直接报错，让 UI 明确提示，而不是静默降级。

import path from 'node:path';
import { findUsageEvidence } from './scanner.js';
import { stackFromConfig } from './stack-config.js';

const REASONING_LEVEL_ORDER = ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'];
const TIMEOUT_MS = 90_000;
const MAX_TOKENS = 1200;
const DEFAULT_MAX_TOKENS = 6000;
const CEILING_MAX_TOKENS = 16000;

function tokenBudget(config, kind) {
  const configured = config && config.ai && Number(config.ai.maxTokens);
  const base = Number.isFinite(configured) && configured > 0
    ? configured
    : kind === 'component' ? 4000 : 6000;
  return { base, retry: Math.min(CEILING_MAX_TOKENS, Math.max(base * 2, 8000)) };
}

const SYSTEM_PROMPT = [
  '你是资深技术负责人，负责评审依赖升级。',
  '你会拿到组件事实：包名、生态、官方简介、在本项目源码里的真实引用位置、当前/最新版本、差距幅度、依赖类型、被引用数、所属服务。',
  '第一步必须回答「这个技术在本项目里是干什么的」：结合官方简介与源码引用位置，说明它承担的具体职责（例如"用 zod 定义博客与商品接口的入参校验"），而不是复述包名或泛泛说"用于开发"。',
  '好处与风险必须扣住这些真实用途：升上去哪些具体用法受益、哪些用法可能被破坏；不要写"性能更好""更安全"这类放之四海皆准的空话。',
  '禁止编造版本号、发布日期、CVE 编号或未给出的变更细节；证据不足时明说是推断。',
  '只输出严格 JSON，不要 markdown 代码块，不要多余文字：',
  '{"purpose":"1-2 句：这个技术在本项目里干什么","benefits":["一句话好处","…"],"risks":["一句话风险","…"],"action":"一句话行动建议","urgency":"now|soon|later|none"}',
  'purpose 必须具体；benefits 与 risks 各 2-4 条，每条一句话，中文。',
].join('\n');

export function llmAvailable(ctx) {
  const llm = ctx.get('llm');
  return Boolean(llm && typeof llm.stream === 'function');
}

function providerIdOf(entry) {
  const value = entry?.provider ?? entry?.id ?? entry?.route;
  return typeof value === 'string' ? value.trim() : '';
}

async function modelIdOf(llm, provider) {
  const models = await Promise.resolve(llm.listModels(provider)).catch(() => []);
  if (!Array.isArray(models)) return '';
  for (const item of models) {
    const id = item?.id ?? item?.model;
    if (typeof id === 'string' && id.trim() !== '') return id.trim();
  }
  return '';
}

export async function resolveModelRoute(ctx, requested) {
  const llm = ctx.get('llm');
  const requestedProvider = typeof requested?.provider === 'string' ? requested.provider.trim() : '';
  const requestedModel = typeof requested?.model === 'string' ? requested.model.trim() : '';
  if (requestedProvider && requestedModel) {
    if (!llm?.listModels) return { provider: requestedProvider, model: requestedModel };
    const models = await Promise.resolve(llm.listModels(requestedProvider)).catch(() => []);
    const valid = (Array.isArray(models) ? models : []).some((item) => (item?.id ?? item?.model) === requestedModel);
    if (valid) return { provider: requestedProvider, model: requestedModel };
  }

  const selection = ctx.get('agentDefaultModel')?.currentSelection?.();
  if (selection && typeof selection.provider === 'string' && selection.provider && typeof selection.model === 'string' && selection.model) {
    return { provider: selection.provider, model: selection.model };
  }

  if (!llm?.listProviders) return null;
  const providers = await Promise.resolve(llm.listProviders()).catch(() => []);
  for (const entry of Array.isArray(providers) ? providers : []) {
    const provider = providerIdOf(entry);
    if (!provider) continue;
    const model = await modelIdOf(llm, provider);
    if (model) return { provider, model };
  }
  return null;
}

async function resolveReasoningEffort(ctx, route) {
  const llm = ctx.get('llm');
  if (!llm?.resolveModelInfo) return undefined;
  const info = await Promise.resolve(llm.resolveModelInfo(route.provider, route.model)).catch(() => undefined);
  const efforts = info?.reasoning?.efforts;
  if (!Array.isArray(efforts)) return undefined;
  const ids = efforts
    .map((entry) => (entry && typeof entry === 'object' ? entry.id : undefined))
    .filter((id) => typeof id === 'string' && id !== '');
  let best;
  let bestRank = Number.POSITIVE_INFINITY;
  for (const id of ids) {
    const rank = REASONING_LEVEL_ORDER.indexOf(id);
    if (rank < 0) continue;
    if (rank < bestRank) {
      best = id;
      bestRank = rank;
    }
  }
  return best ?? ids[0];
}

function extractJson(text) {
  const cleaned = String(text || '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/```$/i, '')
    .trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  const body = cleaned.slice(start, end + 1)
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'");
  const attempts = [body, body.replace(/,\s*([}\]])/g, '$1')];
  for (const candidate of attempts) {
    try {
      return JSON.parse(candidate);
    } catch {
      continue;
    }
  }
  return null;
}

function stringList(value, limit = 4) {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => (typeof item === 'string' ? item.trim() : ''))
    .filter((item) => item !== '')
    .slice(0, limit);
}

async function streamOnce(ctx, route, prompt, systemPrompt, maxTokens) {
  const llm = ctx.get('llm');
  if (!llm?.stream) throw new Error('DSH LLM 服务不可用');
  const effort = await resolveReasoningEffort(ctx, route);
  const timeout = AbortSignal.timeout(TIMEOUT_MS);
  let deltas = '';
  const blocks = [];
  let finish;
  for await (const chunk of llm.stream({
    provider: route.provider,
    model: route.model,
    messages: [{ role: 'user', content: [{ type: 'text', text: prompt }] }],
    system: systemPrompt || SYSTEM_PROMPT,
    temperature: 0.2,
    maxTokens: maxTokens || MAX_TOKENS,
    ...(effort ? { reasoningEffort: effort } : {}),
    signal: timeout,
  })) {
    if (chunk?.type === 'text-delta' && typeof chunk.text === 'string') deltas += chunk.text;
    if (chunk?.type === 'block-end' && chunk.block?.type === 'text' && typeof chunk.block.text === 'string') {
      blocks.push(chunk.block.text);
    }
    if (chunk?.type === 'finish') finish = chunk.reason;
  }
  if (timeout.aborted) throw new Error('AI 解读超时（90 秒）');
  if (finish?.kind === 'error') throw new Error(finish.failure?.message || '模型调用失败');
  const text = (deltas || blocks.join('')).trim();
  if (!text) throw new Error('模型没有返回内容');
  const reason = finish || {};
  const truncated = ['length', 'max_tokens', 'maxTokens'].includes(String(reason.kind)) ||
    ['length', 'max_tokens', 'maxTokens'].includes(String(reason.reason)) ||
    ['length', 'max_tokens', 'maxTokens'].includes(String(reason.stopReason));
  return { text, truncated };
}

// 通用 JSON 提示：生态探索等场景复用同一套模型路由与解析。
export async function runJsonPrompt(ctx, config, systemPrompt, prompt, options) {
  const route = await resolveModelRoute(ctx, config && config.ai);
  if (!route) throw new Error('没有可用的模型：先在 DSH 里配置一个 LLM 提供方');
  const budget = tokenBudget(config, 'probe');
  let parsed = null;
  for (let attempt = 0; attempt < 2 && !parsed; attempt += 1) {
    const call = await streamOnce(
      ctx,
      route,
      attempt === 0 ? prompt : prompt + '\n\n上一次输出被截断或无法解析。这次只输出一个完整 JSON 对象，不要解释。',
      systemPrompt,
      attempt === 0 ? budget.base : budget.retry,
    );
    parsed = extractJson(call.text);
  }
  if (!parsed) throw new Error('模型两次都没有返回完整 JSON（可能受模型输出上限限制），换个大额度模型或调大 ai.maxTokens');
  return { parsed, route };
}

const cache = new Map();

function cacheKeyOf(component) {
  return ['v2', component.ecosystem, component.name, component.installed, component.latest, component.depType].join('|');
}

function factsOf(component, evidence) {
  return {
    officialSummary: evidence && evidence.officialSummary ? evidence.officialSummary : null,
    usedIn: evidence && Array.isArray(evidence.usage) ? evidence.usage : [],
    name: component.name,
    ecosystem: component.ecosystem,
    service: component.service,
    dependencyType: component.depType === 'dev' ? '开发依赖（不进运行时）' : '生产依赖',
    installed: component.installed,
    latest: component.latest,
    gap: component.gap ? component.gap.label : null,
    versionsBehind: {
      major: component.gap?.majorBehind || 0,
      minor: component.gap?.minorBehind || 0,
      patch: component.gap?.patchBehind || 0,
    },
    dependentsInLockfile: component.dependents || 0,
    eol: !!component.eol,
  };
}

export async function interpretComponent(ctx, config, component) {
  if (!component || typeof component.name !== 'string') throw new Error('缺少组件信息');
  const key = cacheKeyOf(component);
  const hit = cache.get(key);
  if (hit) return { ...hit, cached: true };

  const route = await resolveModelRoute(ctx, config && config.ai);
  if (!route) throw new Error('没有可用的模型：先在 DSH 里配置一个 LLM 提供方');

  const evidence = await evidenceOf(component, stackFromConfig(config));
  const basePrompt = '组件事实（JSON）：\n' + JSON.stringify(factsOf(component, evidence), null, 2);
  const budget = tokenBudget(config, 'component');
  let parsed = null;
  let lastError = null;
  for (let attempt = 0; attempt < 2 && !parsed; attempt += 1) {
    const prompt = attempt === 0
      ? basePrompt
      : basePrompt + '\n\n注意：上一次输出被截断或不是合法 JSON。这次只输出一个完整 JSON 对象，purpose 必须写清这个技术在本项目里的具体职责。';
    const call = await streamOnce(ctx, route, prompt, undefined, attempt === 0 ? budget.base : budget.retry);
    parsed = extractJson(call.text);
    if (!parsed) {
      lastError = new Error('AI 返回内容不是合法 JSON');
      continue;
    }
    if (!parsed.purpose || typeof parsed.purpose !== 'string' || parsed.purpose.trim() === '') {
      parsed = null;
      lastError = new Error('AI 没有给出用途说明');
    }
  }
  if (!parsed) throw lastError || new Error('AI 返回内容不是合法 JSON');

  const result = {
    purpose: String(parsed.purpose).trim().slice(0, 500),
    benefits: stringList(parsed.benefits, 4),
    risks: stringList(parsed.risks, 4),
    action: typeof parsed.action === 'string' ? parsed.action.trim() : '',
    urgency: ['now', 'soon', 'later', 'none'].includes(parsed.urgency) ? parsed.urgency : 'later',
    model: route,
    generatedAt: new Date().toISOString(),
    evidence,
  };
  if (!result.benefits.length && !result.risks.length) throw new Error('AI 没有给出可用的好处或风险清单');
  cache.set(key, result);
  return { ...result, cached: false };
}

async function evidenceOf(component, stack) {
  const officialSummary = typeof component.pkgSummary === 'string' && component.pkgSummary ? component.pkgSummary : null;
  let usage = { hits: [], scanned: 0 };
  if ((component.ecosystem === 'npm' || component.ecosystem === 'cargo') && component.root && typeof component.manifest === 'string') {
    try {
      usage = await findUsageEvidence({
        root: component.root,
        projectDir: path.posix.dirname(component.manifest.replace(/\\/g, '/')) || '.',
        name: component.name,
        ecosystem: component.ecosystem,
        exts: stack && stack.usage && stack.usage.exts ? stack.usage.exts[component.ecosystem] : undefined,
        skipDirs: stack && stack.scan ? new Set(stack.scan.skipDirs) : undefined,
      });
    } catch {
      usage = { hits: [], scanned: 0 };
    }
  }
  return { officialSummary, usage: usage.hits, scanned: usage.scanned };
}
// ---------- 全栈一次性分析：一键掌握技术栈现状 ----------

const OVERVIEW_SYSTEM_PROMPT = [
  '你是技术负责人，对一个项目的技术栈做一次性体检。',
  '你拿到的是事实：项目信息、组件总数与风险分布、按服务的分布、风险分最高的组件清单（当前/最新版本、差距、依赖类型、被引用数）、已停止支持的分支。',
  '必须基于这些事实回答，不许编造版本号、发布日期或未给出的变更细节。',
  'verdict 要直接说清现状（多少组件要动、最重的风险是什么、值不值得现在升）。',
  'priorities 是 2-5 个最该先动的组件，每条要写清为什么先动它（差距幅度、EOL、被引用面、服务关键度）和第一该做什么。',
  'patterns 写跨组件的观察（比如"同一服务的依赖普遍落后 N 个小版本""类型定义与运行时脱节"）；leaveAlone 写明确可以暂缓的部分和理由。',
  '只输出严格 JSON：{"verdict":"2-3 句","priorities":[{"name":"…","why":"…","action":"…"}],"patterns":["…"],"leaveAlone":["…"],"note":"不确定或没核对的地方"}',
].join('\n');

export function overviewFacts(report) {
  const components = Array.isArray(report.components) ? report.components : [];
  const summary = report.summary || {};
  const byService = {};
  for (const c of components) {
    const key = c.service || '未知';
    byService[key] = byService[key] || { total: 0, high: 0, medium: 0, low: 0 };
    byService[key].total += 1;
    byService[key][c.risk] = (byService[key][c.risk] || 0) + 1;
  }
  const byScore = components.slice().sort((a, b) => b.score - a.score || (RISK_ORDER_OF[a.risk] || 9) - (RISK_ORDER_OF[b.risk] || 9));
  return {
    project: report.project || null,
    checkedAt: report.checkedAt,
    summary,
    byService,
    topComponents: byScore.slice(0, 15).map((c) => ({
      name: c.name,
      service: c.service,
      ecosystem: c.ecosystem,
      installed: c.installed,
      latest: c.latest,
      gap: c.gap ? c.gap.label : null,
      score: c.score,
      risk: c.risk,
      depType: c.depType,
      dependents: c.dependents || 0,
      eol: !!c.eol,
    })),
    eolBranches: components.filter((c) => c.eol).map((c) => c.name),
  };
}

const RISK_ORDER_OF = { high: 0, medium: 1, low: 2, ok: 3, types: 4, unknown: 5 };

function stringListLoose(value, limit = 5) {
  if (!Array.isArray(value)) return [];
  return value.map((item) => (typeof item === 'string' ? item.trim() : '')).filter((item) => item !== '').slice(0, limit);
}

const overviewCache = new Map();

export async function interpretOverview(ctx, config, facts) {
  if (!facts || !facts.summary) throw new Error('缺少技术栈事实');
  const key = 'v1:' + facts.checkedAt + ':' + (facts.project ? facts.project.path : '') + ':' + facts.summary.total;
  const hit = overviewCache.get(key);
  if (hit) return { ...hit, cached: true };

  const route = await resolveModelRoute(ctx, config && config.ai);
  if (!route) throw new Error('没有可用的模型：先在 DSH 里配置一个 LLM 提供方');

  const prompt = '技术栈体检事实（JSON）：\n' + JSON.stringify(facts, null, 2);
  const budget = tokenBudget(config, 'overview');
  let parsed = null;
  for (let attempt = 0; attempt < 2 && !parsed; attempt += 1) {
    const call = await streamOnce(
      ctx,
      route,
      attempt === 0
        ? prompt
        : prompt + '\n\n上一次输出被截断或无法解析（可能夹了解释）。这次只输出一个完整 JSON 对象，不要解释、不要 markdown 代码块。',
      OVERVIEW_SYSTEM_PROMPT,
      attempt === 0 ? budget.base : budget.retry,
    );
    parsed = extractJson(call.text);
  }
  if (!parsed) throw new Error('模型两次都没有返回完整 JSON（可能受模型输出上限限制），换个大额度模型或调大 ai.maxTokens');

  const priorities = Array.isArray(parsed.priorities)
    ? parsed.priorities
        .filter((item) => item && typeof item === 'object')
        .map((item) => ({
          name: typeof item.name === 'string' ? item.name.trim() : '',
          why: typeof item.why === 'string' ? item.why.trim() : '',
          action: typeof item.action === 'string' ? item.action.trim() : '',
        }))
        .filter((item) => item.name !== '')
        .slice(0, 5)
    : [];

  const result = {
    verdict: typeof parsed.verdict === 'string' ? parsed.verdict.trim().slice(0, 1200) : '',
    priorities,
    patterns: stringListLoose(parsed.patterns, 6),
    leaveAlone: stringListLoose(parsed.leaveAlone, 6),
    note: typeof parsed.note === 'string' ? parsed.note.trim().slice(0, 600) : '',
    model: route,
    generatedAt: new Date().toISOString(),
  };
  if (!result.verdict) throw new Error('AI 没有给出总评');
  overviewCache.set(key, result);
  return { ...result, cached: false };
}

// ---------- AI 先进技术推荐：基于当前技术栈 + 热门榜单 ----------

const RECOMMEND_SYSTEM = [
  '你是工程负责人，要根据"当前技术栈"与"GitHub 热门榜单（含连续上榜天数）"给出先进技术推荐。',
  '硬性约束：只允许推荐榜单 items 里出现的仓库；stars/增长只能引用给定数字，禁止编造 star 数、排名或趋势；没有适合的就少推。',
  '每条推荐都要回答三件事：为什么适合我们这个栈、证据是什么（榜单数字）、第一步怎么小成本试水（不要立刻替换核心组件）。',
  '只输出严格 JSON：{"recommendations":[{"repo":"owner/name","why":"结合我们栈的用途","evidence":"榜单数字","risk":"引入风险","action":"第一步"}],"verdict":"1-2 句整体判断","note":"没覆盖或不确定之处"}',
  'recommendations 2-5 条，中文。',
].join('\n');

export function recommendFacts(report, trending) {
  const components = Array.isArray(report.components) ? report.components : [];
  const byEco = {};
  for (const component of components) {
    byEco[component.ecosystem] = (byEco[component.ecosystem] || 0) + 1;
  }
  const notable = components
    .slice()
    .sort((a, b) => b.score - a.score)
    .slice(0, 12)
    .map((c) => ({ name: c.name, ecosystem: c.ecosystem, service: c.service, installed: c.installed, latest: c.latest, risk: c.risk }));
  const items = Array.isArray(trending && trending.items) ? trending.items.slice(0, 40).map((item) => ({
    repo: item.repo,
    language: item.language,
    stars: item.stars,
    starsToday: item.starsToday,
    isNew: !!item.isNew,
    rankChange: item.rankChange,
    description: item.description ? String(item.description).slice(0, 140) : null,
  })) : [];
  return {
    project: report.project ? { name: report.project.name, path: report.project.path } : null,
    checkedAt: report.checkedAt,
    stack: { summary: report.summary, ecosystems: byEco, notable },
    trending: { date: trending && trending.date, source: trending && trending.source, items },
  };
}

export async function recommendTech(ctx, config, facts) {
  if (!facts || !facts.trending || !Array.isArray(facts.trending.items) || !facts.trending.items.length) {
    throw new Error('热门榜单还没有数据，先刷新榜单');
  }
  const key = 'rec:' + (facts.project ? facts.project.path : '') + ':' + facts.trending.date + ':' + facts.trending.items.length;
  const hit = recommendCache.get(key);
  if (hit) return { ...hit, cached: true };

  const route = await resolveModelRoute(ctx, config && config.ai);
  if (!route) throw new Error('没有可用的模型：先在 DSH 里配置一个 LLM 提供方');

  const prompt = '技术栈与热门榜单（JSON）：\n' + JSON.stringify(facts, null, 2);
  const budget = tokenBudget(config, 'recommend');
  let parsed = null;
  for (let attempt = 0; attempt < 2 && !parsed; attempt += 1) {
    const call = await streamOnce(
      ctx,
      route,
      attempt === 0
        ? prompt
        : prompt + '\n\n上一次输出被截断或无法解析。这次只输出一个完整 JSON 对象，不要解释。',
      RECOMMEND_SYSTEM,
      attempt === 0 ? budget.base : budget.retry,
    );
    parsed = extractJson(call.text);
  }
  if (!parsed) throw new Error('模型两次都没有返回完整 JSON（可能受模型输出上限限制），换个大额度模型或调大 ai.maxTokens');

  const allowed = new Set(facts.trending.items.map((item) => item.repo));
  const recommendations = Array.isArray(parsed.recommendations)
    ? parsed.recommendations
        .filter((item) => item && typeof item.repo === 'string' && allowed.has(item.repo))
        .slice(0, 5)
    : [];
  if (!recommendations.length) throw new Error('AI 推荐的仓库不在榜单里，已拒绝（防止编造）');

  const result = {
    recommendations: recommendations.map((item) => ({
      repo: item.repo,
      why: typeof item.why === 'string' ? item.why.trim().slice(0, 400) : '',
      evidence: typeof item.evidence === 'string' ? item.evidence.trim().slice(0, 200) : '',
      risk: typeof item.risk === 'string' ? item.risk.trim().slice(0, 200) : '',
      action: typeof item.action === 'string' ? item.action.trim().slice(0, 300) : '',
    })),
    verdict: typeof parsed.verdict === 'string' ? parsed.verdict.trim().slice(0, 800) : '',
    note: typeof parsed.note === 'string' ? parsed.note.trim().slice(0, 400) : '',
    model: route,
    generatedAt: new Date().toISOString(),
  };
  recommendCache.set(key, result);
  return { ...result, cached: false };
}

const recommendCache = new Map();
