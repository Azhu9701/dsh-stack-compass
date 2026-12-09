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
