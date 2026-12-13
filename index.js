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

import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { createLatestCache, findUsageEvidence, scanRoots } from './scanner.js';
import { interpretComponent, interpretOverview, llmAvailable, overviewFacts, recommendFacts, recommendTech } from './ai.js';
import { getHistory, trendingIssue, listArchiveDates, listWeeklyKeys } from './trending.js';
import { browseDirectories, clearState, confirmProject, parseRepoUrl, prepareProject, readProjectBrief, readState } from './project.js';
import { projectLanguages, stackFromConfig } from './stack-config.js';
import { translateItems } from './translate.js';
import { createUpdateGate, collectUpdates } from './updates.js';
import { listDshWorkspaces } from './workspaces.js';
import { loadUserAdapters, probeEcosystem, removeUserAdapter, saveUserAdapter } from './ai-discover.js';

export const inject = ['webServer'];

const PROJECT_ROUTE = '/project-ops/project';
const PREPARE_ROUTE = '/project-ops/project/prepare';
const CONFIRM_ROUTE = '/project-ops/project/confirm';
const BROWSE_ROUTE = '/project-ops/browse';
const PROBE_ROUTE = '/project-ops/ecosystem/probe';
const ADAPTERS_ROUTE = '/project-ops/ecosystem/adapters';
const WORKSPACES_ROUTE = '/project-ops/workspaces';
const TRENDING_ROUTE = '/project-ops/trending';
const RECOMMEND_ROUTE = '/project-ops/ai-recommend';
const UPDATES_ROUTE = '/project-ops/updates';
const PREFLIGHT_ROUTE = '/project-ops/updates/preflight';
const APPLY_ROUTE = '/project-ops/updates/apply';
const OVERVIEW_ROUTE = '/project-ops/ai-overview';
const REPORT_ROUTE = '/project-ops/stack-report';
const AI_ROUTE = '/project-ops/ai-interpret';
const MAX_BODY_BYTES = 256 * 1024;

const latestCache = createLatestCache();

