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
  assert.ok(html.includes('/project-ops/ai-interpret'), '手机端应能请求单组件 AI 解读');
  assert.ok(html.includes('/project-ops/ai-overview'), '手机端应能请求现状总览');
  assert.ok(html.includes("data-period=\"archive\""), '手机端应支持归档周期');
  assert.ok(html.includes('/project-ops/workspaces'), '手机端应能列出可切换项目');
  assert.ok(html.includes('/project-ops/project/prepare') && html.includes('/project-ops/project/confirm'), '手机端切换项目要走校验+确认');
  assert.ok(html.includes('复制链接'), '热榜条目应能查看并复制仓库地址');
  assert.ok(html.includes('href="' + "' + esc(item.url"), '热榜仓库名应是真实外链，交给 App 内置浏览器打开');
  assert.ok(!/https?:\/\//.test(html.replace(/https:\/\/github\.com/g, '')), '页面里不应有外部资源链接');
  assert.ok(html.includes('dsh-theme-'), '应使用 App 注入的主题变量');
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
