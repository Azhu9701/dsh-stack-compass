import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readdir, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { collectDependencyUpdates, collectPluginUpdates, collectSkillUpdates, createUpdateGate, releaseNotesFor } from '../updates.js';

const digest = (content) => createHash('sha256').update(content).digest('hex');
const writeJson = (file, data) => writeFile(file, JSON.stringify(data, null, 2));
const readJson = async (file) => JSON.parse(await readFile(file, 'utf8'));

async function fixture(t) {
  const temp = await realpath(os.tmpdir());
  const root = await mkdtemp(path.join(temp, 'compass-check-'));
  t.after(async () => {
    assert.equal(path.dirname(await realpath(root)), temp);
    assert.match(path.basename(root), /^compass-check-[a-z0-9]+$/i);
    await rm(root, { recursive: true, force: true });
  });
  const project = { kind: 'local', path: root, confirmedAt: '2026-12-01T01:00:00Z' };
  const context = { project, projectPath: root, profileDir: path.join(root, 'profile') };
  return { root, context };
}

function dep(name, depType = 'prod', manifest = 'package.json', ecosystem = 'npm') {
  return {
    id: `dep:${ecosystem}:${name}:${manifest}:${depType || 'direct'}`, source: 'deps', name, ecosystem, depType, manifest,
    current: '1.0.0', latest: '1.0.1', range: '^1.0.0',
  };
}

async function packages(root, manager = 'npm') {
  const manifest = {
    name: 'fixture', packageManager: `${manager}@1.0.0`, dependencies: { app: '^1.0.0' }, devDependencies: { '@suite/test': '^1.0.0' },
    scripts: { postinstall: 'never-run-this', test: 'neither-this' },
  };
  await writeJson(path.join(root, 'package.json'), manifest);
  if (manager === 'bun') {
    await writeJson(path.join(root, 'bun.lock'), { workspaces: { '': manifest }, packages: { app: ['app@1.0.0'], '@suite/test': ['@suite/test@1.0.0'] } });
  } else {
    await writeJson(path.join(root, 'package-lock.json'), { packages: { '': manifest, 'node_modules/app': { version: '1.0.0' }, 'node_modules/@suite/test': { version: '1.0.0' } } });
  }
  return [dep('app'), dep('@suite/test', 'dev')];
}

test('采集结果直接进入校验，开发依赖和生产依赖的身份不会串用', async t => {
  const { root, context } = await fixture(t);
  const components = (await packages(root)).map(({id, current, ...record}) => ({...record, installed:current, risk:'low'}));
  t.mock.method(global, 'fetch', async () => Response.json({ 'dist-tags': { latest:'1.0.1' }, versions: { '1.0.1': {} } }));
  const rows = await collectDependencyUpdates({components});
  assert.equal(rows.length, 2);
  const calls = [];
  const gate = createUpdateGate({ runner:fakeRunner(root,calls) });
  const check = await gate.preflight(rows,context);
  assert.equal(check.ok,true,check.error);
  assert.equal(calls.length,2);
  assert.ok(calls.every(c=>c.args.includes('--dry-run')));
  assert.ok(calls.some(c=>c.args.includes('--save-dev') && c.args.includes('@suite/test@1.0.1')));
  assert.ok(calls.some(c=>c.args.includes('--save-prod') && c.args.includes('app@1.0.1')));
});

// 只在临时目录模拟锁文件变更，不调用真实安装程序。
function fakeRunner(root, calls) {
  return async (command, args, cwd) => {
    calls.push({ command, args, cwd });
    assert.equal(cwd, root);
    if (command === path.join(root, 'aiman')) {
      assert.deepEqual(args, ['verify', '--fast']);
      return { ok: true };
    }
    if (args.includes('--dry-run')) return { ok: true };
    if (command === 'cargo') {
      const file = path.join(root, 'Cargo.lock');
      await writeFile(file, (await readFile(file, 'utf8')).replace('1.0.0', '1.0.1'));
      return { ok: true };
    }
    assert.ok(args.includes('--ignore-scripts'));
    const name = args.at(-1).split('@1.0.1')[0];
    const section = args.includes('--dev') || args.includes('--save-dev') ? 'devDependencies' : 'dependencies';
    const manifest = path.join(cwd, 'package.json');
    const data = await readJson(manifest);
    data[section][name] = '^1.0.1';
    await writeJson(manifest, data);
    const lock = path.join(cwd, command === 'bun' ? 'bun.lock' : 'package-lock.json');
    const locked = await readJson(lock);
    if (command === 'bun') {
      locked.workspaces[''] = data;
      locked.packages[name] = [`${name}@1.0.1`];
    } else {
      locked.packages[''] = data;
      locked.packages[`node_modules/${name}`].version = '1.0.1';
    }
    await writeJson(lock, locked);
    return { ok: true };
  };
}