function profileDir() {
  return process.env.DSH_PROFILE_DIR || path.join(os.homedir(), '.dsh', 'profiles', process.env.DSH_PROFILE || 'desktop');
}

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
  // 插件管理器是可选服务。缺少它时仍可使用榜单、扫描和依赖更新。
  let manager;
  ctx.inject(['pluginManager'], (scope) => {
    manager = scope.pluginManager;
    return () => { manager = undefined; };
  });
  const gate = createUpdateGate({ getPluginManager: () => manager });
  // 每次请求重新合并：自定义适配器可能刚被 AI 探索保存，不必重启插件
  const withTranslation = async (payload) => {
    if (!payload || !payload.today) return payload;
    const result = await translateItems(ctx, payload.today.items);
    return {
      ...payload,
      today: { ...payload.today, items: result.items },
      translation: { available: result.available, translated: result.translated, errors: result.errors },
    };
  };

  const currentStack = async () => {
    const base = stackFromConfig(config);
    const extra = await loadUserAdapters();
    const custom = Array.isArray(base.adapters && base.adapters.custom) ? base.adapters.custom : [];
    return { ...base, adapters: { ...(base.adapters || {}), custom: [...custom, ...extra] } };
  };
  // 雷达和更新中心同时打开，只共享进行中的读取。写入前仍独立核对项目。
  const running = new Map();
  function panelReport(project, force) {
    const key = JSON.stringify([project.path, project.confirmedAt, force]);
    if (!running.has(key)) {
      const pending = currentStack().then(async stack => {
        const report = await scanRoots({ roots: [project.path], cache: latestCache, force, stack });
        return { ...report, languages: projectLanguages(report.components, stack) };
      }).finally(() => running.delete(key));
      running.set(key, pending);
    }
    return running.get(key);
  }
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
          const preview = await prepareProject(body, { ...config, stack: await currentStack() });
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
          const project = await confirmProject(body, { ...config, stack: await currentStack() });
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
      path: WORKSPACES_ROUTE,
      handler: async (req, res) => {
        if (req.method !== 'GET') {
          sendJson(res, 405, { error: 'method-not-allowed' });
          return;
        }
        try {
          const url = new URL(req.url || '/', 'http://127.0.0.1');
          const force = url.searchParams.get('force') === '1';
          const result = await listDshWorkspaces({ force });
          sendJson(res, 200, { ...result, suggestions: suggestionsOf(config) });
        } catch (error) {
          sendJson(res, 500, { error: error instanceof Error ? error.message : String(error) });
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
          const body = await jsonBody(req);
          if (body?.projectPath && body.projectPath !== state.project.path) {
            sendJson(res, 409, { error: '已切换项目，请刷新后重新解读' });
            return;
          }
          const [report, brief] = await Promise.all([
            scanRoots({ roots: [state.project.path], cache: latestCache, stack: await currentStack() }),
            readProjectBrief(state.project.path).catch(() => null),
          ]);
          // 给重点组件补"在本项目哪里在用"的证据，让总览能说人话
          const top = report.components
            .slice()
            .sort((a, b) => b.score - a.score)
            .slice(0, 5)
            .filter((c) => (c.ecosystem === 'npm' || c.ecosystem === 'cargo') && typeof c.manifest === 'string');
          for (const component of top) {
            try {
              const usage = await findUsageEvidence({
                root: state.project.path,
                projectDir: path.posix.dirname(component.manifest.replace(/\\/g, '/')) || '.',
                name: component.name,
                ecosystem: component.ecosystem,
              });
              component.usage = usage.hits;
            } catch {
              component.usage = [];
            }
          }
          const facts = overviewFacts({ ...report, project: state.project }, brief);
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
          const report = await panelReport(state.project, force);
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
      path: TRENDING_ROUTE,
      handler: async (req, res) => {
        if (req.method !== 'GET') {
          sendJson(res, 405, { error: 'method-not-allowed' });
          return;
        }
        try {
          const url = new URL(req.url || '/', 'http://127.0.0.1');
          const force = url.searchParams.get('force') === '1';
          const days = Number(url.searchParams.get('days') || 30);
          const dateKey = url.searchParams.get('date') || '';
          const period = url.searchParams.get('period') || 'daily';
          if (period === 'archive') {
            const archive = await listArchiveDates({ force });
            const today = await trendingIssue(period, dateKey || archive.dates[0], force);
            const list = archive.dates.includes(today.date) ? archive.dates : [today.date, ...archive.dates];
            sendJson(res, 200, await withTranslation({
              today,
              period,
              history: list.map((d) => ({ date: d, count: null })),
              archive: { total: archive.dates.length, source: archive.source, error: archive.error || null },
            }));
            return;
          }
          const today = await trendingIssue(period, dateKey, force);
          const history = period === 'weekly'
            ? (await listWeeklyKeys(Infinity)).map(date => ({ date, count: null }))
            : await getHistory(days);
          sendJson(res, 200, await withTranslation({ today, history, period, viewing: dateKey }));
        } catch (error) {
          sendJson(res, 502, { error: 'trending-failed: ' + (error instanceof Error ? error.message : String(error)) });
        }
      },
    }),
  );

  ctx.effect(() =>
    ctx.webServer.register({
      kind: 'exact',
      path: RECOMMEND_ROUTE,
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
          const body = await jsonBody(req).catch(() => ({}));
          const period = body && (body.period === 'weekly' || body.period === 'archive') ? body.period : 'daily';
          if (body?.projectPath && body.projectPath !== state.project.path) throw new Error('已切换项目，请刷新后再推荐');
          const wantedDate = body && typeof body.date === 'string' ? body.date : '';
          const [report, trending, brief] = await Promise.all([
            scanRoots({ roots: [state.project.path], cache: latestCache, stack: await currentStack() }),
            trendingIssue(period, wantedDate),
            readProjectBrief(state.project.path).catch(() => null),
          ]);
          const facts = recommendFacts({ ...report, project: state.project }, trending, brief);
          const result = await recommendTech(ctx, config, facts);
          sendJson(res, 200, { ...result, trendingDate: trending.date, trendingSource: trending.source });
        } catch (error) {
          sendJson(res, 502, { error: error instanceof Error ? error.message : String(error) });
        }
      },
    }),
  );

  ctx.effect(() =>
    ctx.webServer.register({
      kind: 'exact',
      path: UPDATES_ROUTE,
      handler: async (req, res) => {
        if (req.method !== 'GET') {
          sendJson(res, 405, { error: 'method-not-allowed' });
          return;
        }
        const state = await readState();
        const projectPath = state.project && state.project.path ? state.project.path : null;
        try {
          const force = new URL(req.url || '/', 'http://127.0.0.1').searchParams.get('refresh') === '1';
          const report = projectPath ? await panelReport(state.project, force) : null;
          const data = await collectUpdates({
            report,
            profileDir: profileDir(),
            projectPath,
            force,
          });
          // 只回传展示字段，更新时重新采集并校验，绝不接收客户端的待写入内容。
          sendJson(res, 200, { ...data, projectPath, items: data.items.map(({ newContent, rawUrl, ...item }) => item) });
        } catch (error) {
          sendJson(res, 500, { error: 'updates-failed: ' + (error instanceof Error ? error.message : String(error)) });
        }
      },
    }),
  );

  for (const route of [PREFLIGHT_ROUTE, APPLY_ROUTE]) {
    ctx.effect(() => ctx.webServer.register({
      kind: 'exact',
      path: route,
      handler: async (req, res) => {
        if (req.method !== 'POST') {
          sendJson(res, 405, { error: 'method-not-allowed' });
          return;
        }
        try {
          const checking = route === PREFLIGHT_ROUTE;
          const body = await jsonBody(req);
          const ids = body?.ids;
          if (!Array.isArray(ids) || !ids.length || ids.some(id => !id || typeof id !== 'string') || new Set(ids).size !== ids.length) {
            throw new Error('请选择有效且不重复的更新条目');
          }
          if (!checking && (body.confirm !== true || !body.token || typeof body.token !== 'string')) {
            throw new Error('请先完成更新前校验，再确认更新');
          }
          const { project } = await readState();
          const projectPath = project?.path || null;
          if (checking && body.projectPath !== projectPath) throw new Error('当前项目已切换，请重新检查更新');
          const report = projectPath ? await scanRoots({ roots: [projectPath], cache: latestCache, stack: await currentStack() }) : null;
          const collection = await collectUpdates({ report, profileDir: profileDir(), projectPath });
          const chosen = new Set(ids);
          const selected = collection.items.filter(item => chosen.has(item.id));
          if (selected.length !== ids.length || new Set(selected.map(item => item.id)).size !== ids.length) {
            throw new Error('更新清单已变化，请刷新后重新选择');
          }
          if (checking) {
            const targets = new Map(Array.isArray(body.targets) ? body.targets.map(t => [t?.id, t]) : []);
            if (targets.size !== ids.length || body.targets.length !== ids.length || selected.some(item => {
              const target = targets.get(item.id);
              return !target || target.current !== item.current || target.latest !== item.latest ||
                (item.source === 'skills' && (target.currentHash !== item.currentHash || target.latestHash !== item.latestHash));
            })) throw new Error('目标版本已变化，请重新检查更新');
          }
          const fresh = (await readState()).project;
          if (fresh?.path !== project?.path || fresh?.confirmedAt !== project?.confirmedAt) throw new Error('项目已变化，请重新校验');
          const options = { projectPath, project, profileDir: profileDir() };
          const result = checking ? await gate.preflight(selected, options) : await gate.apply(selected, { ...options, token: body.token });
          sendJson(res, 200, result);
        } catch (error) {
          sendJson(res, 400, { ok: false, error: error instanceof Error ? error.message : String(error) });
        }
      },
    }));
  }

  ctx.effect(() =>
    ctx.webServer.register({
      kind: 'exact',
      path: PROBE_ROUTE,
      handler: async (req, res) => {
        if (req.method !== 'POST') {
          sendJson(res, 405, { error: 'method-not-allowed' });
          return;
        }
        if (!llmAvailable(ctx)) {
          sendJson(res, 503, { error: '没有可用的模型：先在 DSH 里配置一个 LLM 提供方' });
          return;
        }
        try {
          const body = await jsonBody(req);
          const state = await readState();
          const target = typeof body.path === 'string' && body.path ? body.path : state.project && state.project.path;
          if (!target) throw new Error('先选一个项目目录，或传入 path');
          const result = await probeEcosystem(ctx, config, path.resolve(target));
          sendJson(res, 200, result);
        } catch (error) {
          sendJson(res, 400, { error: error instanceof Error ? error.message : String(error) });
        }
      },
    }),
  );

  ctx.effect(() =>
    ctx.webServer.register({
      kind: 'exact',
      path: ADAPTERS_ROUTE,
      handler: async (req, res) => {
        if (req.method === 'GET') {
          sendJson(res, 200, { adapters: await loadUserAdapters() });
          return;
        }
        if (req.method === 'DELETE') {
          try {
            const url = new URL(req.url || '/', 'http://127.0.0.1');
            const id = url.searchParams.get('id') || '';
            if (!id) throw new Error('缺少 id');
            sendJson(res, 200, { adapters: await removeUserAdapter(id) });
          } catch (error) {
            sendJson(res, 400, { error: error instanceof Error ? error.message : String(error) });
          }
          return;
        }
        if (req.method !== 'POST') {
          sendJson(res, 405, { error: 'method-not-allowed' });
          return;
        }
        try {
          const body = await jsonBody(req);
          const saved = await saveUserAdapter(body && body.adapter);
          sendJson(res, 200, saved);
        } catch (error) {
          sendJson(res, 400, { error: error instanceof Error ? error.message : String(error) });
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
          const { project } = await readState();
          if (!project?.path || payload?.component?.root !== project.path || (payload.projectPath && payload.projectPath !== project.path)) {
            sendJson(res, 409, { error: '当前项目与组件不符，请刷新后重新解读' });
            return;
          }
          const result = await interpretComponent(ctx, config, payload.component);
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
