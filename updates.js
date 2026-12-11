// 更新中心：依赖上游 / DSH 插件 / Skill 三类更新源的统一采集。
//
// 事实来源：
// - 依赖与插件的最新版本：npm registry / crates.io / PyPI / Go proxy（与扫描同一套接口）
// - 发布时间：npm 全量文档的 time[version]、crates versions[].created_at、
//   PyPI releases[v][0].upload_time_iso_8601、Go proxy @v/<v>.info 的 Time
// - 变更说明：优先 GitHub Releases（按 tag 匹配），没有就从仓库 releases 页回退；
//   拿不到就明确空着，不编造。
//
// 只读采集，不在这里执行更新。

import path from 'node:path';
import os from 'node:os';
import { readFile } from 'node:fs/promises';

const TTL_MS = 6 * 60 * 60 * 1000;
const cache = new Map();
const NOTES_TTL_MS = 6 * 60 * 60 * 1000;
const MAX_DEPS = 40;
const MAX_NOTES = 12;

export const SOURCE_META = {
  deps: { label: '依赖上游' },
  plugins: { label: '插件市场' },
  skills: { label: 'Skill' },
};

async function fetchJson(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12_000);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { accept: 'application/json', 'user-agent': 'dsh-stack-compass/1.0' },
    });
    if (!res.ok) return { ok: false, status: res.status };
    return { ok: true, data: await res.json() };
  } catch (error) {
    return { ok: false, status: 0, error: error instanceof Error ? error.message : String(error) };
  } finally {
    clearTimeout(timer);
  }
}

async function cachedJson(key, url, ttl) {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < (ttl || TTL_MS)) return hit.value;
  const value = await fetchJson(url);
  cache.set(key, { at: Date.now(), value });
  return value;
}

function cleanRepoUrl(raw) {
  if (typeof raw !== 'string') return null;
  let url = raw.trim();
  url = url.replace(/^git\+/, '').replace(/^git@github\.com:/, 'https://github.com/').replace(/\.git$/, '');
  url = url.replace(/^ssh:\/\/git@github\.com\//, 'https://github.com/');
  const match = url.match(/^https?:\/\/github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)/);
  if (!match) return null;
  return { owner: match[1], repo: match[2], url: `https://github.com/${match[1]}/${match[2]}` };
}

function repoOfPackage(doc) {
  const repository = doc && doc.repository;
  if (typeof repository === 'string') return cleanRepoUrl(repository);
  if (repository && typeof repository.url === 'string') return cleanRepoUrl(repository.url);
  if (typeof doc.homepage === 'string') return cleanRepoUrl(doc.homepage);
  return null;
}

function trimBody(text, limit) {
  const value = String(text || '').replace(/\r/g, '').trim();
  return value.length > limit ? value.slice(0, limit) + '…' : value;
}

export async function releaseNotesFor(repo, version) {
  if (!repo) return null;
  const key = `notes:${repo.owner}/${repo.repo}@${version}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < NOTES_TTL_MS) return hit.value;

  const list = await cachedJson(key + ':list', `https://api.github.com/repos/${repo.owner}/${repo.repo}/releases?per_page=30`);
  let result = null;
  if (list.ok && Array.isArray(list.data)) {
    const wanted = [version, 'v' + version];
    const release = list.data.find((item) => item && (wanted.includes(item.tag_name) || String(item.tag_name || '').endsWith('/' + version)));
    if (release) {
      result = {
        url: release.html_url,
        title: release.name || release.tag_name,
        summary: trimBody(release.body, 240),
        body: trimBody(release.body, 6000),
        publishedAt: release.published_at || null,
        tags: Array.isArray(release.tag_name) ? release.tag_name : undefined,
      };
    }
  }
  if (!result) {
    result = {
      url: `${repo.url}/releases`,
      title: null,
      summary: null,
      body: null,
      publishedAt: null,
      missing: true,
    };
  }
  cache.set(key, { at: Date.now(), value: result });
  return result;
}

async function latestNpm(name) {
  const doc = await cachedJson(`npm:${name}`, `https://registry.npmjs.org/${name.replace('/', '%2F')}`);
  if (!doc.ok || !doc.data) return null;
  const latest = (doc.data['dist-tags'] || {}).latest;
  if (!latest) return null;
  const info = (doc.data.versions || {})[latest] || {};
  return {
    latest,
    publishedAt: (doc.data.time || {})[latest] || null,
    repo: repoOfPackage(doc.data) || repoOfPackage(info),
    homepage: (doc.data.homepage || info.homepage) || null,
  };
}

