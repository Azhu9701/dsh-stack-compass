import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { Readable } from 'node:stream';
import { apply } from '../index.js';
import { writeState } from '../project.js';
import { trendingIssue, getWeeklyTrending, isoWeekKey } from '../trending.js';
import { projectLanguages, resolveStackConfig } from '../stack-config.js';
import { releaseSummary } from '../updates.js';

test('更新摘要清理标题、HTML 实体和链接噪音，保留首条变更及编号', () => {
  assert.equal(releaseSummary('### &nbsp;🐞 Bug Fixes\n- Report &quot;no tests&quot; <samp>fix</samp> in https://github.com/a/b/pull/123\n* next'), 'Report "no tests" fix in #123');
  assert.equal(releaseSummary('## What\'s Changed\n* Restore **watch** for `test` [#1](https://github.com/a/b/pull/1)'), 'Restore watch for test #1');
});

async function isolated(t) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'compass-digest-'));
  const vars = { PROJECT_OPS_STATE_DIR: dir, DSH_HOME: dir, DSH_PROFILE_DIR: path.join(dir, 'profile'), PROJECT_OPS_STACK_CONFIG: '{}' };
  const previous = Object.fromEntries(Object.keys(vars).map(k => [k, process.env[k]]));
  Object.assign(process.env, vars);
  const fetch = global.fetch;
  global.fetch = async () => { throw new Error('离线测试禁止外连'); };
  t.after(async () => {
    global.fetch = fetch;
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
    assert.equal(path.dirname(dir), path.resolve(os.tmpdir()));
    assert.match(path.basename(dir), /^compass-digest-[\w-]+$/);
    await rm(dir, { recursive: true, force: true });
  });
  await mkdir(path.join(dir, 'trending'));
  const save = async (name, value) => {
    const file = path.join(dir, name);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, JSON.stringify(value));
  };
  const snapshot = (prefix, date, repo) => save(`trending/${prefix}${date}.json`, {
    date, source: prefix || 'daily', fetchedAt: new Date().toISOString(),
    items: [{ rank: 1, repo, language: 'Rust', description: '第一段\n\n第二段', stars: null, starsToday: null }],
  });
  return { dir, save, snapshot };
}

// 直接调用插件向 webServer 注册的真实路由，不创建浏览器、项目进程或外部连接。
function register({ manager, llm } = {}) {
  const routes = new Map();
  apply({
    inject: (keys, cb) => { if (manager && keys.includes('pluginManager')) cb({ pluginManager: manager }); },
    effect: fn => fn(), get: key => key === 'llm' ? llm : undefined,
    webServer: { register: entry => routes.set(entry.path, entry.handler) },
  }, { stack: { languages: { npm: ['TypeScript', 'CoffeeScript'] } } });
  return async (route, body) => {
    const url = '/project-ops/' + route;
    const req = Object.assign(Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []), { method: body ? 'POST' : 'GET', url });
    const res = { setHeader() {}, end(raw) { this.body = JSON.parse(raw); } };
    await routes.get(url.split('?')[0])(req, res);
    return { status: res.statusCode, ...res.body };
  };
}

test('同栈标记只取项目实际命中的生态，支持替换语言别名和额外适配器', () => {
  const config = resolveStackConfig('{"languages":{"npm":["TypeScript"],"dart":["Dart"]}}');
  assert.deepEqual(projectLanguages([{ ecosystem:'npm' }, { ecosystem:'dart' }, { ecosystem:'npm' }], config), ['typescript', 'dart']);
  assert.deepEqual(projectLanguages([], config), []);
});

test('周榜复用同周快照，精确选期，缺省以外的日期不静默回退', async t => {
  const { snapshot } = await isolated(t);
  await snapshot('weekly-', isoWeekKey(), 'demo/current');
  await snapshot('weekly-', '2023-W30', 'demo/past');
  assert.equal((await getWeeklyTrending()).cached, true);
  const history = await register()('trending?period=weekly&date=2023-W30');
  assert.equal(history.today.items[0].repo, 'demo/past');
  assert.ok(history.history.some(entry => entry.date === '2023-W30'));
  await assert.rejects(trendingIssue('weekly','2023-W29'), /没有/);
  await assert.rejects(trendingIssue('daily','not-a-date'), /无效/);
  await assert.rejects(trendingIssue('archive','2026-12-14'), /离线测试/);
});

