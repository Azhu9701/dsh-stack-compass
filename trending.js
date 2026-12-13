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
    const weekMatch = article.match(/([\d,]+)\s*stars this week/);
    const starsMatch = article.match(/\/stargazers"[\s\S]{0,4000}?<\/svg>\s*([\d,]+)\s*<\/a>/);
    const forksMatch = article.match(/\/forks"[\s\S]{0,4000}?<\/svg>\s*([\d,]+)\s*<\/a>/);
    items.push({
      repo,
      url: 'https://github.com/' + repo,
      description: descMatch ? stripTags(descMatch[1]) : null,
      language: langMatch ? langMatch[1].trim() : null,
      stars: starsMatch ? toNumber(starsMatch[1]) : null,
      forks: forksMatch ? toNumber(forksMatch[1]) : null,
      starsToday: todayMatch ? toNumber(todayMatch[1]) : weekMatch ? toNumber(weekMatch[1]) : null,
      growthUnit: weekMatch && !todayMatch ? 'week' : todayMatch ? 'day' : null,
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
// ---------- 周视图（since=weekly）与 bonfy 归档 ----------

export function isoWeekKey(now) {
  const date = now ? new Date(now) : new Date();
  const target = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNum = target.getUTCDay() || 7;
  target.setUTCDate(target.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(target.getUTCFullYear(), 0, 1));
  const week = Math.ceil((((target - yearStart) / DAY_MS) + 1) / 7);
  return `${target.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

export async function listWeeklyKeys(limit = 12) {
  try {
    const names = await readdir(trendingDir());
    return names
      .filter((name) => /^weekly-\d{4}-W\d{2}\.json$/.test(name))
      .map((name) => name.replace(/^weekly-/, '').replace(/\.json$/, ''))
      .sort()
      .reverse()
      .slice(0, limit);
  } catch {
    return [];
  }
}

export async function getWeeklyTrending(options) {
  const opts = options || {};
  const key = isoWeekKey();
  const existing = await readSnapshot(`weekly-${key}`);
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);

  if (existing && !opts.force && Date.parse(existing.fetchedAt || 0) >= todayStart.getTime()) {
    return { ...existing, cached: true };
  }
  if (existing && opts.force && Date.now() - Date.parse(existing.fetchedAt || 0) < 10 * 60 * 1000) {
    return { ...existing, cached: true, note: '10 分钟内已刷新过' };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  let items;
  let source;
  try {
    const res = await fetch('https://github.com/trending?since=weekly', {
      signal: controller.signal,
      headers: { 'user-agent': UA, accept: 'text/html' },
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    items = parseTrendingHtml(await res.text());
    source = 'github.com/trending（本周）';
    if (!items.length) throw new Error('页面结构解析不出条目');
  } finally {
    clearTimeout(timer);
  }

  const keys = await listWeeklyKeys(6);
  const previousKey = keys.find((k) => k < key);
  const previous = previousKey ? await readSnapshot(`weekly-${previousKey}`) : null;
  const withBadges = computeBadges(items, previous);
  const snapshot = {
    date: key,
    period: 'weekly',
    fetchedAt: new Date().toISOString(),
    source,
    previousDate: previous ? previous.date : null,
    items: withBadges,
  };
  await mkdir(trendingDir(), { recursive: true });
  await writeFile(path.join(trendingDir(), `weekly-${key}.json`), JSON.stringify(snapshot, null, 2), 'utf8');
  return { ...snapshot, cached: false };
}

// bonfy/github-trending：每日 markdown 归档（无 star 数据）
export function parseBonfyMarkdown(text) {
  const items = [];
  let language = null;
  let rank = 0;
  for (const rawLine of String(text).split('\n')) {
    const line = rawLine.trim();
    const header = line.match(/^####\s+(.+)$/);
    if (header) {
      language = header[1].trim();
      continue;
    }
    const entry = line.match(/^\*\s*\[([^\]]+)\]\((https:\/\/github\.com\/[^)]+)\):?(.*)$/);
    if (!entry) continue;
    const urlPath = entry[2].replace(/^https:\/\/github\.com\//, '').replace(/\?.*$/, '');
    const segments = urlPath.split('/');
    if (segments.length < 2) continue;
    const repo = segments[0] + '/' + segments[1];
    rank += 1;
    items.push({
      repo,
      url: 'https://github.com/' + repo,
      description: stripTags(entry[3]).trim() || null,
      language: language === 'all' || !language ? null : language,
      stars: null,
      forks: null,
      starsToday: null,
      rank,
    });
  }
  return items;
}

async function bonfyFile(dateKey) {
  return path.join(trendingDir(), `bonfy-${dateKey}.json`);
}

export async function listBonfyDates(limit = 30) {
  try {
    const names = await readdir(trendingDir());
    return names
      .filter((name) => /^bonfy-\d{4}-\d{2}-\d{2}\.json$/.test(name))
      .map((name) => name.replace(/^bonfy-/, '').replace(/\.json$/, ''))
      .sort()
      .reverse()
      .slice(0, limit);
  } catch {
    return [];
  }
}

async function fetchBonfyText(dateKey) {
  const url = 'https://raw.githubusercontent.com/bonfy/github-trending/master/' + dateKey + '.md';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { 'user-agent': UA, accept: 'text/plain' },
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

// 只在未指定日期时回退，不能把别的期数标成用户所选日期。
export async function getBonfyArchive(options) {
  const opts = options || {};
  if (opts.date && !/^\d{4}-\d{2}-\d{2}$/.test(opts.date)) throw new Error('无效的归档日期');
  const requested = opts.date && /^\d{4}-\d{2}-\d{2}$/.test(opts.date) ? opts.date : todayKey(Date.now() - DAY_MS);
  if (!opts.force) {
    const cached = await readFile(await bonfyFile(requested), 'utf8').catch(() => null);
    if (cached) {
      try {
        return { ...JSON.parse(cached), cached: true };
      } catch {
        /* 缓存坏了就重新抓 */
      }
    }
  }
  const dateKey = requested;
  let text = null;
  let resolvedDate = null;
  const tried = [];

  for (let offset = 0; offset < (opts.date ? 1 : 10); offset += 1) {
    const candidate = todayKey(Date.parse(dateKey + 'T00:00:00') - offset * DAY_MS);
    tried.push(candidate);
    try { text = await fetchBonfyText(candidate); }
    catch (error) {
      if (!opts.date && error.message === 'HTTP 404') continue;
      throw error;
    }
    if (parseBonfyMarkdown(text).length > 0) {
      resolvedDate = candidate;
      break;
    }
  }
  if (!resolvedDate) throw new Error('归档没有可用数据（' + tried.join('、') + '）');

  const cachedPath = await bonfyFile(resolvedDate);

  const keys = await listBonfyDates(10);
  const previousDate = keys.find((k) => k < resolvedDate) || null;
  const previous = previousDate ? await readSnapshot(`bonfy-${previousDate}`) : null;
  const items = computeBadges(parseBonfyMarkdown(text), previous);
  const snapshot = {
    date: resolvedDate,
    period: 'archive',
    fetchedAt: new Date().toISOString(),
    source: 'bonfy/github-trending 归档（md，无 star 数据）',
    previousDate: previous ? previous.date : null,
    items,
  };
  await mkdir(trendingDir(), { recursive: true });
  await writeFile(cachedPath, JSON.stringify(snapshot, null, 2), 'utf8');
  return { ...snapshot, cached: false };
}

// 页面和 AI 推荐共用同一份快照，历史期数缺失时明确报错。
export async function trendingIssue(period, date = '', force = false) {
  if (period === 'archive') return getBonfyArchive({ date, force });
  const weekly = period === 'weekly';
  if (!date || (force && date === (weekly ? isoWeekKey() : todayKey()))) {
    return weekly ? getWeeklyTrending({ force }) : getTrending({ force });
  }
  const format = weekly ? /^\d{4}-W\d{2}$/ : /^\d{4}-\d{2}-\d{2}$/;
  if (!format.test(date)) throw new Error('无效的榜单期数');
  const data = await readSnapshot((weekly ? 'weekly-' : '') + date);
  if (!data || data.date !== date) throw new Error('没有 ' + date + ' 的快照');
  return { ...data, cached: true };
}

// ---------- 归档期数目录：从 bonfy 仓库文件树读全部日期（约 3500 期） ----------

const ARCHIVE_TREE_URL = 'https://api.github.com/repos/bonfy/github-trending/git/trees/master?recursive=1';
const ARCHIVE_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
let archiveDatesCache = null;

function archiveCacheFile() {
  return path.join(trendingDir(), 'archive-dates.json');
}

export function archiveDatesFromTree(payload) {
  const tree = payload && Array.isArray(payload.tree) ? payload.tree : [];
  const dates = new Set();
  for (const entry of tree) {
    const file = entry && typeof entry.path === 'string' ? entry.path : '';
    const match = file.match(/(\d{4}-\d{2}-\d{2})\.md$/);
    if (match) dates.add(match[1]);
  }
  return Array.from(dates).sort().reverse();
}

export async function listArchiveDates(options) {
  const opts = options || {};
  const now = Date.now();
  if (!opts.force && archiveDatesCache && now - archiveDatesCache.at < ARCHIVE_CACHE_TTL_MS) {
    return { ...archiveDatesCache.value, cached: true };
  }
  if (!opts.force) {
    try {
      const raw = JSON.parse(await readFile(await archiveCacheFile(), 'utf8'));
      if (raw && Array.isArray(raw.dates) && raw.dates.length && now - Date.parse(raw.fetchedAt || 0) < ARCHIVE_CACHE_TTL_MS) {
        archiveDatesCache = { at: now, value: { dates: raw.dates, source: raw.source || 'bonfy/github-trending', error: null } };
        return { ...archiveDatesCache.value, cached: true };
      }
    } catch {
      /* 没有缓存文件 */
    }
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    let payload;
    try {
      const res = await fetch(ARCHIVE_TREE_URL, {
        signal: controller.signal,
        headers: { 'user-agent': UA, accept: 'application/vnd.github+json' },
      });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      payload = await res.json();
    } finally {
      clearTimeout(timer);
    }
    const dates = archiveDatesFromTree(payload);
    if (!dates.length) throw new Error('文件树里没有解析到日期');
    const value = { dates, source: 'bonfy/github-trending 文件树', error: null };
    archiveDatesCache = { at: now, value };
    await mkdir(trendingDir(), { recursive: true });
    await writeFile(await archiveCacheFile(), JSON.stringify({ fetchedAt: new Date().toISOString(), source: value.source, dates }, null, 2), 'utf8');
    return { ...value, cached: false };
  } catch (error) {
    const local = await listBonfyDates(400);
    const message = error instanceof Error ? error.message : String(error);
    return { dates: local, source: '本地已缓存的期数（接口取目录失败）', error: message, cached: false };
  }
}
