import test from 'node:test';
import assert from 'node:assert/strict';
import { interpretOverview } from '../ai.js';

function fakeCtx(payload, capture) {
  return {
    get(name) {
      if (name === 'llm') {
        return {
          listProviders: async () => [{ id: 'p', name: 'Provider' }],
          listModels: async () => [{ id: 'm' }],
          resolveModelInfo: async () => ({ reasoning: { efforts: [] } }),
          stream: async function* (request) {
            capture.push(request);
            yield { type: 'text-delta', text: '```json\n' + JSON.stringify(payload) + '\n```' };
            yield { type: 'finish', reason: { kind: 'ok' } };
          },
        };
      }
      return undefined;
    },
  };
}

test('interpretOverview 解析模型 JSON 并规范优先项', async () => {
  const capture = [];
  const ctx = fakeCtx({
    verdict: '需要优先处理 2 个跨大版本依赖。',
    priorities: [{ name: 'react', why: '落后 2 个大版本', action: '先升 19.x' }, { name: '', why: 'x' }],
    patterns: ['同一服务的生产依赖普遍落后'],
    leaveAlone: ['类型定义'],
    note: '未核对发布说明',
  }, capture);
  const result = await interpretOverview(ctx, {}, { summary: { total: 3 }, checkedAt: '2026-12-10T00:00:00.000Z', project: { path: '/tmp/x' } });
  assert.equal(result.verdict.includes('优先'), true);
  assert.equal(result.priorities.length, 1, '空 name 的优先项应被过滤');
  assert.equal(result.priorities[0].action, '先升 19.x');
  assert.deepEqual(result.patterns, ['同一服务的生产依赖普遍落后']);
  assert.equal(result.model.model, 'm');
  assert.equal(capture.length, 1);
  assert.match(capture[0].system, /只输出严格 JSON/);
  assert.match(capture[0].system, /说人话/);
  assert.match(capture[0].system, /benefit/);
  assert.match(capture[0].system, /risk/);
});

test('interpretOverview 在模型缺 verdict 时报错而不是返回空壳', async () => {
  const ctx = fakeCtx({ priorities: [], patterns: [] }, []);
  await assert.rejects(
    () => interpretOverview(ctx, {}, { summary: { total: 1 }, checkedAt: '2026-12-10T00:00:01.000Z', project: { path: '/tmp/y' } }),
    /总评/,
  );
});

test('interpretOverview 没有可用模型时给出明确错误', async () => {
  const ctx = { get: () => undefined };
  await assert.rejects(
    () => interpretOverview(ctx, {}, { summary: { total: 1 }, checkedAt: '2026-12-10T00:00:02.000Z' }),
    /模型/,
  );
});

function fakeScriptedCtx(outputs) {
  let index = 0;
  return {
    calls: () => index,
    get(name) {
      if (name !== 'llm') return undefined;
      return {
        listProviders: async () => [{ id: 'p' }],
        listModels: async () => [{ id: 'm' }],
        resolveModelInfo: async () => ({ reasoning: { efforts: [] } }),
        stream: async function* () {
          const text = outputs[Math.min(index, outputs.length - 1)];
          index += 1;
          yield { type: 'text-delta', text };
          yield { type: 'finish', reason: { kind: 'ok' } };
        },
      };
    },
  };
}

const factsOf = (tag) => ({ summary: { total: 3 }, checkedAt: '2026-12-10T00:00:0' + tag + '.000Z', project: { path: '/tmp/' + tag } });

test('总览：第一次输出不是 JSON 时自动重试一次', async () => {
  const good = { verdict: '第二次成功', priorities: [], patterns: [], leaveAlone: [], note: '' };
  const ctx = fakeScriptedCtx(['抱歉，我先解释一下', JSON.stringify(good)]);
  const result = await interpretOverview(ctx, {}, factsOf('1'));
  assert.equal(result.verdict, '第二次成功');
  assert.equal(ctx.calls(), 2);
});

