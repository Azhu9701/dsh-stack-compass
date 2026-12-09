// Host half of dsh-project-ops.
//
// 交互顺序：用户先手动选项目（本地目录或 https 仓库地址）→ 校验/克隆 → 确认 →
// 之后才扫描。没有确认过项目时，扫描接口直接返回 no-project，前端展示选择页，
// 不再按配置目录自动扫。
//
// 接口：
//   GET    /project-ops/project           当前已确认的项目 + 候选建议
//   POST   /project-ops/project/prepare   校验本地目录 / 克隆或更新远程仓库，返回预览
//   POST   /project-ops/project/confirm   确认并写入状态
//   DELETE /project-ops/project           清除选择（重新选项目）
//   GET    /project-ops/stack-report      扫描已确认项目
//   POST   /project-ops/ai-interpret      用 DSH 的 LLM 服务解读组件用途与升级得失

import path from 'node:path';
import process from 'node:process';
import { createLatestCache, scanRoots } from './scanner.js';
import { interpretComponent, interpretOverview, llmAvailable, overviewFacts } from './ai.js';
import { browseDirectories, clearState, confirmProject, parseRepoUrl, prepareProject, readState } from './project.js';
import { stackFromConfig } from './stack-config.js';

export const inject = ['webServer'];

const PROJECT_ROUTE = '/project-ops/project';
const PREPARE_ROUTE = '/project-ops/project/prepare';
const CONFIRM_ROUTE = '/project-ops/project/confirm';
const BROWSE_ROUTE = '/project-ops/browse';
const OVERVIEW_ROUTE = '/project-ops/ai-overview';
const REPORT_ROUTE = '/project-ops/stack-report';
const AI_ROUTE = '/project-ops/ai-interpret';
const MAX_BODY_BYTES = 256 * 1024;

const latestCache = createLatestCache();