test('单条依赖需要先校验再确认，verify:false 不能跳过项目校验，同一凭据只能执行一次', async (t) => {
  const { root, context } = await fixture(t);
  const [, item] = await packages(root);
  await writeFile(path.join(root, 'aiman'), '# fixture', { mode: 0o700 });
  const calls = [];
  const gate = createUpdateGate({ runner: fakeRunner(root, calls) });
  await assert.rejects(gate.apply([item], { ...context, verify: false }), /凭据/);
  const approval = await gate.preflight([item], { ...context, verify: false });
  assert.equal(approval.ok, true, approval.error);
  assert.deepEqual(approval.checks.map((c) => c.ok), [true, true]);
  assert.equal(calls.length, 2);
  assert.ok(calls[0].args.includes('--dry-run'));
  assert.equal(calls[1].command, path.join(root, 'aiman'));
  const opts = { ...context, token: approval.token };
  const first = gate.apply([item], opts);
  await assert.rejects(gate.apply([item], opts), /已使用/);
  const { results } = await first;
  assert.equal(results[0].ok, true, results[0].output);
  assert.match(results[0].command, /npm install .*--save-dev @suite\/test@1.0.1/);
  assert.equal(calls.length, 3);
  assert.equal((await readJson(path.join(root, 'package.json'))).devDependencies['@suite/test'], '^1.0.1');
});

test('同一 Bun 锁文件的批量更新保留各自依赖类型，未安装 aiman 时仍进行真实的命令预演', async (t) => {
  const { root, context } = await fixture(t);
  const items = await packages(root, 'bun');
  const calls = [];
  const gate = createUpdateGate({ runner: fakeRunner(root, calls) });
  const result = await gate.preflight(items, context);
  assert.equal(result.ok, true, result.error);
  assert.equal(calls.length, 2);
  assert.ok(calls.every((c) => c.command === 'bun' && c.args.includes('--dry-run') && c.args.includes('--ignore-scripts')));
  const { results } = await gate.apply(items, { ...context, token: result.token });
  assert.deepEqual(results.map((r) => r.ok), [true, true]);
  assert.ok(!calls[2].args.includes('--dev'));
  assert.ok(calls[3].args.includes('--dev'));
  assert.equal(calls.length, 4);
});

test('预演、项目校验任一失败均不发凭据，也不回退到别的包管理器', async (t) => {
  const { root, context } = await fixture(t);
  const items = await packages(root, 'bun');
  await writeFile(path.join(root, 'aiman'), '# fixture', { mode: 0o700 });
  const manifest = await readFile(path.join(root, 'package.json'));
  for (const fail of ['bun', path.join(root, 'aiman')]) {
    const calls = [];
    const gate = createUpdateGate({ runner: async (command, args) => {
      calls.push({ command, args });
      return { ok: command !== fail, output: '执行未通过' };
    } });
    const checked = await gate.preflight(items, context);
    assert.equal(checked.ok, false);
    assert.ok(!checked.token && checked.checks.some((check) => !check.ok));
    await assert.rejects(gate.apply(items, { ...context, token: checked.token }), /凭据/);
    assert.ok(calls.every((c) => c.command === path.join(root, 'aiman') || (c.command === 'bun' && c.args.includes('--dry-run'))));
    assert.deepEqual(await readFile(path.join(root, 'package.json')), manifest);
  }
});

