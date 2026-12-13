import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
const html = await readFile(path.join(root, 'extensions', 'stack-compass', 'index.html'), 'utf8');
const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(match => match[1]);

// 只运行页面中的数据处理逻辑，完全隔离网络、文件、模型和设备状态。
function client(...replies) {
  const calls = [];
  const fetch = async (path, options) => {
    assert.ok(path.startsWith('/project-ops/'));
    const body = options.body === undefined ? undefined : JSON.parse(options.body);
    calls.push({ path, method: options.method || 'GET', body });
    const reply = replies.shift();
    assert.ok(reply, '意外请求 ' + path);
    const { status = 200, ...data } = reply;
    return { ok: status >= 200 && status < 300, status, json: async () => data };
  };
  const api = vm.runInNewContext(scripts[0] + '\ncompass', { fetch, URL }, { timeout: 1000 });
  return { api, calls };
}

test('手机扩展：manifest 与插件声明一致', async () => {
  const manifest = JSON.parse(await readFile(path.join(root, 'extensions', 'stack-compass', 'manifest.json'), 'utf8'));
  const pkg = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
  assert.equal(pkg.dshMobileExtensions, 'extensions');
  const services = Array.isArray(pkg.dshMobileDataServices) ? pkg.dshMobileDataServices : [];
  assert.equal(services.length, 1);
  assert.equal(manifest.hostData.service, services[0].service);
  for (const match of manifest.hostData.match) {
    assert.ok(services[0].allow.some((prefix) => match.startsWith(prefix)), 'allow 必须覆盖 ' + match);
  }
  assert.equal(manifest.apiVersion, '1');
  assert.ok(manifest.capabilities.includes('host.data'));
});

