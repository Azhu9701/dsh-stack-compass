// Host half of dsh-project-ops.
// 提供两个同源接口：
//   GET  /project-ops/stack-report   扫描仓库版本，对比上游最新版
//   POST /project-ops/ai-interpret   用 DSH 的 LLM 服务解读某个组件的好处与风险
// 不直连数据库、不执行仓库命令，只读清单与锁文件。

import path from 'node:path';
import process from 'node:process';
import { createLatestCache, scanRoots } from './scanner.js';
import { interpretComponent, llmAvailable } from './ai.js';

export const inject = ['webServer'];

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

function resolveRoots(config) {
  const fromEnv = typeof process.env.PROJECT_OPS_ROOTS === 'string' ? process.env.PROJECT_OPS_ROOTS.trim() : '';
  if (fromEnv) {
    return fromEnv
      .split(path.delimiter)
      .map((item) => item.trim())
      .filter(Boolean)
      .map((item) => path.resolve(item));
  }
  const list = config && Array.isArray(config.roots) ? config.roots : [];
  const roots = list
    .filter((item) => typeof item === 'string' && item.trim() !== '')
    .map((item) => path.resolve(item));
  return roots.length ? roots : [process.cwd()];
}

export function apply(ctx, config) {
  ctx.effect(() =>
    ctx.webServer.register({
      kind: 'exact',
      path: REPORT_ROUTE,
      handler: async (req, res) => {
        if (req.method !== 'GET') {
          sendJson(res, 405, { error: 'method-not-allowed' });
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
          const report = await scanRoots({ roots: resolveRoots(config), force, cache: latestCache });
          sendJson(res, 200, { ...report, aiAvailable: llmAvailable(ctx) });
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
          const raw = await readBody(req);
          payload = raw ? JSON.parse(raw) : {};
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