test('即使返回码成功，也必须读回指定目标版本。写入失败后停止剩余升级', async (t) => {
  const { root, context } = await fixture(t);
  const items = await packages(root);
  let attempts = 0;
  const gate = createUpdateGate({ runner: async (_, args) => {
    if (!args.includes('--dry-run')) attempts++;
    return { ok: true };
  } });
  const { token } = await gate.preflight(items, context);
  const { results } = await gate.apply(items, { ...context, token });
  assert.equal(attempts, 1);
  assert.equal(results[0].ok, false);
  assert.equal(results[1].skipped, true);
});

test('过期、切换项目、换版本、缺项、清单或锁变化都在首个写操作前拦截', async (t) => {
  const { root, context } = await fixture(t);
  const items = await packages(root);
  let clock = 1;
  const calls = [];
  const gate = createUpdateGate({ runner: fakeRunner(root, calls), now: () => clock, ttlMs: 5 });
  const approve = async () => {
    const result = await gate.preflight(items, context);
    assert.equal(result.ok, true, result.error);
    return { ...context, token: result.token };
  };
  const opts = await approve();
  clock += 5;
  await assert.rejects(gate.apply(items, opts), /过期/);
  await assert.rejects(gate.apply(items, { ...await approve(), projectPath: path.dirname(root) }), /项目/);
  await assert.rejects(gate.apply(items, { ...await approve(), profileDir: root }), /项目/);
  await assert.rejects(gate.apply(items.slice(0, 1), await approve()), /选择/);
  await assert.rejects(gate.apply([items[0], { ...items[1], latest: '9.0.1' }], await approve()), /版本/);
  for (const name of ['package.json', 'package-lock.json']) {
    const ready = await approve();
    const file = path.join(root, name);
    await writeFile(file, `${await readFile(file, 'utf8')}\n`);
    await assert.rejects(gate.apply(items, ready), /本地状态/);
  }
  assert.ok(calls.every(({ args }) => args.includes('--dry-run')));
});

test('远程、伪装成本地的仓库缓存、未确认项目与目录外符号链接绝不运行项目命令', async (t) => {
  const { root, context } = await fixture(t);
  const [item] = await packages(root);
  const calls = [];
  const gate = createUpdateGate({ runner: fakeRunner(root, calls) });
  for (const project of [null, { ...context.project, kind: 'remote' }, { ...context.project, confirmedAt: undefined }]) {
    assert.equal((await gate.preflight([item], { ...context, project })).ok, false);
  }
  const old = process.env.PROJECT_OPS_STATE_DIR;
  process.env.PROJECT_OPS_STATE_DIR = root;
  try {
    const cached = path.join(root, 'repos', 'sample');
    await mkdir(cached, { recursive: true });
    await packages(cached);
    const result = await gate.preflight([item], { ...context, projectPath: cached, project: { ...context.project, path: cached } });
    assert.match(result.error, /远程缓存/);
  } finally {
    if (old === undefined) delete process.env.PROJECT_OPS_STATE_DIR; else process.env.PROJECT_OPS_STATE_DIR = old;
  }
  await symlink(path.dirname(root), path.join(root, 'outside'), 'dir');
  for (const manifest of ['../package.json', '/package.json', 'outside/package.json', 'a\\..\\package.json']) {
    assert.equal((await gate.preflight([dep('app', 'prod', manifest)], context)).ok, false);
  }
  await symlink(path.join(root, 'package.json'), path.join(root, 'aiman'));
  assert.equal((await gate.preflight([item], context)).ok, false);
  assert.equal(calls.length, 0);
});

test('不受支持的生态、缺少锁、管理器冲突、非法名称和降级均拒绝', async (t) => {
  const { root, context } = await fixture(t);
  const calls = [];
  const gate = createUpdateGate({ runner: fakeRunner(root, calls) });
  await writeJson(path.join(root, 'package.json'), { dependencies: { app: '^1.0.0' } });
  const item = dep('app');
  assert.equal((await gate.preflight([item], context)).ok, false);
  await packages(root);
  for (const invalid of [dep('--bad'), dep('../bad'), { ...item, ecosystem: 'python' }, { ...item, latest: '0.1.0' }, { ...item, depType: 'dev' }]) {
    assert.equal((await gate.preflight([invalid], context)).ok, false);
  }
  await writeFile(path.join(root, 'pnpm-lock.yaml'), '');
  assert.equal((await gate.preflight([item], context)).ok, false);
  assert.equal((await gate.preflight([item, item], context)).ok, false);
  assert.equal((await gate.preflight([], context)).ok, false);
  assert.equal(calls.length, 0);
});