test('手机扩展：单文件脚本可编译，无外部资源，只访问插件路由', () => {
  assert.equal(scripts.length, 2);
  for (const script of scripts) new vm.Script(script);
  const ids = new Set([...html.matchAll(/\bid="([\w-]+)"/g)].map(m => m[1]));
  for (const [, id] of scripts[1].matchAll(/\$\('([\w-]+)'\)/g)) assert.ok(ids.has(id), '缺少页面元素 ' + id);
  assert.doesNotMatch(html, /<script\s+src=|<link\b|<iframe\b|window\.open\(|target="_blank"/i);
  assert.ok(html.includes('/project-ops/stack-report'));
  assert.ok(html.includes('/project-ops/trending'));
  assert.ok(html.includes('/project-ops/ai-interpret'), '手机端应能请求单组件 AI 解读');
  assert.ok(html.includes('/project-ops/ai-overview'), '手机端应能请求现状总览');
  assert.ok(html.includes('/project-ops/ai-recommend'), '榜单应能按期请求 AI 推荐');
  assert.ok(html.includes("data-period=\"archive\""), '手机端应支持归档周期');
  assert.ok(html.includes('/project-ops/workspaces'), '手机端应能列出可切换项目');
  assert.ok(html.includes('/project-ops/project/prepare') && html.includes('/project-ops/project/confirm'), '手机端切换项目要走校验+确认');
  assert.ok(html.includes('复制链接'), '热榜条目应能查看并复制仓库地址');
  assert.ok(!/https?:\/\//.test(html.replace(/https:\/\/github\.com/g, '')), '页面里不应有外部资源链接');
  assert.ok(html.includes('dsh-theme-'), '应使用 App 注入的主题变量');
});

test('手机扩展：B 版早报在前，三段都有页内直达入口，简介保留段间距和 1.6 行高', () => {
  const sections = [...html.matchAll(/<section id="(\w+)"/g)].map(m => m[1]);
  assert.deepEqual(sections, ['digest', 'radar', 'releases']);
  for (const id of sections) assert.ok(html.includes(`data-jump="${id}"`));
  assert.match(html, /<h1[^>]*>开源早报<\/h1>/);
  assert.match(html, /\.description\s*\{[^}]*line-height:\s*1\.6;/);
  assert.match(html, /\.description p \+ p\s*\{[^}]*margin-top:\s*14px/);
  assert.doesNotMatch(html, /line-clamp|模拟校验|示例项目|compassIssues|verify:\s*false/);
  assert.match(html, /\.\/aiman verify --fast/);
  assert.match(html, /if \(!result\.confirm\) return;[\s\S]*confirmButton\.onclick = async[\s\S]*await result\.confirm\(\)/);
});

test('手机扩展：完整榜单、原文、段落、真实链接、服务返回的同栈语言和 AI 观点', () => {
  const { api, calls } = client();
  const items = Array.from({ length: 51 }, (_, index) => ({
    repo: `owner/repo-${index}`, language: index % 2 === 0 ? 'Rust' : 'JavaScript',
    description: 'Source <script>alert(1)</script>\n\nSecond paragraph',
    descriptionZh: '很长的正文'.repeat(100) + '\r\n\r\n最后一段',
  }));
  items[0].url = 'https://github.com/owner/renamed?foo=1&bar=2';
  items[0].isNew = true;
  items[1].descriptionZh = null;
  const translated = api.stories(items, ['rust'], false, new Map());
  assert.equal(translated.sameCount, 26);
  assert.equal([...translated.html.matchAll(/<article /g)].length, 51);
  assert.match(translated.html, /href="https:\/\/github\.com\/owner\/renamed\?foo=1&amp;bar=2"/);
  assert.ok(translated.html.includes('href="https://github.com/owner/repo-50"'));
  assert.ok(translated.html.includes('很长的正文'.repeat(100) + '</p><p>最后一段</p>'));
  assert.ok(translated.html.includes('Source &lt;script&gt;'));
  assert.doesNotMatch(translated.html, /AI 观点|新上榜|☆ |<script>/);
  const original = api.stories(items, [], true, new Map([['owner/repo-0', '<em>推荐理由</em>']]), '2026-12-01');
  assert.equal(original.sameCount, 0);
  assert.match(original.html, /新上榜/);
  assert.match(original.html, /<p>Second paragraph<\/p>/);
  assert.match(original.html, /AI 观点<\/b>&lt;em&gt;推荐理由&lt;\/em&gt;/);
  assert.doesNotMatch(original.html, /最后一段|<script>|<em>/);
  assert.equal(api.safeUrl('javascript:alert(0)'), '');
  assert.equal(api.safeUrl('data:text/html,evil'), '');
  assert.equal(api.safeUrl('file:///tmp/temp'), '');
  assert.deepEqual(calls, []);
});

test('手机扩展：日榜、周榜和跨年归档按真实日期选期，旧服务错期时拒绝展示', async () => {
  const issue = (date, ...dates) => ({ today: { date, items: [] }, history: dates.map(date => ({ date })) });
  const { api, calls } = client(
    issue('2026-12-08', '2026-12-09', '2026-12-08'),
    issue('2026-W50', '2026-W49', '2025-W52', '2026-12-01'),
    issue('2025-12-31', '2026-01-01', '2024-09-01', 'bad-value'),
    issue('2026-W50'),
  );
  const daily = await api.getIssue('daily', '2026-12-08');
  assert.deepEqual([...api.issueDates('daily', daily)], ['2026-12-09', '2026-12-08']);
  const weekly = await api.getIssue('weekly', '2026-W50');
  assert.deepEqual([...api.issueDates('weekly', weekly)], ['2026-W50', '2026-W49', '2025-W52']);
  assert.equal(api.issueLabel(weekly.today.date), '2026 年第 50 周');
  const archive = await api.getIssue('archive', '2025-12-31');
  assert.deepEqual([...api.issueDates('archive', archive)], ['2026-01-01', '2025-12-31', '2024-09-01']);
  await assert.rejects(api.getIssue('weekly', '2026-W49'), /未能读取所选期数/);
  assert.ok(calls.every(call => call.method === 'GET'));
  assert.deepEqual(calls.map(call => call.path), [
    '/project-ops/trending?period=daily&days=30&date=2026-12-08',
    '/project-ops/trending?period=weekly&date=2026-W50',
    '/project-ops/trending?period=archive&date=2025-12-31',
    '/project-ops/trending?period=weekly&date=2026-W49',
  ]);
});

test('手机扩展：项目路径来自预览，只有选择后再确认才会切换', async () => {
  const project = { kind: 'local', path: '/workspace/new', name: 'new' };
  const { api, calls } = client({ ...project, detected: true }, { project });
  const prepared = await api.prepareProject('/workspace/new/');
  assert.equal(prepared.preview.path, project.path);
  assert.deepEqual(calls, [{ path: '/project-ops/project/prepare', method: 'POST', body: { kind: 'local', value: '/workspace/new/' } }]);
  await prepared.confirm();
  assert.deepEqual(calls[1], { path: '/project-ops/project/confirm', method: 'POST', body: project });
  const invalid = client({ ...project, detected: false });
  await assert.rejects(invalid.api.prepareProject(project.path), /未能确认项目目录/);
  assert.equal(invalid.calls.length, 1);
});

test('手机扩展：技术栈搜索、服务、风险、生产依赖、排序可组合且无 30 条截断', () => {
  const { api } = client();
  const components = Array.from({ length: 52 }, (_, index) => ({
    name: 'lib-' + index, service: index % 2 ? 'front' : 'server',
    risk: index < 48 ? 'high' : 'ok', depType: index < 20 ? 'dev' : 'prod',
  }));
  assert.equal(api.filterComponents(components, { query: '', quiet: true }).length, 48);
  const rows = api.filterComponents(components, { query: ' LIB-2 ', risk: 'high', production: true, service: 'front', sort: 'name' });
  assert.deepEqual(rows.map(c => c.name), ['lib-21', 'lib-23', 'lib-25', 'lib-27', 'lib-29']);
});

const update = { id: 'plugin:test', current: '1.0.0', latest: '2.0.0' };
const checks = [{ label: '目录', ok: true, message: '通过' }];
test('手机扩展：校验绑定版本、项目与 ID，确认一次才能更新一次', async () => {
  const { api, calls } = client({ ok: true, checks, token: 'test-only' }, { results: [{ id: update.id, ok: true }] });
  const result = await api.checkUpdate({ ...update, notes: {} }, '/workspace/new');
  assert.deepEqual(calls, [{ path: '/project-ops/updates/preflight', method: 'POST', body: {
    ids: [update.id], targets: [update], projectPath: '/workspace/new',
  } }]);
  assert.deepEqual(result.checks, checks);
  assert.equal(result.token, undefined);
  const applying = result.confirm();
  await assert.rejects(result.confirm(), /重新校验/);
  assert.equal((await applying).results[0].ok, true);
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[1], { path: '/project-ops/updates/apply', method: 'POST', body: { ids: [update.id], token: 'test-only', confirm: true } });
});

test('手机扩展：Skill 校验附完整哈希，不带文件正文，应用失败后不能复用凭据', async () => {
  const skill = { id: 'skill:test', current: 'a'.repeat(8), latest: 'b'.repeat(8), currentHash: 'a'.repeat(64), latestHash: 'b'.repeat(64) };
  const { api, calls } = client({ ok: true, checks, token: 'test-only' }, { status: 400, error: '凭据过期' });
  const checked = await api.checkUpdate({ ...skill, newContent: 'content' }, null);
  assert.deepEqual(calls[0].body, { ids: [skill.id], targets: [skill], projectPath: null });
  await assert.rejects(checked.confirm(), /凭据过期/);
  await assert.rejects(checked.confirm(), /重新校验/);
  assert.equal(calls.length, 2);
});

test('手机扩展：校验失败、旧服务、无凭据、格式错误或失败检查项均禁止更新', async () => {
  for (const reply of [
    { ok: false, token: 'invalid', checks, error: '项目已变化' },
    { ok: true, checks }, { ok: true, checks, token: '  ' }, { ok: 'false', token: 'invalid', checks },
    { ok: true, token: 'invalid' }, { ok: true, token: 'invalid', checks: [{ ok: false }] },
    { ok: true, token: 'invalid', checks: [] }, { ok: true, token: 'invalid', checks, error: '未能确认' },
    { status: 400, ok: true, token: 'invalid', checks },
  ]) {
    const { api, calls } = client(reply);
    const blocked = await api.checkUpdate(update, null);
    assert.equal(blocked.confirm, undefined);
    assert.ok(blocked.error);
    assert.equal(calls[0].body.projectPath, null);
    assert.equal(calls.length, 1);
  }
  const legacy = client({ status: 404 });
  await assert.rejects(legacy.api.checkUpdate(update, null), /不支持更新前校验/);
  assert.equal(legacy.calls.length, 1);
});

test('手机扩展：按 ID 展示真实更新结果，缺项、失败、跳过与重启分别提示', () => {
  const { api } = client();
  const item = { ...update, name: 'sample' };
  const outcome = overrides => api.updateOutcome({ results: [{ id: item.id, ok: true, output: '<result>', ...overrides }] }, item);
  assert.match(outcome({}), /已更新[\s\S]*&lt;result&gt;/);
  assert.match(outcome({ application: 'restart-required' }), /需重启/);
  assert.match(outcome({ ok: false, skipped: true }), /已跳过/);
  assert.match(outcome({ ok: false }), /更新失败/);
  assert.match(outcome({ id: 'another-item' }), /未收到该项的更新结果/);
  assert.match(scripts[1], /await result\.confirm\(\)[\s\S]*?finally\s*\{[^}]*loadProjectData\(true\)/);
});

test('手机扩展版本与插件版本一致，且带 purpose/placement', async () => {
  const manifest = JSON.parse(await readFile(path.join(root, 'extensions', 'stack-compass', 'manifest.json'), 'utf8'));
  const pkg = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
  assert.equal(manifest.version, pkg.version, '扩展版本必须跟插件版本同步，否则手机上显示旧版本号');
  assert.ok(typeof manifest.purpose === 'string' && manifest.purpose.length >= 10, 'purpose 缺失会让安装确认显示「作者未提供」');
  assert.ok(['screen', 'panel', 'sidebar'].includes(manifest.placement), 'placement 决定手机把它放在哪');
  assert.ok(manifest.entry && manifest.entry.name, '没有 entry 就不会出现在手机右栏的扩展入口');
  if (manifest.entry.icon) {
    const icon = path.join(root, 'extensions', 'stack-compass', 'icon.png');
    const { access } = await import('node:fs/promises');
    await access(icon);
  }
});