test('相同日期相同条数的归档与日榜不混用推荐，选期贯穿展示和 AI 输入', async t => {
  const { dir, save, snapshot } = await isolated(t);
  const date = '2026-12-10';
  await save('app/package.json', { name: 'demo', version:'1.0.0' });
  await writeFile(path.join(dir, 'app', 'README.md'), '# 项目简介');
  await writeState({ name:'demo', kind:'local', path:path.join(dir, 'app'), confirmedAt:new Date().toISOString() });
  await snapshot('',date,'demo/day'); await snapshot('bonfy-',date,'demo/archive'); await snapshot('weekly-','2026-W49','demo/week');
  await save('trending/archive-dates.json', { dates:[date,'2021-10-04','2015-01-02'], fetchedAt:new Date().toISOString() });
  const prompts = [];
  const api = register({ llm: {
    listProviders: () => [{id:'test'}], listModels: () => [{id:'test'}],
    async *stream(request) {
      const text = request.messages[0].content[0].text;
      prompts.push(text);
      const repo = text.match(/demo\/(day|archive|week)/)?.[0];
      yield {type:'text-delta',text:JSON.stringify({recommendations:[{repo,why:'测试观点'}]})};
      yield {type:'finish',reason:{kind:'ok'}};
    },
  }});
  for (const [period, key, expected] of [['daily',date,'demo/day'],['archive',date,'demo/archive'],['weekly','2026-W49','demo/week']]) {
    const display = await api(`trending?period=${period}&date=${key}`);
    assert.equal(display.today.items[0].description, '第一段\n\n第二段');
    if (period==='archive') assert.equal(display.archive.total,3);
    const advice = await api('ai-recommend', { period, date:key });
    assert.equal(advice.status,200,advice.error);
    assert.equal(advice.trendingDate, key);
    assert.equal(advice.recommendations[0].repo,expected);
  }
  assert.equal(prompts.length,3);
  assert.ok(prompts.every(text => text.includes('项目简介')));
  assert.match((await api('ai-recommend',{projectPath:'/different'})).error,/切换项目/);
  assert.equal((await api('ai-overview',{projectPath:'/different'})).status,409);
  assert.equal((await api('ai-interpret',{component:{root:'/different'}})).status,409);
  assert.equal(prompts.length,3,'项目切换后不再发送旧页面的模型请求');
});

test('更新中心拒绝旧请求、跨项目、过时版本与重复提交，正式路由只有确认后调用管理器', async t => {
  const { save } = await isolated(t);
  await save('profile/package.json', { dependencies: { 'digest-check': '1.0.0' } });
  await save('profile/node_modules/digest-check/package.json', { name:'digest-check',version:'1.0.0' });
  global.fetch = async url => {
    assert.match(String(url), /registry.npmjs.org\/digest-check/);
    return Response.json({ 'dist-tags':{latest:'1.1.0'}, versions:{'1.1.0':{}} });
  };
  let writes = 0;
  const api = register({manager:{
    listBundles:async()=>[{name:'digest-check',installed:true,update:'registry',version:'1.0.0'}],
    listVersions:async()=>({status:'listed',installed:'1.0.0',registry:'https://registry.npmjs.org',versions:[{version:'1.1.0',bundle:true}]}),
    updateBundle:async()=>{writes++;return {step:'install',from:'1.0.0',to:'1.1.0',result:{application:'applied',changed:true}};},
  }});
  const listing = await api('updates');
  assert.equal(listing.counts.total,1);
  const [{id,current,latest}] = listing.items;
  const pre = {ids:[id],projectPath:null,targets:[{id,current,latest}]};
  const check = opts => api('updates/preflight',{...pre,...opts});
  assert.equal((await api('updates/apply',{ids:[id],verify:false})).status,400);
  assert.equal((await check({projectPath:'/wrong'})).status,400);
  assert.equal((await check({ids:[id,'absent']})).status,400);
  assert.equal((await check({targets:[{id,current,latest:'1.9.0'}]})).status,400);
  const {ok, token} = await check();
  assert.ok(ok && token);
  assert.equal((await api('updates/apply',{ids:[id],token})).status,400);
  assert.equal(writes,0);
  const confirm = () => api('updates/apply',{ids:[id],token,confirm:true});
  assert.equal((await confirm()).results[0].ok,true);
  assert.equal((await confirm()).status,400);
  assert.equal(writes,1);
});

test('桌面正式包内嵌早报和插图，不引用设计页、示例数据或截断规则', async () => {
  const js = await readFile(new URL('../client.js',import.meta.url),'utf8');
  assert.match(js,/开源早报/);
  assert.match(js,/\.po-trend-desc\s*\{[^}]*line-height:1\.6;/);
  assert.match(js,/\.po-trend-desc p\+p\s*\{margin-top:14px/);
  assert.match(js,/items\.map\(\(item, index\) => h\(Story/);
  assert.match(js,/data:image\/svg\+xml/);
  assert.match(js,/\@container compass/);
  assert.doesNotMatch(js,/line-clamp|compassIssues|模拟校验|示例项目|\.po-trend-row\.compact|design\/|<iframe/);
});