test('Cargo 明确选中原始版本，先预演再精确更新并核对本地锁文件', async (t) => {
  const { root, context } = await fixture(t);
  const items = [dep('serde', 'dev', 'Cargo.toml', 'cargo')];
  await writeFile(path.join(root, 'Cargo.toml'), '[dev-dependencies]\nserde = "^1.0.0"\n');
  await writeFile(path.join(root, 'Cargo.lock'), '[[package]]\nname = "serde"\nversion = "1.0.0"\nsource = "registry+https://github.com/rust-lang/crates.io-index"\n');
  const calls = [];
  const gate = createUpdateGate({ runner: fakeRunner(root, calls) });
  const { token } = await gate.preflight(items, context);
  const { results } = await gate.apply(items, { ...context, token });
  assert.equal(results[0].ok, true, results[0].output);
  assert.deepEqual(calls[0].args, ['update', 'serde@1.0.0', '--precise', '1.0.1', '--manifest-path', 'Cargo.toml', '--dry-run']);
  assert.deepEqual(calls[1].args, calls[0].args.slice(0, -1));
});

const plugin = {
  id: 'plugin:dsh-sample', source: 'plugins', ecosystem: 'npm', name: 'dsh-sample', packageName: 'dsh-sample',
  current: '0.1.0', latest: '0.2.0',
};

function pluginFixture() {
  const installed = { name: plugin.name, installed: true, enabled: true, version: plugin.current, update: 'registry', source: 'dsh-sample@0.1.0' };
  const target = { version: plugin.latest, bundle: true };
  const registry = 'https://example.test';
  const calls = [];
  const manager = {
    async listBundles({ names }) { assert.deepEqual(names, [plugin.name]); return [installed]; },
    async listVersions(name) {
      calls.push(['check', name]);
      return { status: 'listed', installed: installed.version, registry, versions: [target] };
    },
    async updateBundle(...args) {
      calls.push(['update', ...args]);
      return { from: plugin.current, to: plugin.latest, step: 'install', result: { changed: true, version: plugin.latest, application: 'restart-required' } };
    },
  };
  return { manager, installed, target, registry, calls };
}

test('plugins 使用桌面版官方检查和升级，沿用检查的源，保留重启提示，不审批构建脚本', async () => {
  const { manager, registry, calls } = pluginFixture();
  const gate = createUpdateGate({ getPluginManager: () => manager, runner: () => assert.fail('插件不能调用命令行') });
  const checked = await gate.preflight([plugin]);
  assert.equal(checked.ok, true, checked.error);
  assert.deepEqual(calls, [['check', plugin.name]]);
  const { results } = await gate.apply([plugin], { token: checked.token });
  assert.deepEqual(calls[1], ['update', plugin.name, plugin.latest, { registry }]);
  assert.equal(results[0].ok, true);
  assert.match(results[0].output, /重启/);
});

test('插件服务缺失、不兼容或无可安装版本时拒绝，混合批中插件状态变化时不改第一项', async (t) => {
  const { manager, installed, target, calls } = pluginFixture();
  assert.equal((await createUpdateGate().preflight([plugin])).ok, false);
  const { root, context } = await fixture(t);
  const [depItem] = await packages(root);
  const runs = [];
  const gate = createUpdateGate({ getPluginManager: () => manager, runner: fakeRunner(root, runs) });
  target.incompatible = { runtimeVersion: '0.3.0-rc.1' };
  const batch = [depItem, plugin];
  const first = await gate.preflight(batch, context);
  assert.ok(!first.ok && !first.token);
  assert.match(first.error, /不兼容/);
  delete target.incompatible;
  target.bundle = false;
  assert.equal((await gate.preflight([plugin], context)).ok, false);
  target.bundle = true;
  const { token } = await gate.preflight(batch, context);
  installed.enabled = false;
  await assert.rejects(gate.apply(batch, { ...context, token }), /本地状态/);
  assert.ok(calls.every(([method]) => method === 'check'));
  assert.ok(runs.every(({ args }) => args.includes('--dry-run')));
});

