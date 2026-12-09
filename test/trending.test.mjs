import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseTrendingHtml, computeBadges } from '../trending.js';

const here = path.dirname(fileURLToPath(import.meta.url));

test('trending 页面解析：仓库、描述、语言、star、今日新增', () => {
  const html = readFileSync(path.join(here, '..', 'fixtures', 'trending-sample.html'), 'utf8');
  const items = parseTrendingHtml(html);
  assert.equal(items.length, 2);
  assert.equal(items[0].repo, 'acme/alpha');
  assert.equal(items[0].description, 'Demo agent framework');
  assert.equal(items[0].language, 'TypeScript');
  assert.equal(items[0].stars, 12345);
  assert.equal(items[0].forks, 234);
  assert.equal(items[0].starsToday, 890);
  assert.equal(items[1].description, null, '没有描述的仓库应标 null 而不是猜');
});

test('computeBadges：新上榜与排名变化', () => {
  const today = [
    { repo: 'a', rank: 1 },
    { repo: 'b', rank: 2 },
    { repo: 'c', rank: 3 },
  ];
  const yesterday = { items: [{ repo: 'b', rank: 1 }, { repo: 'c', rank: 3 }] };
  const items = computeBadges(today, yesterday);
  assert.equal(items[0].isNew, true);
  assert.equal(items[0].rankChange, null);
  assert.equal(items[1].isNew, false);
  assert.equal(items[1].rankChange, -1);
  assert.equal(items[2].rankChange, 0);
});

test('bonfy 归档 markdown 解析：语言区块、仓库、描述', async () => {
  const { parseBonfyMarkdown } = await import('../trending.js');
  const md = readFileSync(path.join(here, '..', 'fixtures', 'bonfy-sample.md'), 'utf8');
  const items = parseBonfyMarkdown(md);
  assert.equal(items.length, 4);
  assert.equal(items[0].repo, 'acme/agent-kit');
  assert.equal(items[0].language, 'python');
  assert.equal(items[0].description, 'Agent toolkit for coding assistants.');
  assert.equal(items[0].stars, null, '归档没有 star 数据，应保持 null 而不是 0');
  assert.equal(items.find((i) => i.repo === 'delta/mono').language, null, 'all 区块不写语言');
});

test('isoWeekKey 按 ISO 周计算', async () => {
  const { isoWeekKey } = await import('../trending.js');
  assert.equal(isoWeekKey(new Date('2026-01-01T10:00:00')), '2026-W01');
  assert.equal(isoWeekKey(new Date('2026-12-10T10:00:00')), '2026-W50');
});

test('归档期数目录：从仓库文件树提取全部日期并倒序', async () => {
  const { archiveDatesFromTree } = await import('../trending.js');
  const payload = { tree: [
    { path: '2015/2015-08-18.md' },
    { path: '2015/2015-08-19.md' },
    { path: '2026-12-09.md' },
    { path: '2026-12-08.md' },
    { path: 'README.md' },
    { path: 'template/README.md' },
  ] };
  const dates = archiveDatesFromTree(payload);
  assert.deepEqual(dates, ['2026-12-09', '2026-12-08', '2015-08-19', '2015-08-18']);
  assert.deepEqual(archiveDatesFromTree({}), []);
});
