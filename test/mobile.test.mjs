import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');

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

test('手机扩展：单个 index.html、无外链、读取本插件路由', async () => {
  const html = await readFile(path.join(root, 'extensions', 'stack-compass', 'index.html'), 'utf8');
  assert.ok(html.includes('/project-ops/stack-report'));
  assert.ok(html.includes('/project-ops/trending'));
  assert.ok(!/https?:\/\//.test(html.replace(/https:\/\/github\.com/g, '')), '页面里不应有外部资源链接');
  assert.ok(html.includes('dsh-theme-'), '应使用 App 注入的主题变量');
});
