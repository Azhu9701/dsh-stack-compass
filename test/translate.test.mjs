import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { translateItems } from '../translate.js';

function fakeCtx(behavior) {
  let calls = 0;
  return {
    calls: () => calls,
    get(name) {
      if (name !== 'translator') return undefined;
      return {
        maxTextChars: 4000,
        resolve: (spec) => ({ ...spec }),
        translate: async (spec) => {
          calls += 1;
          if (behavior === 'fail-one' && spec.text.includes('bad')) throw new Error('boom');
          return '译:' + spec.text;
        },
      };
    },
  };
}

test('translateItems 翻译简介并写缓存，二次调用不再请求', async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), 'po-tr-'));
  process.env.PROJECT_OPS_STATE_DIR = tmp;
  try {
    const ctx = fakeCtx('ok');
    const items = [
      { repo: 'a/one', description: 'Agent toolkit' },
      { repo: 'b/two', description: 'Data pipeline' },
      { repo: 'c/three', description: '' },
    ];
    const first = await translateItems(ctx, items);
    assert.equal(first.available, true);
    assert.equal(first.translated, 2);
    assert.equal(first.items[0].descriptionZh, '译:Agent toolkit');
    assert.equal(first.items[1].descriptionZh, '译:Data pipeline');
    assert.equal(first.items[2].descriptionZh, undefined);
    assert.equal(ctx.calls(), 2);
    const cache = JSON.parse(await readFile(path.join(tmp, 'translations.json'), 'utf8'));
    assert.equal(Object.keys(cache.entries).length, 2, '缓存应有两条');

    const second = await translateItems(ctx, items);
    assert.equal(second.translated, 0);
    assert.equal(ctx.calls(), 2, '命中缓存后不应再调用翻译');
    assert.equal(second.items[0].descriptionZh, '译:Agent toolkit');
  } finally {
    delete process.env.PROJECT_OPS_STATE_DIR;
    await rm(tmp, { recursive: true, force: true });
  }
});

test('没有翻译服务时原样返回并标 available=false', async () => {
  const ctx = { get: () => undefined };
  const items = [{ repo: 'a/one', description: 'Agent toolkit' }];
  const result = await translateItems(ctx, items);
  assert.equal(result.available, false);
  assert.equal(result.items[0].descriptionZh, undefined);
  assert.equal(result.items[0].description, 'Agent toolkit');
});

test('单条翻译失败不影响其他条目，也不覆盖原文', async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), 'po-tr-'));
  process.env.PROJECT_OPS_STATE_DIR = tmp;
  try {
    const ctx = fakeCtx('fail-one');
    const items = [
      { repo: 'a/one', description: 'good one' },
      { repo: 'b/two', description: 'bad one' },
    ];
    const result = await translateItems(ctx, items);
    assert.equal(result.errors, 1);
    assert.equal(result.items[0].descriptionZh, '译:good one');
    assert.equal(result.items[1].descriptionZh, undefined);
    assert.equal(result.items[1].description, 'bad one');
  } finally {
    delete process.env.PROJECT_OPS_STATE_DIR;
    await rm(tmp, { recursive: true, force: true });
  }
});