async function latestCargo(name) {
  const crate = await cachedJson(`cargo:${name}`, `https://crates.io/api/v1/crates/${encodeURIComponent(name)}`);
  if (!crate.ok || !crate.data || !crate.data.crate) return null;
  const info = crate.data.crate;
  const latest = info.max_stable_version || info.max_version;
  const versions = await cachedJson(`cargo:v:${name}`, `https://crates.io/api/v1/crates/${encodeURIComponent(name)}/versions`);
  const match = versions.ok && Array.isArray(versions.data.versions)
    ? versions.data.versions.find((item) => item.num === latest)
    : null;
  return {
    latest,
    publishedAt: match ? match.created_at : null,
    repo: cleanRepoUrl(info.repository) || null,
    homepage: info.homepage || null,
  };
}

async function latestPypi(name) {
  const res = await cachedJson(`pypi:${name}`, `https://pypi.org/pypi/${encodeURIComponent(name)}/json`);
  if (!res.ok || !res.data || !res.data.info) return null;
  const version = res.data.info.version;
  const files = (res.data.releases || {})[version] || [];
  const urls = res.data.info.project_urls || {};
  const repoCandidate = urls.Source || urls.Repository || urls['Source Code'] || res.data.info.home_page || null;
  return {
    latest: version,
    publishedAt: files.length ? files[0].upload_time_iso_8601 : null,
    repo: cleanRepoUrl(repoCandidate) || cleanRepoUrl(res.data.info.project_url) || null,
    homepage: repoCandidate,
  };
}

async function latestGo(name) {
  const res = await cachedJson(`go:${name}`, `https://proxy.golang.org/${name.toLowerCase()}/@latest`);
  if (!res.ok || !res.data || !res.data.Version) return null;
  return {
    latest: String(res.data.Version).replace(/^v/, ''),
    publishedAt: res.data.Time || null,
    repo: cleanRepoUrl('https://' + name),
    homepage: null,
  };
}

export async function latestFor(ecosystem, name) {
  if (ecosystem === 'npm') return latestNpm(name);
  if (ecosystem === 'cargo') return latestCargo(name);
  if (ecosystem === 'python') return latestPypi(name);
  if (ecosystem === 'go') return latestGo(name);
  return null;
}

