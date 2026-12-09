import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  findUsageEvidence,
  gapOf,
  parseCargoToml,
  parseVersion,
  satisfies,
  scanRoots,
  stripTrailingCommas,
} from '../scanner.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const fixture = path.join(here, '..', 'fixtures', 'sample-repo');

test('parseVersion 接受三段式、两段式与 v 前缀', () => {
  assert.deepEqual(parseVersion('19.3.1').major, 19);
  assert.deepEqual(parseVersion('v1.0').minor, 0);
  assert.equal(parseVersion('nightly-2026-12-08'), null);
});

test('satisfies 处理 npm 与 cargo 的语义差异', () => {
  assert.equal(satisfies('^19.2.0', '19.2.1', 'npm'), true);
  assert.equal(satisfies('^19.2.0', '20.0.0', 'npm'), false);
  assert.equal(satisfies('0.24', '0.24.9', 'cargo'), true);
  assert.equal(satisfies('0.24', '0.25.0', 'cargo'), false);
  assert.equal(satisfies('^1.2.3', '1.9.9', 'npm'), true);
  assert.equal(satisfies('workspace:*', '1.0.0', 'npm'), false);
});

test('stripTrailingCommas 能读 JSONC 锁文件', () => {
  const raw = '{ "a": 1, "b": [1, 2,], }';
  assert.deepEqual(JSON.parse(stripTrailingCommas(raw)), { a: 1, b: [1, 2] });
});

test('parseCargoToml 只读依赖段，不把 [[bin]] 的 name 当依赖', () => {
  const toml = [
    '[package]',
    'name = "demo"',
    '',
    '[dependencies]',
    'axum = { version = "0.8", features = ["macros"] }',
    'serde = "1"',
    '',
    '[dev-dependencies]',
    'proptest = "1"',
    '',
    '[[bin]]',
    'name = "tool"',
    'path = "src/main.rs"',
  ].join('\n');
  const deps = parseCargoToml(toml);
  assert.deepEqual(deps.map((d) => d.name).sort(), ['axum', 'proptest', 'serde']);
  assert.equal(deps.find((d) => d.name === 'proptest').depType, 'dev');
});

test('gapOf 分级与分数边界', () => {
  assert.equal(gapOf('1.2.3', '1.2.3').kind, 'none');
  assert.equal(gapOf('1.2.3', '1.2.5').kind, 'patch');
  assert.equal(gapOf('1.2.3', '1.4.0').kind, 'minor');
  assert.equal(gapOf('1.2.3', '2.0.0').kind, 'major');
  assert.equal(gapOf('0.11.22', '1.0.8').kind, 'breaking');
  assert.ok(gapOf('1.2.3', '2.0.0').score >= 80);
  assert.ok(gapOf('1.2.3', '1.2.5').score <= 33);
  assert.equal(gapOf('1.2.3', '1.2.3').score, 0);
  assert.equal(gapOf(null, '1.0.0').kind, 'unknown');
});