test('官方更新拒绝脚本审批时返回失败和恢复状态，不向用户暴露原始日志', async () => {
  const { manager } = pluginFixture();
  manager.updateBundle = async () => ({
    from: plugin.current, to: plugin.latest, step: 'install',
    result: { application: 'failed', pendingBuilds: ['demo'], error: { code: 'operation-error', diagnostic: 'private-output' } },
    restore: { application: 'applied' },
  });
  const gate = createUpdateGate({ getPluginManager: () => manager });
  const { token } = await gate.preflight([plugin]);
  const { results } = await gate.apply([plugin], { token });
  assert.equal(results[0].ok, false);
  assert.match(results[0].output, /审批.*恢复/);
  assert.doesNotMatch(results[0].output, /private-output/);
});

const skillText = (body) => `---\nname: sample\ndescription: 示例技能\n---\n${body}\n`;
const lockHash = (text) => digest(`SKILL.md\0${Buffer.byteLength(text)}\0${text}`);

async function skillFixture(t) {
  const { root, context } = await fixture(t);
  const dir = path.join(root, '.agents', 'skills', 'sample');
  const file = path.join(dir, 'SKILL.md');
  const lock = path.join(root, 'skills-lock.json');
  const old = skillText('本地原文');
  const next = skillText('新版本');
  await mkdir(dir, { recursive: true });
  await writeFile(file, old);
  const entry = { source: 'example/skills', sourceType: 'github', skillPath: 'skills/sample/SKILL.md', computedHash: lockHash(old), installMode: 'copy' };
  const save = (meta) => writeJson(lock, { version: 2, skills: { sample: meta } });
  await save(entry);
  t.mock.method(globalThis, 'fetch', async (url) => {
    assert.equal(url, 'https://raw.githubusercontent.com/example/skills/HEAD/skills/sample/SKILL.md');
    return { ok: true, text: async () => next };
  });
  const [item] = await collectSkillUpdates(root);
  return { context, root, dir, file, lock, old, next, item, entry, save };
}

test('单文件 Skill 校验检查 v2 锁文件，确认后写入、备份并读回更新的哈希', async (t) => {
  const { context, dir, file, lock, old, next, item } = await skillFixture(t);
  const gate = createUpdateGate({ runner: () => assert.fail('不应运行 Skill 内容') });
  assert.equal(item.currentHash, digest(old));
  assert.equal(item.latestHash, digest(next));
  const result = await gate.preflight([item], context);
  assert.equal(result.ok, true, result.error);
  assert.equal(await readFile(file, 'utf8'), old);
  const { results } = await gate.apply([item], { ...context, token: result.token });
  assert.equal(results[0].ok, true, results[0].output);
  assert.equal(await readFile(file, 'utf8'), next);
  assert.equal((await readJson(lock)).skills.sample.computedHash, lockHash(next));
  const backup = (await readdir(path.dirname(dir))).find((s) => s.endsWith('.bak'));
  assert.equal(await readFile(path.join(path.dirname(dir), backup), 'utf8'), old);
});

test('Skill 来源路径穿越、空哈希、篡改和本地编辑均禁止自动覆盖', async (t) => {
  const { root, context, item, next, file, dir, save, entry } = await skillFixture(t);
  const gate = createUpdateGate();
  for (const bad of [{ ...item, name: '../sample' }, { ...item, rawUrl: 'https://example.test' }, { ...item, newContent: next + '!' }]) {
    assert.equal((await gate.preflight([bad], context)).ok, false);
  }
  await save({ ...entry, skillPath: '../other/SKILL.md' });
  assert.deepEqual(await collectSkillUpdates(root), []);
  await save({ ...entry, computedHash: '' });
  assert.match((await gate.preflight([item], context)).error, /安装时的哈希/);
  await save(entry);
  const { token } = await gate.preflight([item], context);
  await writeFile(file, '本地修改');
  await assert.rejects(gate.apply([item], { ...context, token }), /本地 Skill 已变化/);
  const [changed] = await collectSkillUpdates(root);
  assert.match((await gate.preflight([changed], context)).error, /本地改动/);
  assert.deepEqual(await readdir(path.dirname(dir)), ['sample']);
  assert.equal(await readFile(file, 'utf8'), '本地修改');
});