function isImportant(component) {
  if (!component) return false;
  if (component.eol) return true;
  if (component.risk === 'high') return true;
  const gap = component.gap || {};
  return (gap.majorBehind || 0) > 0;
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

export async function collectDependencyUpdates(report, options) {
  const opts = options || {};
  const components = Array.isArray(report && report.components) ? report.components : [];
  const candidates = components
    .filter((c) => c.installed && c.latest && c.installed !== c.latest && ['npm', 'cargo', 'python', 'go'].includes(c.ecosystem))
    .sort((a, b) => (b.score || 0) - (a.score || 0))
    .slice(0, MAX_DEPS);

  const items = [];
  await pool(candidates, 4, async (component) => {
    let info = null;
    try {
      info = component.latest === undefined ? null : await latestFor(component.ecosystem, component.name);
    } catch {
      info = null;
    }
    items.push({
      id: `dep:${component.ecosystem}:${component.name}:${component.manifest}`,
      source: 'deps',
      ecosystem: component.ecosystem,
      name: component.name,
      service: component.service,
      manifest: component.manifest,
      current: component.installed,
      latest: component.latest,
      publishedAt: info ? info.publishedAt : null,
      repoUrl: info && info.repo ? info.repo.url : null,
      important: isImportant(component),
      summary: component.gap ? component.gap.label : null,
      notes: null,
    });
  });

  // 只给风险最高的一小批抓 release notes，避免打满 GitHub 限流。
  const noteTargets = items
    .slice()
    .sort((a, b) => Number(b.important) - Number(a.important))
    .slice(0, MAX_NOTES);
  await pool(noteTargets, 3, async (item) => {
    if (!item.repoUrl) return;
    try {
      item.notes = await releaseNotesFor(cleanRepoUrl(item.repoUrl), item.latest);
    } catch {
      item.notes = null;
    }
  });

  return items.sort((a, b) => Number(b.important) - Number(a.important) || String(b.publishedAt || '').localeCompare(String(a.publishedAt || '')));
}

export async function collectPluginUpdates(profileDir) {
  const dir = profileDir || process.env.DSH_PROFILE_DIR || path.join(os.homedir(), '.dsh', 'profiles', 'desktop');
  let manifest;
  try {
    manifest = JSON.parse(await readFile(path.join(dir, 'package.json'), 'utf8'));
  } catch {
    return [];
  }
  const deps = Object.entries(manifest.dependencies || {}).filter(([, spec]) => !String(spec).startsWith('link:'));
  const items = [];
  await pool(deps, 4, async ([name, spec]) => {
    let installed = null;
    try {
      const pkg = JSON.parse(await readFile(path.join(dir, 'node_modules', ...name.split('/'), 'package.json'), 'utf8'));
      installed = pkg.version;
    } catch {
      installed = String(spec).replace(/^[^0-9]*/, '') || null;
    }
    if (!installed) return;
    const info = await latestNpm(name).catch(() => null);
    if (!info || !info.latest || info.latest === installed) return;
    items.push({
      id: `plugin:${name}`,
      source: 'plugins',
      ecosystem: 'npm',
      name,
      packageName: name,
      current: installed,
      latest: info.latest,
      publishedAt: info.publishedAt,
      repoUrl: info.repo ? info.repo.url : null,
      important: false,
      summary: null,
      notes: null,
    });
  });
  await pool(items.slice(0, MAX_NOTES), 3, async (item) => {
    if (!item.repoUrl) return;
    item.notes = await releaseNotesFor(cleanRepoUrl(item.repoUrl), item.latest).catch(() => null);
  });
  return items.sort((a, b) => String(b.publishedAt || '').localeCompare(String(a.publishedAt || '')));
}

async function readSkillLock(projectPath) {
  const candidates = [
    projectPath ? path.join(projectPath, 'skills-lock.json') : null,
    path.join(os.homedir(), '.dsh', 'skills-lock.json'),
  ].filter(Boolean);
  for (const file of candidates) {
    try {
      const parsed = JSON.parse(await readFile(file, 'utf8'));
      if (parsed && parsed.skills && typeof parsed.skills === 'object') return { file, skills: parsed.skills };
    } catch {
      /* 试下一个 */
    }
  }
  return null;
}

async function hashOf(file) {
  try {
    const { createHash } = await import('node:crypto');
    const raw = await readFile(file);
    return createHash('sha256').update(raw).digest('hex');
  } catch {
    return null;
  }
}

function rawUrlFor(source, skillPath) {
  if (!source || !skillPath) return null;
  const match = String(source).match(/^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/);
  if (!match) return null;
  const encoded = skillPath.split('/').map(encodeURIComponent).join('/');
  return `https://raw.githubusercontent.com/${match[1]}/${match[2]}/HEAD/${encoded}`;
}

export async function collectSkillUpdates(projectPath) {
  const lock = await readSkillLock(projectPath);
  if (!lock) return [];
  const skillsRoot = process.env.DSH_SKILLS_DIR || path.join(os.homedir(), '.dsh', 'skills');
  const items = [];
  const entries = Object.entries(lock.skills).slice(0, 60);
  await pool(entries, 3, async ([name, meta]) => {
    if (!meta || typeof meta !== 'object') return;
    const url = rawUrlFor(meta.source, meta.skillPath);
    if (!url) return;
    const local = await hashOf(path.join(skillsRoot, name, 'SKILL.md'));
    if (!local) return;
    const remote = await fetch(url, { headers: { 'user-agent': 'dsh-stack-compass/1.0' } }).catch(() => null);
    if (!remote || !remote.ok) return;
    const text = await remote.text();
    const { createHash } = await import('node:crypto');
    const remoteHash = createHash('sha256').update(text).digest('hex');
    if (remoteHash === local) return;
    items.push({
      id: `skill:${name}`,
      source: 'skills',
      ecosystem: 'skill',
      name,
      current: local.slice(0, 8),
      latest: remoteHash.slice(0, 8),
      publishedAt: null,
      repoUrl: `https://github.com/${meta.source}`,
      important: false,
      summary: '来源文件哈希与本地不一致（' + (meta.source || '未知来源') + '）',
      notes: null,
      rawUrl: url,
      newContent: text,
    });
  });
  return items;
}

export async function collectUpdates(options) {
  const opts = options || {};
  const [deps, plugins, skills] = await Promise.all([
    collectDependencyUpdates(opts.report, opts),
    collectPluginUpdates(opts.profileDir),
    collectSkillUpdates(opts.projectPath),
  ]);
  const items = [...deps, ...plugins, ...skills];
  return {
    generatedAt: new Date().toISOString(),
    counts: {
      total: items.length,
      deps: deps.length,
      plugins: plugins.length,
      skills: skills.length,
      important: items.filter((item) => item.important).length,
    },
    items,
    boundaries: {
      notes: '变更说明优先取 GitHub Releases，仓库没有 release 或接口限流时为空，附仓库 releases 页链接。',
      skills: 'Skill 只追踪 skills-lock.json 里记录了 GitHub 来源的那些；其它来源无法判断版本。',
    },
  };
}
// ---------- 更新执行 ----------

import { execFile } from 'node:child_process';
import { mkdir, writeFile, copyFile } from 'node:fs/promises';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const NAME_PATTERN = /^[@A-Za-z0-9_.\-/]{1,120}$/;
const VERSION_PATTERN = /^[A-Za-z0-9_.+\-]{1,40}$/;

async function exists(file) {
  try {
    await (await import('node:fs/promises')).access(file);
    return true;
  } catch {
    return false;
  }
}

function tail(text, limit = 1200) {
  const value = String(text || '').trim();
  return value.length > limit ? '…' + value.slice(-limit) : value;
}

async function run(command, args, cwd, timeoutMs) {
  try {
    const { stdout, stderr } = await execFileAsync(command, args, {
      cwd,
      timeout: timeoutMs || 180_000,
      maxBuffer: 8 * 1024 * 1024,
      env: { ...process.env, CI: '1' },
    });
    return { ok: true, command: [command, ...args].join(' '), output: tail(stdout + '\n' + stderr) };
  } catch (error) {
    return {
      ok: false,
      command: [command, ...args].join(' '),
      output: tail((error && (error.stdout || '') + '\n' + (error.stderr || '')) || (error && error.message) || String(error)),
    };
  }
}

function commandFor(item, projectPath) {
  if (item.source === 'plugin') {
    if (!NAME_PATTERN.test(item.packageName || '')) return { error: '包名不合法' };
    return { command: 'dsh', args: ['plugin', 'add', `${item.packageName}@${item.latest}`, '--profile', process.env.DSH_PROFILE || 'desktop'], cwd: os.homedir() };
  }
  if (item.source === 'deps') {
    if (!NAME_PATTERN.test(item.name) || !VERSION_PATTERN.test(String(item.latest))) return { error: '名称或版本不合法' };
    const dir = path.join(projectPath, path.dirname(item.manifest || '.'));
    if (item.ecosystem === 'npm') {
      return { command: 'bun', args: ['add', `${item.name}@${item.latest}`], cwd: dir, fallback: { command: 'npm', args: ['install', `${item.name}@${item.latest}`, '--no-audit', '--no-fund'] } };
    }
    if (item.ecosystem === 'cargo') {
      return { command: 'cargo', args: ['update', '-p', item.name, '--precise', String(item.latest)], cwd: dir };
    }
    return { skip: '这个生态暂不自动改清单（Python/Go/C），请按下方命令手动执行' };
  }
  return { skip: '不支持的类型' };
}

export async function applyUpdates(items, options) {
  const opts = options || {};
  const projectPath = opts.projectPath || process.cwd();
  const results = [];
  for (const item of items) {
    if (item.source === 'skills') {
      try {
        const target = path.join(process.env.DSH_SKILLS_DIR || path.join(os.homedir(), '.dsh', 'skills'), item.name, 'SKILL.md');
        await copyFile(target, target + '.bak-' + Date.now());
        await writeFile(target, item.newContent || '', 'utf8');
        results.push({ id: item.id, ok: true, command: '写入 ' + target, output: '已更新，原文件已备份' });
      } catch (error) {
        results.push({ id: item.id, ok: false, command: '写入 SKILL.md', output: error instanceof Error ? error.message : String(error) });
      }
      continue;
    }
    const plan = commandFor(item, projectPath);
    if (plan.skip) { results.push({ id: item.id, ok: false, skipped: true, command: '', output: plan.skip }); continue; }
    if (plan.error) { results.push({ id: item.id, ok: false, command: '', output: plan.error }); continue; }
    let result = await run(plan.command, plan.args, plan.cwd);
    if (!result.ok && plan.fallback) {
      const second = await run(plan.fallback.command, plan.fallback.args, plan.cwd);
      result = { ...second, output: result.output + '\n--- 回退 ---\n' + second.output };
    }
    results.push({ id: item.id, ...result });
  }

  let verify = null;
  if (opts.verify) {
    const aiMan = path.join(projectPath, 'aiman');
    if (await exists(aiMan)) {
      verify = await run(aiMan, ['verify', '--fast'], projectPath, 600_000);
      verify = { ran: true, ok: verify.ok, output: verify.output };
    } else {
      verify = { ran: false, ok: null, output: '项目里没有 ./aiman，跳过校验' };
    }
  }
  return { results, verify };
}