test('总览：容忍尾逗号与代码块', async () => {
  const ctx = fakeScriptedCtx(['```json\n{"verdict":"带尾逗号也接受","priorities":[],}\n```']);
  const result = await interpretOverview(ctx, {}, factsOf('2'));
  assert.equal(result.verdict, '带尾逗号也接受');
  assert.equal(ctx.calls(), 1);
});

test('总览：两次都失败才报错', async () => {
  const ctx = fakeScriptedCtx(['不是 JSON', '还不是']);
  await assert.rejects(() => interpretOverview(ctx, {}, factsOf('3')), /JSON/);
  assert.equal(ctx.calls(), 2);
});

test('输出被截断时用更大额度重试', async () => {
  const requests = [];
  const good = { verdict: '第二次完整', priorities: [], patterns: [], leaveAlone: [], note: '' };
  const ctx = {
    get(name) {
      if (name !== 'llm') return undefined;
      return {
        listProviders: async () => [{ id: 'p' }],
        listModels: async () => [{ id: 'm' }],
        resolveModelInfo: async () => ({ reasoning: { efforts: [] } }),
        stream: async function* (request) {
          requests.push(request);
          const first = requests.length === 1;
          yield { type: 'text-delta', text: first ? '{"verdict":"写到一半' : JSON.stringify(good) };
          yield { type: 'finish', reason: first ? { kind: 'length' } : { kind: 'ok' } };
        },
      };
    },
  };
  const result = await interpretOverview(ctx, {}, { summary: { total: 1 }, checkedAt: '2026-12-10T00:00:09.000Z', project: { path: '/tmp/trunc' } });
  assert.equal(result.verdict, '第二次完整');
  assert.equal(requests.length, 2);
  assert.ok(requests[0].maxTokens >= 4000, '第一次额度应给足，实际 ' + requests[0].maxTokens);
  assert.ok(requests[1].maxTokens > requests[0].maxTokens, '重试额度应更大');
  assert.ok(requests[1].maxTokens <= 16000, '不应超过上限');
});

test('推荐事实包含项目自述，提示词要求先读 README', async () => {
  const { recommendFacts, recommendTech } = await import('../ai.js');
  const report = { project: { name: 'emibot', path: '/tmp/emibot' }, checkedAt: 'x', summary: { total: 1 }, components: [{ name: 'react', ecosystem: 'npm', service: 'emibot', installed: '19.2.1', latest: '19.3.1', score: 10, risk: 'low' }] };
  const trending = { date: '2026-12-10', source: 'github', items: [{ repo: 'acme/alpha', language: 'TypeScript', stars: 100, starsToday: 5, description: 'demo' }] };
  const brief = { description: '聚身之家官网', readme: '# 聚身之家\n机器人产业目录网站', readmeFile: 'README.md', truncated: false, readmeHash: 'abc123' };
  const facts = recommendFacts(report, trending, brief);
  assert.equal(facts.projectBrief.readmeFile, 'README.md');
  assert.match(facts.projectBrief.readme, /机器人产业目录/);

  const requests = [];
  const ctx = {
    get(name) {
      if (name !== 'llm') return undefined;
      return {
        listProviders: async () => [{ id: 'p' }],
        listModels: async () => [{ id: 'm' }],
        resolveModelInfo: async () => ({ reasoning: { efforts: [] } }),
        stream: async function* (request) {
          requests.push(request);
          yield { type: 'text-delta', text: JSON.stringify({ recommendations: [{ repo: 'acme/alpha', why: 'w', evidence: 'e', risk: 'r', action: 'a' }], verdict: 'v', note: '' }) };
          yield { type: 'finish', reason: { kind: 'ok' } };
        },
      };
    },
  };
  await recommendTech(ctx, {}, facts);
  assert.match(requests[0].system, /README/);
  assert.match(requests[0].messages[0].content[0].text, /机器人产业目录/, '事实里应带 README 摘录');
});
