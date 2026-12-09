import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import { mkdtemp, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import {
  clearState,
  confirmProject,
  parseRepoUrl,
  prepareProject,
  readState,
} from '../project.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const fixture = path.join(here, '..', 'fixtures', 'sample-repo');

test('parseRepoUrl 接受公开 https 仓库并归一化', () => {
  assert.equal(parseRepoUrl('https://github.com/owner/repo').url, 'https://github.com/owner/repo');
  assert.equal(parseRepoUrl('https://github.com/owner/repo.git').repo, 'repo');
  assert.equal(parseRepoUrl('https://gitee.com/owner/仓库名').slug, 'gitee.com/owner/仓库名');
});

test('parseRepoUrl 拒绝 ssh / file / 带凭据 / 未知站点 / 缺 owner', () => {
  assert.throws(() => parseRepoUrl('git@github.com:owner/repo.git'), /只支持 https/);
  assert.throws(() => parseRepoUrl('file:///tmp/repo'), /只支持 https/);
  assert.throws(() => parseRepoUrl('https://user:pass@github.com/owner/repo'), /账号密码/);
  assert.throws(() => parseRepoUrl('https://example.com/owner/repo'), /暂不支持/);
  assert.throws(() => parseRepoUrl('https://github.com/owner'), /owner\/repo/);
});

test('prepareProject 校验本地目录并给出清单概览', async () => {
  const preview = await prepareProject({ kind: 'local', value: fixture });
  assert.equal(preview.kind, 'local');
  assert.equal(preview.name, 'sample-repo');
  assert.equal(preview.detected, true);
  assert.ok(preview.projects.npm.includes('.'));
  assert.ok(preview.projects.cargo.includes('sub-api'));
  assert.deepEqual(preview.projects.compose, ['docker-compose.yml']);
});

test('prepareProject 拒绝相对路径、不存在的目录和文件路径', async () => {
  const { writeFile, rm } = await import('node:fs/promises');
  const os = await import('node:os');
  const tmpFile = path.join(await (await import('node:fs/promises')).mkdtemp(path.join(os.tmpdir(), 'po-file-')), 'h3.c');
  await writeFile(tmpFile, 'int main(void) { return 0; }');
  try {
    await assert.rejects(() => prepareProject({ kind: 'local', value: 'relative/path' }), /绝对路径/);
    await assert.rejects(() => prepareProject({ kind: 'local', value: '/tmp/definitely-not-here-12345' }), /目录不存在/);
    await assert.rejects(() => prepareProject({ kind: 'local', value: tmpFile }), /这是一个文件，不是目录/);
  } finally {
    await rm(path.dirname(tmpFile), { recursive: true, force: true });
  }
});

test('prepareProject 在远程模式下先拒绝非法地址，不触发克隆', async () => {
  await assert.rejects(() => prepareProject({ kind: 'remote', value: 'ssh://git@github.com/o/r' }), /只支持 https/);
});

test('confirmProject 写入状态、clearState 清除，远程路径必须在缓存目录内', async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), 'project-ops-state-'));
  process.env.PROJECT_OPS_STATE_DIR = tmp;
  try {
    const saved = await confirmProject({ kind: 'local', path: fixture });
    assert.equal(saved.path, fixture);
    assert.ok(saved.confirmedAt);
    const state = await readState();
    assert.equal(state.project.path, fixture);
    const raw = JSON.parse(await readFile(path.join(tmp, 'state.json'), 'utf8'));
    assert.equal(raw.project.name, 'sample-repo');

    await assert.rejects(() => confirmProject({ kind: 'remote', path: fixture }), /缓存目录/);

    await clearState();
    const cleared = await readState();
    assert.equal(cleared.project, null);
  } finally {
    delete process.env.PROJECT_OPS_STATE_DIR;
  }
});

test('browseDirectories 列出子目录并标记清单/跳过噪音目录', async () => {
  const { browseDirectories } = await import('../project.js');
  const listing = await browseDirectories(fixture, { roots: [fixture] });
  assert.equal(listing.path, fixture);
  const names = listing.entries.map((entry) => entry.name);
  assert.ok(names.includes('sub-api'), '应列出子目录');
  assert.ok(!names.includes('node_modules'), '不应列出 node_modules');
  const sub = listing.entries.find((entry) => entry.name === 'sub-api');
  assert.equal(sub.cargo, true);
  assert.ok(!sub.npm);
  assert.equal(listing.parent, path.dirname(fixture));
});

test('browseDirectories 拒绝相对路径与不存在的目录', async () => {
  const { browseDirectories } = await import('../project.js');
  await assert.rejects(() => browseDirectories('relative/dir'), /绝对路径/);
  await assert.rejects(() => browseDirectories('/tmp/nope-not-here-999'), /目录不存在/);
});

test('没有清单但识别到 Makefile：报错说明生态不支持，而不是笼统没找到', async () => {
  const markerDir = path.join(here, '..', 'fixtures', 'marker-only');
  await assert.rejects(
    () => prepareProject({ kind: 'local', value: markerDir }),
    (error) => {
      assert.match(error.message, /识别到项目标记：Makefile/);
      assert.match(error.message, /暂不支持|不支持版本比对/);
      assert.deepEqual(error.recognized, ['Makefile']);
      return true;
    },
  );
});

test('扫描深度内没有清单时，给出更深的 hint 目录', async () => {
  const { mkdtemp, mkdir, writeFile, rm } = await import('node:fs/promises');
  const os = await import('node:os');
  const tmp = await mkdtemp(path.join(os.tmpdir(), 'po-deep-'));
  const deep = path.join(tmp, 'a', 'b', 'c', 'project');
  await mkdir(deep, { recursive: true });
  await writeFile(path.join(deep, 'package.json'), '{"name":"deep"}');
  try {
    await assert.rejects(
      () => prepareProject({ kind: 'local', value: tmp }),
      (error) => {
        assert.ok(Array.isArray(error.hints), '应带 hints');
        assert.ok(error.hints.includes(path.join('a', 'b', 'c', 'project')), 'hints 应包含深层目录，实际：' + JSON.stringify(error.hints));
        return true;
      },
    );
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});
