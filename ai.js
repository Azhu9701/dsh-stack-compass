// AI 解读：复用 DSH 的 LLM 服务（ctx.get('llm')），把组件事实交给模型，
// 让它输出「升级的好处 / 风险 / 行动建议」。
//
// 边界：
// - 模型只拿到版本差距等事实，拿不到发布说明；输出属于观点，不是事实。
// - 输出强制走 JSON，解析失败就报错，不做文本兜底糊弄。
// - 没有可用模型时直接报错，让 UI 明确提示，而不是静默降级。

const REASONING_LEVEL_ORDER = ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'];
const TIMEOUT_MS = 90_000;
const MAX_TOKENS = 1200;

const SYSTEM_PROMPT = [
  '你是资深技术负责人，负责评审依赖升级。',
  '你只能依据用户给出的组件事实（包名、生态、当前版本、最新版本、差距幅度、依赖类型、被引用数、所属服务）来判断。',
  '禁止编造版本号、发布日期、CVE 编号或未给出的变更细节；不确定就少说。',
  '只输出严格 JSON，不要 markdown 代码块，不要多余文字：',
  '{"benefits":["一句话好处","…"],"risks":["一句话风险","…"],"action":"一句话行动建议","urgency":"now|soon|later|none"}',
  'benefits 与 risks 各 2-4 条，每条一句话，中文，具体到这次版本差距。',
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
  try {
    return JSON.parse(cleaned.slice(start, end + 1));
  } catch {
    return null;
  }
}

function stringList(value, limit = 4) {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => (typeof item === 'string' ? item.trim() : ''))
    .filter((item) => item !== '')
    .slice(0, limit);
}

async function streamOnce(ctx, route, prompt) {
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
    system: SYSTEM_PROMPT,
    temperature: 0.2,
    maxTokens: MAX_TOKENS,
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
  return text;
}

const cache = new Map();

function cacheKeyOf(component) {
  return [component.ecosystem, component.name, component.installed, component.latest, component.depType].join('|');
}

function factsOf(component) {
  return {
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

  const prompt = '组件事实（JSON）：\n' + JSON.stringify(factsOf(component), null, 2);
  const text = await streamOnce(ctx, route, prompt);
  const parsed = extractJson(text);
  if (!parsed) throw new Error('AI 返回内容不是合法 JSON');

  const result = {
    benefits: stringList(parsed.benefits, 4),
    risks: stringList(parsed.risks, 4),
    action: typeof parsed.action === 'string' ? parsed.action.trim() : '',
    urgency: ['now', 'soon', 'later', 'none'].includes(parsed.urgency) ? parsed.urgency : 'later',
    model: route,
    generatedAt: new Date().toISOString(),
  };
  if (!result.benefits.length && !result.risks.length) throw new Error('AI 没有给出可用的好处或风险清单');
  cache.set(key, result);
  return { ...result, cached: false };
}