// GitHub 热门榜数据源：每天最多抓一次，按日存快照，支持回看与排名变化。
//
// 数据来源：github.com/trending 页面（无需 token）。解析失败时退回 GitHub 搜索 API
// （created:>N天 按 star 排序），两次都失败就报错，不拿旧数据冒充今天。
//
// 存储：~/.dsh/project-ops/trending/<YYYY-MM-DD>.json
// 只读网络，不执行任何仓库内容。

import path from 'node:path';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { stateDir } from './project.js';

const FETCH_TIMEOUT_MS = 20_000;
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const DAY_MS = 24 * 60 * 60 * 1000;

export function trendingDir() {
  return path.join(stateDir(), 'trending');
}

export function todayKey(now) {
  const date = now ? new Date(now) : new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function snapshotFile(dateKey) {
  return path.join(trendingDir(), dateKey + '.json');
}

function toNumber(text) {
  if (typeof text !== 'string') return null;
  const value = Number(text.replace(/,/g, '').trim());
  return Number.isFinite(value) ? value : null;
}

function stripTags(text) {
  return String(text || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

export function parseTrendingHtml(html) {
  const items = [];
  const articles = String(html).match(/<article[^>]*Box-row[^>]*>[\s\S]*?<\/article>/g) || [];
  for (const article of articles) {
    const repoMatch = article.match(/<h2[^>]*>[\s\S]*?href="\/([\w.-]+\/[\w.-]+)"/);
    if (!repoMatch) continue;
    const repo = repoMatch[1];
    const descMatch = article.match(/<p class="col-9[^"]*">\s*([\s\S]*?)\s*<\/p>/);
    const langMatch = article.match(/itemprop="programmingLanguage">([^<]+)</);
    const todayMatch = article.match(/([\d,]+)\s*stars today/);
    const starsMatch = article.match(/\/stargazers"[\s\S]{0,4000}?<\/svg>\s*([\d,]+)\s*<\/a>/);
    const forksMatch = article.match(/\/forks"[\s\S]{0,4000}?<\/svg>\s*([\d,]+)\s*<\/a>/);
    items.push({
      repo,
      url: 'https://github.com/' + repo,
      description: descMatch ? stripTags(descMatch[1]) : null,
      language: langMatch ? langMatch[1].trim() : null,
      stars: starsMatch ? toNumber(starsMatch[1]) : null,
      forks: forksMatch ? toNumber(forksMatch[1]) : null,
      starsToday: todayMatch ? toNumber(todayMatch[1]) : null,
    });
  }
  return items.map((item, index) => ({ ...item, rank: index + 1 }));
}

async function fetchJson(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { accept: 'application/json', 'user-agent': UA },
    });
    if (!res.ok) return { ok: false, status: res.status };
    return { ok: true, data: await res.json() };
  } catch (error) {
    return { ok: false, status: 0, error: error instanceof Error ? error.message : String(error) };
  } finally {
    clearTimeout(timer);
  }
}

async function fetchTrendingPage() {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch('https://github.com/trending?since=daily', {
      signal: controller.signal,
      headers: { 'user-agent': UA, accept: 'text/html' },
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const html = await res.text();
    const items = parseTrendingHtml(html);
    if (!items.length) throw new Error('页面结构解析不出条目');
    return { source: 'github.com/trending', items };
  } finally {
    clearTimeout(timer);
  }
}

async function fetchViaApi() {
  const since = new Date(Date.now() - 14 * DAY_MS).toISOString().slice(0, 10);
  const url = 'https://api.github.com/search/repositories?q=' + encodeURIComponent('created:>' + since + ' stars:>50')
    + '&sort=stars&order=desc&per_page=25';
  const res = await fetchJson(url);
  if (!res.ok || !res.data || !Array.isArray(res.data.items)) throw new Error('GitHub API 失败（HTTP ' + res.status + '）');
  const items = res.data.items.map((item, index) => ({
    repo: item.full_name,
    url: item.html_url,
    description: item.description || null,
    language: item.language || null,
    stars: typeof item.stargazers_count === 'number' ? item.stargazers_count : null,
    forks: typeof item.forks_count === 'number' ? item.forks_count : null,
    starsToday: null,
    rank: index + 1,
  }));
  return { source: 'GitHub 搜索 API（近 14 天新仓库按 star）', items };
}

export async function readSnapshot(dateKey) {
  try {
    return JSON.parse(await readFile(snapshotFile(dateKey), 'utf8'));
  } catch {
    return null;
  }
}

export async function listSnapshotDates(limit = 30) {
  try {
    const names = await readdir(trendingDir());
    return names
      .filter((name) => /^\d{4}-\d{2}-\d{2}\.json$/.test(name))
      .map((name) => name.replace(/\.json$/, ''))
      .sort()
      .reverse()
      .slice(0, limit);
  } catch {
    return [];
  }
}

// 只比"今天 vs 上一份快照"，不重新抓网络。
export function computeBadges(todayItems, previous) {
  const previousRank = new Map();
  for (const item of (previous && previous.items) || []) previousRank.set(item.repo, item.rank);
  return todayItems.map((item) => {
    const before = previousRank.get(item.repo);
    return {
      ...item,
      isNew: before === undefined,
      rankChange: before === undefined ? null : before - item.rank,
    };
  });
}

export async function getTrending(options) {
  const opts = options || {};
  const dateKey = todayKey();
  const existing = await readSnapshot(dateKey);

  if (existing && !opts.force) {
    return { ...existing, cached: true };
  }

  // 同一天重复强制刷新时，10 分钟内复用，避免连点打满请求。
  if (existing && opts.force && Date.now() - Date.parse(existing.fetchedAt || 0) < 10 * 60 * 1000) {
    return { ...existing, cached: true, note: '10 分钟内已刷新过' };
  }

  let result;
  let fallbackError = null;
  try {
    result = await fetchTrendingPage();
  } catch (error) {
    fallbackError = error instanceof Error ? error.message : String(error);
    result = await fetchViaApi();
  }

  const previous = await readSnapshot(previousDateKey());
  const items = computeBadges(result.items, previous);
  const snapshot = {
    date: dateKey,
    fetchedAt: new Date().toISOString(),
    source: result.source,
    fallbackFrom: fallbackError,
    previousDate: previous ? previous.date : null,
    items,
  };
  await mkdir(trendingDir(), { recursive: true });
  await writeFile(snapshotFile(dateKey), JSON.stringify(snapshot, null, 2), 'utf8');
  return { ...snapshot, cached: false };
}

function previousDateKey() {
  return todayKey(Date.now() - DAY_MS);
}

export async function getHistory(days) {
  const keys = await listSnapshotDates(Math.max(1, Math.min(30, Number(days) || 7)));
  const out = [];
  for (const key of keys) {
    const snapshot = await readSnapshot(key);
    if (snapshot) out.push({ date: snapshot.date, source: snapshot.source, count: (snapshot.items || []).length });
  }
  return out;
}