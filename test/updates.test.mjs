import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { collectDependencyUpdates, collectPluginUpdates, collectSkillUpdates } from '../updates.js';

const realFetch = global.fetch;
function stub(routes) {
  global.fetch = async (url) => {
    const u = String(url);
    for (const [fragment, payload] of Object.entries(routes)) {
      if (u.includes(fragment)) {
        return { ok: true, status: 200, json: async () => payload, text: async () => String(payload) };
      }
    }
    return { ok: false, status: 404, json: async () => ({}), text: async () => '' };
  };
}

test('依赖更新：带上发布时间、仓库与 release 说明', async () => {
  stub({
    'registry.npmjs.org/react': {
      'dist-tags': { latest: '19.3.1' },
      time: { '19.3.1': '2026-10-14T16:47:15.290Z' },
      versions: { '19.3.1': { repository: { url: 'git+https://github.com/facebook/react.git' } } },
    },
    'api.github.com/repos/facebook/react/releases': [
      { tag_name: 'v19.3.1', name: '19.3.1', html_url: 'https://github.com/facebook/react/releases/tag/v19.3.1', body: '修复若干问题', published_at: '2026-10-14T17:00:00Z' },
    ],
  });
  try {
    const report = { components: [{ name: 'react', ecosystem: 'npm', service: 'web', manifest: 'web/package.json', installed: '19.2.1', latest: '19.3.1', score: 90, risk: 'high', gap: { label: '落后 1 个大版本', majorBehind: 1 } }] };
    const items = await collectDependencyUpdates(report);
    assert.equal(items.length, 1);
    assert.equal(items[0].publishedAt, '2026-10-14T16:47:15.290Z');
    assert.equal(items[0].important, true);
    assert.equal(items[0].repoUrl, 'https://github.com/facebook/react');
    assert.equal(items[0].notes.body, '修复若干问题');
  } finally {
    global.fetch = realFetch;
  }
});

test('依赖更新：没有仓库时说明留空并标记 missing', async () => {
  stub({ 'registry.npmjs.org/left-pad': { 'dist-tags': { latest: '1.3.0' }, time: {}, versions: { '1.3.0': {} } } });
  try {
    const report = { components: [{ name: 'left-pad', ecosystem: 'npm', service: 'web', manifest: 'package.json', installed: '1.2.0', latest: '1.3.0', score: 20, risk: 'low', gap: { label: '仅补丁' } }] };
    const items = await collectDependencyUpdates(report);
    assert.equal(items[0].notes, null);
  } finally {
    global.fetch = realFetch;
  }
});

test('插件更新：对比本地安装版本与 npm 最新版', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'upd-profile-'));
  await mkdir(path.join(dir, 'node_modules', 'dsh-demo'), { recursive: true });
  await writeFile(path.join(dir, 'package.json'), JSON.stringify({ dependencies: { 'dsh-demo': '0.1.0', '@local/linked': 'link:/tmp/x' } }));
  await writeFile(path.join(dir, 'node_modules', 'dsh-demo', 'package.json'), JSON.stringify({ name: 'dsh-demo', version: '0.1.0' }));
  stub({ 'registry.npmjs.org/dsh-demo': { 'dist-tags': { latest: '0.2.0' }, time: { '0.2.0': '2026-12-01T00:00:00.000Z' }, versions: { '0.2.0': {} } } });
  try {
    const items = await collectPluginUpdates(dir);
    assert.equal(items.length, 1, 'link: 依赖要跳过');
    assert.equal(items[0].name, 'dsh-demo');
    assert.equal(items[0].current, '0.1.0');
    assert.equal(items[0].latest, '0.2.0');
  } finally {
    global.fetch = realFetch;
    await rm(dir, { recursive: true, force: true });
  }
});

test('Skill 更新：来源哈希与本地不一致时才提示', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'upd-skill-'));
  const skills = path.join(dir, 'skills');
  await mkdir(path.join(skills, 'demo'), { recursive: true });
  await writeFile(path.join(skills, 'demo', 'SKILL.md'), '# old');
  await writeFile(path.join(dir, 'skills-lock.json'), JSON.stringify({ version: 2, skills: { demo: { source: 'acme/skills', sourceType: 'github', skillPath: 'skills/demo/SKILL.md' } } }));
  stub({ 'raw.githubusercontent.com/acme/skills': '# new' });
  const oldEnv = process.env.DSH_SKILLS_DIR;
  process.env.DSH_SKILLS_DIR = skills;
  try {
    const items = await collectSkillUpdates(dir);
    assert.equal(items.length, 1);
    assert.equal(items[0].source, 'skills');
    assert.notEqual(items[0].current, items[0].latest);
    assert.equal(items[0].newContent, '# new');
  } finally {
    if (oldEnv === undefined) delete process.env.DSH_SKILLS_DIR; else process.env.DSH_SKILLS_DIR = oldEnv;
    global.fetch = realFetch;
    await rm(dir, { recursive: true, force: true });
  }
});