test('离线扫描 fixture：锁文件版本、依赖类型、引用数、工具链', async () => {
  const report = await scanRoots({ roots: [fixture], offline: true });
  const byName = new Map();
  for (const c of report.components) {
    if (!byName.has(c.name)) byName.set(c.name, []);
    byName.get(c.name).push(c);
  }

  const react = byName.get('react')[0];
  assert.equal(react.installed, '19.2.1', '当前版本应取锁文件解析值，而不是 package.json 的 ^19.2.0');
  assert.match(react.lockfile, /bun\.lock/);
  assert.equal(react.rangeMatched, true);

  const vitest = byName.get('vitest')[0];
  assert.equal(vitest.depType, 'dev');
  assert.equal(vitest.installed, '3.2.4');

  const leftPad = byName.get('left-pad')[0];
  assert.equal(leftPad.dependents, 1, 'vitest 依赖 left-pad，应计 1 个引用');

  const serde = byName.get('serde')[0];
  assert.equal(serde.ecosystem, 'cargo');
  assert.equal(serde.installed, '1.0.210');

  const scraper = byName.get('scraper')[0];
  assert.equal(scraper.installed, '0.24.0');

  const postgres = byName.get('postgres')[0];
  assert.equal(postgres.ecosystem, 'infra');
  assert.equal(postgres.installed, '19.0-alpine');

  const bun = byName.get('bun')[0];
  assert.equal(bun.ecosystem, 'toolchain');
  assert.equal(bun.installed, '1.3.14');

  assert.equal(report.summary.total, report.components.length);
  assert.ok(report.components.every((c) => c.risk === 'unknown'), '离线模式没有上游数据，应全部标待核验');
  assert.equal(report.errors.length, 0);
});
test('用途证据：优先业务源码，测试文件排后', async () => {
  const npm = await findUsageEvidence({ root: fixture, projectDir: '.', name: 'react', ecosystem: 'npm' });
  assert.ok(npm.hits.length >= 1, 'react 应在 fixture 源码里找到引用');
  assert.ok(npm.hits.every((hit) => !/tests?\//.test(hit.file)), '有业务源码命中时不应只给测试文件');
  assert.match(npm.hits[0].line, /import/);

  const cargo = await findUsageEvidence({ root: fixture, projectDir: 'sub-api', name: 'serde', ecosystem: 'cargo' });
  assert.ok(cargo.hits.length >= 1);
  assert.match(cargo.hits[0].line, /use serde::/);

  const none = await findUsageEvidence({ root: fixture, projectDir: '.', name: 'never-imported', ecosystem: 'npm' });
  assert.deepEqual(none.hits, []);
});

test('overviewFacts 汇总服务分布与最高分组件', async () => {
  const { overviewFacts } = await import('../ai.js');
  const report = await scanRoots({ roots: [fixture], offline: true });
  const facts = overviewFacts({ ...report, project: { name: 'sample-repo', path: fixture } });
  assert.equal(facts.summary.total, report.summary.total);
  assert.equal(facts.project.name, 'sample-repo');
  assert.ok(facts.byService['sample-repo'].total >= 1);
  assert.ok(facts.topComponents.length <= 15);
  assert.ok(facts.topComponents.every((item) => typeof item.name === 'string'));
});

test('声明式适配器：go / python / c 从清单提取依赖', async () => {
  const polyglot = path.join(here, '..', 'fixtures', 'polyglot');
  const report = await scanRoots({ roots: [polyglot], offline: true });
  const byEco = (eco) => report.components.filter((c) => c.ecosystem === eco);
  const go = byEco('go');
  assert.ok(go.some((c) => c.name === 'github.com/gin-gonic/gin' && c.installed === '1.9.1'), 'go.mod require 应解析出 gin@1.9.1');
  const py = byEco('python');
  assert.ok(py.some((c) => c.name === 'flask' && c.installed === '3.0.1'), 'requirements.txt 应解析出 flask');
  const c = byEco('c');
  assert.ok(c.some((x) => x.name === 'OpenSSL' && x.installed === '3.0'), 'CMakeLists find_package 应解析出 OpenSSL 3.0');
  assert.ok(c.every((x) => x.risk === 'unknown'), 'c 没有公开上游源，应标待核验');
});

test('关闭适配器生态后不再产出 go/python/c 组件', async () => {
  const { resolveStackConfig } = await import('../stack-config.js');
  const polyglot = path.join(here, '..', 'fixtures', 'polyglot');
  const stack = resolveStackConfig({ ecosystems: ['npm'] });
  const report = await scanRoots({ roots: [polyglot], offline: true, stack });
  assert.equal(report.components.length, 0);
});

test('上游源必须覆盖所有适配器的 upstream 取值', async () => {
  const { LATEST_SOURCES } = await import('../scanner.js');
  const { BUILTIN_ADAPTERS } = await import('../adapters.js');
  for (const adapter of BUILTIN_ADAPTERS) {
    if (adapter.upstream === 'none') continue;
    assert.equal(typeof LATEST_SOURCES[adapter.upstream], 'function', '缺少上游源：' + adapter.upstream + '（生态 ' + adapter.id + '）');
  }
  for (const key of ['npm', 'cargo', 'pypi', 'goproxy', 'endoflife']) {
    assert.equal(typeof LATEST_SOURCES[key], 'function', '缺少 ' + key);
  }
});