test('Skill 采集排除符号链接，完整发布说明保留 6000 字后的内容和原文链接', async (t) => {
  const { root } = await fixture(t);
  const dir = path.join(root, '.agents', 'skills', 'sample');
  await mkdir(dir, { recursive: true });
  const lock = path.join(root, 'skills-lock.json');
  await writeJson(lock, { version: 2, skills: { sample: { source: 'example/skills', sourceType: 'github', skillPath: 'skills/sample/SKILL.md' } } });
  await symlink(lock, path.join(dir, 'SKILL.md'));
  const body = '正文'.repeat(4000) + '最后一句';
  const fetch = t.mock.method(globalThis, 'fetch', async () => ({ ok: true, json: async () => [{ tag_name: 'v2.0.0', body }] }));
  assert.deepEqual(await collectSkillUpdates(root), []);
  assert.equal(fetch.mock.callCount(), 0);
  const notes = await releaseNotesFor({ owner: 'example', repo: 'demo', url: 'https://github.com/example/demo' }, '2.0.0');
  assert.equal(notes.body, body);
  assert.equal(notes.url, 'https://github.com/example/demo/releases/tag/v2.0.0');
});

test('更新列表排除类型定义、待核验、声明范围和倒退版本', async (t) => {
  const base = { ecosystem: 'npm', manifest: 'package.json', installed: '1.0.0', latest: '1.0.1' };
  const variants = [
    { name: '@types/node' }, { name: 'typed', risk: 'types' }, { name: 'unknown', risk: 'unknown' },
    { name: 'mismatch', rangeMatched: false }, { name: 'range', installed: '^1.0.0' }, { name: 'error', latestError: 'failed' },
    { name: 'same', latest: '1.0.0' }, { name: 'older', latest: '0.9.0' }, { name: 'beta', installed: '1.0.0-rc.10', latest: '1.0.0-rc.9' },
    { name: 'valid' },
  ];
  const fetch = t.mock.method(globalThis, 'fetch', async () => ({ ok: false, status: 404 }));
  const items = await collectDependencyUpdates({ components: variants.map((entry) => ({ ...base, ...entry })) });
  assert.deepEqual(items.map((item) => item.name), ['valid']);
  assert.equal(fetch.mock.callCount(), 1);
});

test('插件已装版本只读本机 package.json，缺失、同名别包与倒退版本不进入候选', async (t) => {
  const { root } = await fixture(t);
  await writeJson(path.join(root, 'package.json'), { dependencies: { 'dsh-missing': '^0.1.0', 'dsh-local': '0.1.0', 'dsh-other': '0.1.0', 'dsh-beta': '0.1.0' } });
  for (const [key, name, version] of [['dsh-local', 'dsh-local', '3.0.0'], ['dsh-other', 'different', '0.1.0'], ['dsh-beta', 'dsh-beta', '1.0.0-rc.9']]) {
    const dir = path.join(root, 'node_modules', key);
    await mkdir(dir, { recursive: true });
    await writeJson(path.join(dir, 'package.json'), { name, version });
  }
  const fetch = t.mock.method(globalThis, 'fetch', async () => ({ ok: true, json: async () => ({ 'dist-tags': { latest: '1.0.0-rc.10' } }) }));
  const items = await collectPluginUpdates(root);
  assert.deepEqual(items.map((item) => [item.name, item.current, item.latest]), [['dsh-beta', '1.0.0-rc.9', '1.0.0-rc.10']]);
  assert.equal(fetch.mock.callCount(), 2);
});