function sendJson(res, status, payload) {
  res.statusCode = status;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('cache-control', 'no-store');
  res.setHeader('x-content-type-options', 'nosniff');
  res.end(JSON.stringify(payload));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error('request body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

async function jsonBody(req) {
  const raw = await readBody(req);
  return raw ? JSON.parse(raw) : {};
}

function suggestionsOf(config) {
  const list = config && Array.isArray(config.roots) ? config.roots : [];
  return list
    .filter((item) => typeof item === 'string' && item.trim() !== '')
    .map((item) => path.resolve(item));
}

export function apply(ctx, config) {
  const stack = stackFromConfig(config);
  ctx.effect(() =>
    ctx.webServer.register({
      kind: 'exact',
      path: PROJECT_ROUTE,
      handler: async (req, res) => {
        if (req.method === 'GET') {
          const state = await readState();
          sendJson(res, 200, {
            project: state.project,
            suggestions: suggestionsOf(config),
            supportedHosts: ['github.com', 'gitee.com', 'gitlab.com', 'codeberg.org'],
          });
          return;
        }
        if (req.method === 'DELETE') {
          await clearState();
          sendJson(res, 200, { project: null });
          return;
        }
        sendJson(res, 405, { error: 'method-not-allowed' });
      },
    }),
  );

  ctx.effect(() =>
    ctx.webServer.register({
      kind: 'exact',
      path: PREPARE_ROUTE,
      handler: async (req, res) => {
        if (req.method !== 'POST') {
          sendJson(res, 405, { error: 'method-not-allowed' });
          return;
        }
        try {
          const body = await jsonBody(req);
          const preview = await prepareProject(body, config);
          sendJson(res, 200, preview);
        } catch (error) {
          sendJson(res, 400, {
            error: error instanceof Error ? error.message : String(error),
            hints: Array.isArray(error && error.hints) ? error.hints : undefined,
            recognized: Array.isArray(error && error.recognized) ? error.recognized : undefined,
          });
        }
      },
    }),
  );

  ctx.effect(() =>
    ctx.webServer.register({
      kind: 'exact',
      path: CONFIRM_ROUTE,
      handler: async (req, res) => {
        if (req.method !== 'POST') {
          sendJson(res, 405, { error: 'method-not-allowed' });
          return;
        }
        try {
          const body = await jsonBody(req);
          const project = await confirmProject(body);
          sendJson(res, 200, { project });
        } catch (error) {
          sendJson(res, 400, { error: error instanceof Error ? error.message : String(error) });
        }
      },
    }),
  );

  ctx.effect(() =>
    ctx.webServer.register({
      kind: 'exact',
      path: BROWSE_ROUTE,
      handler: async (req, res) => {
        if (req.method !== 'GET') {
          sendJson(res, 405, { error: 'method-not-allowed' });
          return;
        }
        try {
          const url = new URL(req.url || '/', 'http://127.0.0.1');
          const target = url.searchParams.get('path') || '';
          const listing = await browseDirectories(target, config);
          sendJson(res, 200, listing);
        } catch (error) {
          sendJson(res, 400, { error: error instanceof Error ? error.message : String(error) });
        }
      },
    }),
  );

  ctx.effect(() =>
    ctx.webServer.register({
      kind: 'exact',
      path: OVERVIEW_ROUTE,
      handler: async (req, res) => {
        if (req.method !== 'POST') {
          sendJson(res, 405, { error: 'method-not-allowed' });
          return;
        }
        if (!llmAvailable(ctx)) {
          sendJson(res, 503, { error: '没有可用的模型：先在 DSH 里配置一个 LLM 提供方' });
          return;
        }
        const state = await readState();
        if (!state.project || typeof state.project.path !== 'string') {
          sendJson(res, 409, { error: 'no-project' });
          return;
        }
        try {
          const report = await scanRoots({ roots: [state.project.path], cache: latestCache, stack });
          const facts = overviewFacts({ ...report, project: state.project });
          const result = await interpretOverview(ctx, config, facts);
          sendJson(res, 200, result);
        } catch (error) {
          sendJson(res, 502, { error: error instanceof Error ? error.message : String(error) });
        }
      },
    }),
  );

  ctx.effect(() =>
    ctx.webServer.register({
      kind: 'exact',
      path: REPORT_ROUTE,
      handler: async (req, res) => {
        if (req.method !== 'GET') {
          sendJson(res, 405, { error: 'method-not-allowed' });
          return;
        }
        const state = await readState();
        if (!state.project || typeof state.project.path !== 'string') {
          sendJson(res, 409, { error: 'no-project', message: '还没有确认要扫描的项目' });
          return;
        }
        let force = false;
        try {
          const url = new URL(req.url || '/', 'http://127.0.0.1');
          force = url.searchParams.get('refresh') === '1';
        } catch {
          force = false;
        }
        try {
          const report = await scanRoots({ roots: [state.project.path], force, cache: latestCache, stack });
          sendJson(res, 200, {
            ...report,
            project: state.project,
            aiAvailable: llmAvailable(ctx),
          });
        } catch (error) {
          sendJson(res, 500, { error: 'scan-failed: ' + (error instanceof Error ? error.message : String(error)) });
        }
      },
    }),
  );

  ctx.effect(() =>
    ctx.webServer.register({
      kind: 'exact',
      path: AI_ROUTE,
      handler: async (req, res) => {
        if (req.method !== 'POST') {
          sendJson(res, 405, { error: 'method-not-allowed' });
          return;
        }
        if (!llmAvailable(ctx)) {
          sendJson(res, 503, { error: '没有可用的模型：先在 DSH 里配置一个 LLM 提供方' });
          return;
        }
        let payload;
        try {
          payload = await jsonBody(req);
        } catch (error) {
          sendJson(res, 400, { error: 'bad-request-body: ' + (error instanceof Error ? error.message : String(error)) });
          return;
        }
        try {
          const result = await interpretComponent(ctx, config, payload && payload.component);
          sendJson(res, 200, result);
        } catch (error) {
          sendJson(res, 502, { error: error instanceof Error ? error.message : String(error) });
        }
      },
    }),
  );
}

// 供测试引用，避免未使用告警
export const _internal = { parseRepoUrl };