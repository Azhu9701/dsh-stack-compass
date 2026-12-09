// 复用 DSH 官方翻译服务（@deepseek-ai/dsh-experimental-translator，ctx.translator）
// 把热门榜的英文简介翻成中文。没有启用翻译服务时原样返回，不影响主流程。
//
// 复用点：
// - 服务接口：resolve({ text, targetLanguage, provider? }) → translate(spec, signal)
// - 匿名 Bing / Google 端点，无需登录或密钥；单次上限 translator.maxTextChars
// - 结果按原文哈希落本地缓存，重复打开榜单不会重复请求

import { createHash } from 'node:crypto';
import path from 'node:path';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { stateDir } from './project.js';

const CACHE_FILE = 'translations.json';
const MAX_CACHE_ENTRIES = 5000;
const CONCURRENCY = 3;
const TRANSLATE_TIMEOUT_MS = 15_000;

function cachePath() {
  return path.join(stateDir(), CACHE_FILE);
}

async function loadCache() {
  try {
    const parsed = JSON.parse(await readFile(cachePath(), 'utf8'));
    return parsed && typeof parsed === 'object' && parsed.entries && typeof parsed.entries === 'object'
      ? parsed.entries
      : {};
  } catch {
    return {};
  }
}

async function saveCache(entries) {
  const keys = Object.keys(entries);
  const trimmed = keys.length > MAX_CACHE_ENTRIES
    ? Object.fromEntries(keys.slice(keys.length - MAX_CACHE_ENTRIES).map((key) => [key, entries[key]]))
    : entries;
  await mkdir(stateDir(), { recursive: true });
  await writeFile(cachePath(), JSON.stringify({ entries: trimmed }, null, 2), 'utf8');
}

function keyOf(text) {
  return createHash('sha256').update(text).digest('hex').slice(0, 24);
}

function translatorOf(ctx) {
  if (!ctx || typeof ctx.get !== 'function') return null;
  const translator = ctx.get('translator');
  if (!translator || typeof translator.resolve !== 'function' || typeof translator.translate !== 'function') return null;
  return translator;
}

async function pool(items, limit, worker) {
  let cursor = 0;
  const runners = new Array(Math.min(limit, items.length)).fill(0).map(async () => {
    for (;;) {
      const index = cursor;
      cursor += 1;
      if (index >= items.length) return;
      await worker(items[index]);
    }
  });
  await Promise.all(runners);
}

// 返回新的 items（追加 descriptionZh），以及翻译状态，供界面如实标注。
export async function translateItems(ctx, items, options) {
  const opts = options || {};
  const translator = translatorOf(ctx);
  const list = Array.isArray(items) ? items.map((item) => ({ ...item })) : [];
  if (!translator) return { items: list, available: false, translated: 0, errors: 0 };
  if (!list.length) return { items: list, available: true, translated: 0, errors: 0 };

  const targetLanguage = typeof opts.targetLanguage === 'string' && opts.targetLanguage ? opts.targetLanguage : 'zh';
  const cache = await loadCache();
  let translated = 0;
  let errors = 0;
  let dirty = false;

  const pending = list.filter((item) => typeof item.description === 'string' && item.description.trim() !== '');
  await pool(pending, CONCURRENCY, async (item) => {
    const text = item.description.trim();
    const key = keyOf(text);
    if (typeof cache[key] === 'string' && cache[key]) {
      item.descriptionZh = cache[key];
      return;
    }
    try {
      const signal = AbortSignal.timeout(TRANSLATE_TIMEOUT_MS);
      const spec = await translator.resolve({ text, targetLanguage });
      const result = await translator.translate(spec, signal);
      const value = typeof result === 'string' ? result.trim() : '';
      if (!value) throw new Error('翻译返回空文本');
      item.descriptionZh = value;
      cache[key] = value;
      dirty = true;
      translated += 1;
    } catch {
      errors += 1;
    }
  });

  if (dirty) {
    try {
      await saveCache(cache);
    } catch {
      /* 缓存写失败不影响本次展示 */
    }
  }
  return { items: list, available: true, translated, errors };
}