import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_STACK_CONFIG, resolveStackConfig } from '../stack-config.js';
import { scanRoots } from '../scanner.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const fixture = path.join(here, '..', 'fixtures', 'sample-repo');

test('resolveStackConfig 深层合并，数组与标量覆盖', () => {
  const stack = resolveStackConfig({
    ecosystems: ['cargo'],
    infra: { enabled: false },
    toolchains: { bun: false },
    scan: { depth: 1 },
  });
  assert.deepEqual(stack.ecosystems, ['cargo']);
  assert.equal(stack.infra.enabled, false);
  assert.equal(stack.infra.products.redis, 'redis', '未覆盖的映射应保留默认');
  assert.equal(stack.toolchains.bun, false);
  assert.equal(stack.toolchains.node, true);
  assert.equal(stack.scan.depth, 1);
  assert.ok(stack.scan.skipDirs.includes('node_modules'));
});

test('resolveStackConfig 支持 JSON 字符串（环境变量）并拒绝坏 JSON', () => {
  const stack = resolveStackConfig('{"infra":{"enabled":false}}');
  assert.equal(stack.infra.enabled, false);
  assert.throws(() => resolveStackConfig('{not json'), /不是合法 JSON/);
  assert.throws(() => resolveStackConfig('[1,2]'), /JSON 对象/);
});

test('关闭生态后扫描结果里不再出现该生态组件', async () => {
  const stack = resolveStackConfig({ ecosystems: ['cargo'], infra: { enabled: false }, toolchains: { bun: false, node: false, nvmrc: false, rust: false } });
  const report = await scanRoots({ roots: [fixture], offline: true, stack });
  const eco = new Set(report.components.map((c) => c.ecosystem));
  assert.deepEqual([...eco], ['cargo']);
  assert.ok(report.components.some((c) => c.name === 'serde'));
  assert.ok(!report.components.some((c) => c.name === 'react'), 'npm 组件应被跳过');
});

test('默认配置扫描包含 npm / cargo / 镜像 / 工具链四类', async () => {
  const report = await scanRoots({ roots: [fixture], offline: true, stack: resolveStackConfig() });
  const eco = new Set(report.components.map((c) => c.ecosystem));
  for (const kind of ['npm', 'cargo', 'infra', 'toolchain']) assert.ok(eco.has(kind), '缺少 ' + kind);
  assert.ok(DEFAULT_STACK_CONFIG.infra.products.postgres === 'postgresql');
});

test('自定义 compose 文件名也能识别', async () => {
  const stack = resolveStackConfig({ infra: { composeFiles: ['compose.custom.yml'] } });
  const report = await scanRoots({ roots: [fixture], offline: true, stack });
  assert.ok(!report.components.some((c) => c.ecosystem === 'infra'), 'fixture 里没有 compose.custom.yml');
});
