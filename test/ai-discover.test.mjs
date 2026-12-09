import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { probeEcosystem, loadUserAdapters, saveUserAdapter, removeUserAdapter } from '../ai-discover.js';
import { scanRoots } from '../scanner.js';
import { resolveStackConfig } from '../stack-config.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const customFixture = path.join(here, '..', 'fixtures', 'custom-eco');

function fakeCtx(payload) {
  return {
    get(name) {
      if (name === 'llm') {
        return {
          listProviders: async () => [{ id: 'p', name: 'P' }],
          listModels: async () => [{ id: 'm' }],
          resolveModelInfo: async () => ({ reasoning: { efforts: [] } }),
          stream: async function* () {
            yield { type: 'text-delta', text: JSON.stringify(payload) };
            yield { type: 'finish', reason: { kind: 'ok' } };
          },
        };
      }
      return undefined;
    },
  };
}

const proposal = {
  id: 'dart',
  label: 'Dart / Flutter',
  manifests: ['pubspec.yaml'],
  upstream: 'none',
  rules: [{ pattern: '^\\s{2}([a-z_]+):\\s*([0-9][\\d.]*)', nameGroup: 1, versionGroup: 2, sectionStart: '^dependencies:$', sectionEnd: '^\\w' }],
};

test('probeEcosystem 校验 AI 提案并 dry-run 出依赖', async () => {
  const result = await probeEcosystem(fakeCtx(proposal), {}, customFixture);
  assert.equal(result.adapter.id, 'dart');
  assert.ok(result.total >= 1, '应至少 dry-run 出一条依赖，实际 ' + JSON.stringify(result.matched));
  assert.ok(result.matched[0].deps.some((d) => d.name === 'http' && d.version === '1.2.0'));
  assert.ok(result.files.includes('pubspec.yaml'));
});

test('probeEcosystem 对提取不到依赖的规则重试后报错', async () => {
  const bad = { ...proposal, rules: [{ pattern: '^NOTHING_HERE_(\\w+)$', nameGroup: 1 }] };
  await assert.rejects(() => probeEcosystem(fakeCtx(bad), {}, customFixture), /提取不到依赖/);
});

test('适配器保存/读取/删除，并参与扫描', async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), 'po-adapters-'));
  process.env.PROJECT_OPS_STATE_DIR = tmp;
  try {
    await saveUserAdapter(proposal);
    const list = await loadUserAdapters();
    assert.equal(list.length, 1);
    assert.equal(list[0].id, 'dart');
    const raw = JSON.parse(await readFile(path.join(tmp, 'adapters.json'), 'utf8'));
    assert.equal(raw.adapters[0].id, 'dart');

    const stack = resolveStackConfig({ ecosystems: ['dart'], adapters: { custom: list } });
    const report = await scanRoots({ roots: [customFixture], offline: true, stack });
    assert.ok(report.components.some((c) => c.ecosystem === 'dart' && c.name === 'http' && c.installed === '1.2.0'));

    await removeUserAdapter('dart');
    assert.equal((await loadUserAdapters()).length, 0);
  } finally {
    delete process.env.PROJECT_OPS_STATE_DIR;
    await rm(tmp, { recursive: true, force: true });
  }
});
