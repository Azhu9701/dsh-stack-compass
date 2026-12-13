// 更新中心：依赖上游 / DSH 插件 / Skill 三类更新源的统一采集。
//
// 事实来源：
// - 依赖与插件的最新版本：npm registry / crates.io / PyPI / Go proxy（与扫描同一套接口）
// - 发布时间：npm 全量文档的 time[version]、crates versions[].created_at、
//   PyPI releases[v][0].upload_time_iso_8601、Go proxy @v/<v>.info 的 Time
// - 变更说明：优先 GitHub Releases（按 tag 匹配），没有就从仓库 releases 页回退；
//   拿不到就明确空着，不编造。
//
// 采集只读。写入只经 createUpdateGate 的校验、确认两步。

import path from 'node:path';
import os from 'node:os';
import { execFile } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { constants } from 'node:fs';
import { access, copyFile, lstat, readFile, readdir, realpath, rename, unlink, writeFile } from 'node:fs/promises';
import { promisify } from 'node:util';
import { reposDir } from './project.js';
import { gapOf, parseCargoToml, stripTrailingCommas } from './scanner.js';

const TTL_MS = 6 * 60 * 60 * 1000;
const cache = new Map();
const NOTES_TTL_MS = 6 * 60 * 60 * 1000;
const MAX_NOTES = 12;
const versionPattern = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[a-z0-9-]+(?:\.[a-z0-9-]+)*)?(?:\+[a-z0-9-]+(?:\.[a-z0-9-]+)*)?$/i;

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

// 清单只显示一条可读摘要。详情保留完整发布正文与原链接。
export function releaseSummary(text) {
  const entities = { nbsp: ' ', amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', '#39': "'" };
  const lines = String(text || '').split(/\r?\n/).map(line => line
    .replace(/^\s*(?:#{1,6}|[-*+])\s+/, '')
    .replace(/!?\[([^\]]+)\]\(https?:\/\/[^)\s]*\)/g, '$1')
    .replace(/https?:\/\/github\.com\/[^\s/]+\/[^\s/]+\/(?:pull|issues)\/(\d+)/gi, '#$1')
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/&([a-z]+|#39);/gi, (s, name) => entities[name.toLowerCase()] || s)
    .replace(/<[^>]+>|\*\*|`/g, '').replace(/\s+/g, ' ').trim())
    .filter(line => line && !/^[^a-z\d]*(?:what['’]s changed|fixes|bug fixes|features|changes|changelog|release notes|更新日志|变更说明)\s*:?$/i.test(line));
  const summary = lines[0] || '';
  return summary.length > 128 ? summary.slice(0, 128).trimEnd() + '…' : summary;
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
        url: release.html_url || `${repo.url}/releases/tag/${encodeURIComponent(release.tag_name)}`,
        title: release.name || release.tag_name,
        summary: releaseSummary(release.body),
        body: String(release.body || '').trim(),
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

function newerVersion(current, target) {
  if (![current, target].every((v) => typeof v === 'string' && v.length < 128 && versionPattern.test(v))) return false;
  // 同一版本号下的预发布序号要按数值比较，例如 rc.10 高于 rc.9。
  const [a, b] = [current, target].map((v) => v.split('+')[0]);
  if (a.split('-')[0] === b.split('-')[0] && a.includes('-') && b.includes('-')) {
    const before = a.slice(a.indexOf('-') + 1).split('.');
    const after = b.slice(b.indexOf('-') + 1).split('.');
    for (let i = 0; i < Math.min(before.length, after.length); i++) {
      if (before[i] === after[i]) continue;
      const x = /^\d+$/.test(before[i]), y = /^\d+$/.test(after[i]);
      if (x !== y) return x;
      return x ? BigInt(after[i]) > BigInt(before[i]) : after[i] > before[i];
    }
    return after.length > before.length;
  }
  return gapOf(a, b).score > 0;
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

function dependencyId({ ecosystem, name, manifest, depType }) {
  return `dep:${ecosystem}:${name}:${manifest}:${depType || 'direct'}`;
}

export async function collectDependencyUpdates(report) {
  const components = Array.isArray(report && report.components) ? report.components : [];
  const candidates = components
    .filter((c) => ['npm', 'cargo', 'python', 'go'].includes(c.ecosystem) && !c.latestError &&
      !['types', 'unknown'].includes(c.risk) && !['types', 'unknown', 'none', 'pinned'].includes(c.gap?.kind) &&
      (c.ecosystem !== 'npm' || (validPackage(c.name) && !c.name.startsWith('@types/') && c.rangeMatched !== false)) &&
      newerVersion(c.installed, c.latest))
    .sort((a, b) => (b.score || 0) - (a.score || 0));

  const items = [];
  await pool(candidates, 4, async (component) => {
    let info = null;
    try {
      info = component.latest === undefined ? null : await latestFor(component.ecosystem, component.name);
    } catch {
      info = null;
    }
    items.push({
      id: dependencyId(component),
      source: 'deps',
      ecosystem: component.ecosystem,
      name: component.name,
      service: component.service,
      manifest: component.manifest,
      depType: component.depType,
      range: component.range,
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
  const deps = Object.entries(manifest.dependencies || {}).filter(([name, spec]) =>
    validPackage(name) && !name.startsWith('@types/') && !String(spec).startsWith('link:'));
  const items = [];
  await pool(deps, 4, async ([name]) => {
    let installed;
    try {
      const pkg = JSON.parse(await readFile(path.join(dir, 'node_modules', ...name.split('/'), 'package.json'), 'utf8'));
      if (pkg.name !== name) return;
      installed = pkg.version;
    } catch {
      return; // 声明的范围不能证明本机装过某个版本。
    }
    if (typeof installed !== 'string' || !versionPattern.test(installed)) return;
    const info = await latestNpm(name).catch(() => null);
    if (!newerVersion(installed, info?.latest)) return;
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
      important: Number(info.latest.split('.')[0]) > Number(installed.split('.')[0]),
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

const sha256 = (value) => createHash('sha256').update(value).digest('hex');
const dshHome = () => process.env.DSH_HOME || path.join(os.homedir(), '.dsh');
const validPackage = (name) => typeof name === 'string' && name.length <= 214 && /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/i.test(name);
const validSkill = (name) => typeof name === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name);
const inside = (root, target) => target === root || target.startsWith(root + path.sep);

async function info(file) {
  try { return await lstat(file); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}

// root 已规范化。用真实路径校验父目录，阻止中间目录链接和被替换的目标文件。
async function localFile(root, file) {
  const stat = await info(file);
  if (!stat?.isFile() || stat.nlink !== 1 || !inside(root, file) || await realpath(file) !== file) {
    throw new Error(`${path.basename(file)} 缺失或路径不安全，不能自动更新`);
  }
  return readFile(file);
}

async function readSkillLock(projectPath) {
  for (const project of projectPath ? [true, false] : [false]) {
    const base = project ? projectPath : dshHome();
    if (!await info(path.join(base, 'skills-lock.json'))) continue;
    const root = await realpath(base);
    const file = path.join(root, 'skills-lock.json');
    const raw = await localFile(root, file);
    const data = JSON.parse(raw);
    if (!data.skills || typeof data.skills !== 'object' || Array.isArray(data.skills)) throw new Error('Skill 锁文件格式无效');
    return { base, root, file, project, data, hash: sha256(raw) };
  }
  return null;
}

async function skillFile(lock, name) {
  if (!validSkill(name)) throw new Error('Skill 名称无效');
  const dirs = lock.project ? ['.dsh/skills', '.agents/skills'] : ['skills'];
  // 项目锁不得指向用户级 Skill。只接受同一根目录下的显式自定义目录。
  if (process.env.DSH_SKILLS_DIR) dirs.unshift(path.relative(lock.base, process.env.DSH_SKILLS_DIR));
  for (const dir of dirs) {
    const file = path.resolve(lock.root, dir, name, 'SKILL.md');
    if (inside(lock.root, file) && await info(file)) return { file, raw: await localFile(lock.root, file) };
  }
  throw new Error('在锁文件所属目录中找不到本地 Skill');
}

function rawUrlFor(source, skillPath) {
  if (typeof source !== 'string' || typeof skillPath !== 'string' || !/^[a-z0-9_-][a-z0-9_.-]*\/[a-z0-9_-][a-z0-9_.-]*$/i.test(source)) return null;
  if (path.posix.basename(skillPath) !== 'SKILL.md' || !skillPath.split('/').every((part) => /^[a-z0-9_-][a-z0-9_.-]*$/i.test(part))) return null;
  const encoded = skillPath.split('/').map(encodeURIComponent).join('/');
  return `https://raw.githubusercontent.com/${source}/HEAD/${encoded}`;
}

export async function collectSkillUpdates(projectPath) {
  const lock = await readSkillLock(projectPath).catch(() => null);
  if (!lock) return [];
  const items = [];
  const entries = Object.entries(lock.data.skills);
  await pool(entries, 3, async ([name, meta]) => {
    if (!validSkill(name) || meta?.sourceType !== 'github') return;
    const url = rawUrlFor(meta.source, meta.skillPath);
    if (!url) return;
    const current = await skillFile(lock, name).catch(() => null);
    if (!current) return;
    const local = sha256(current.raw);
    const remote = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(12_000), headers: { 'user-agent': 'dsh-stack-compass/1.0' } }).catch(() => null);
    if (!remote?.ok) return;
    const text = await remote.text().catch(() => null);
    if (typeof text !== 'string') return;
    const remoteHash = sha256(text);
    if (remoteHash === local) return;
    items.push({
      id: `skill:${name}`,
      source: 'skills',
      ecosystem: 'skill',
      name,
      current: local.slice(0, 8),
      latest: remoteHash.slice(0, 8),
      currentHash: local,
      latestHash: remoteHash,
      scope: lock.project ? 'project' : 'user',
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
  if (opts.force) cache.clear();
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

// ---------- 更新前校验及确认执行 ----------

const execFileAsync = promisify(execFile);

async function run(command, args, cwd, timeout = 180_000) {
  try {
    // 不从项目相对目录中查找同名包管理器。
    const PATH = (process.env.PATH || '').split(path.delimiter).filter((dir) => path.isAbsolute(dir) && !inside(cwd, dir)).join(path.delimiter);
    if (!PATH) return { ok: false, output: '找不到安全的命令搜索路径' };
    await execFileAsync(command, args, {
      cwd, timeout, maxBuffer: 8 * 1024 * 1024,
      env: { ...process.env, PATH, CI: '1', GIT_TERMINAL_PROMPT: '0' },
    });
    return { ok: true };
  } catch (error) {
    // 不向客户端回传可能携带环境变量、仓库凭据的原始日志。
    const output = error.code === 'ENOENT' ? '未找到命令' : error.killed ? '执行超时' : `执行失败（${error.code || '无退出码'}）`;
    return { ok: false, output };
  }
}

function requireCheck(value, message) {
  if (!value) throw new Error(message);
}

async function checkOutsideManagedDirs(target, profileDir) {
  for (const dir of [reposDir(), path.join(dshHome(), 'profiles'), profileDir].filter(Boolean)) {
    const managed = await realpath(dir).catch(() => path.resolve(dir));
    requireCheck(!inside(managed, target), '远程缓存和 DSH 配置目录不可作为本地项目写入');
  }
}

async function confirmedProject({ projectPath, project, profileDir }) {
  requireCheck(project?.kind === 'local' && !project.url && project.path === projectPath &&
    path.isAbsolute(projectPath || '') && Number.isFinite(Date.parse(project.confirmedAt)), '请选择并确认本地项目，远程项目只读');
  const stat = await info(projectPath);
  requireCheck(stat?.isDirectory(), '项目目录缺失或为符号链接');
  const root = await realpath(projectPath);
  await checkOutsideManagedDirs(root, profileDir);
  const command = path.join(root, 'aiman');
  let verifyHash = null;
  if (await info(command)) {
    const contents = await localFile(root, command);
    requireCheck(contents.length, './aiman 是空文件，无法完成项目校验');
    verifyHash = sha256(contents);
    await access(command, constants.X_OK).catch(() => { throw new Error('./aiman 不可执行，无法完成项目校验'); });
  }
  return { root, device: stat.dev, inode: stat.ino, verifyHash };
}

function requireVersion(value) {
  requireCheck(typeof value === 'string' && value.length < 128 && versionPattern.test(value), '版本号无效，不能自动更新');
}

// Bun 和 Cargo 可自动选择上层工作区的锁文件。不能让选中的子项目扩大写入范围。
async function checkWorkspace(root, cwd, command) {
  if (command === 'npm') return; // npm 的命令行参数明确关闭 workspaces 并指定当前目录。
  const cargo = command === 'cargo';
  for (let dir = path.dirname(cwd); dir !== path.dirname(dir); dir = path.dirname(dir)) {
    const file = path.join(dir, cargo ? 'Cargo.toml' : 'package.json');
    if (!await info(file)) continue;
    requireCheck(inside(root, dir), '项目外层存在同类清单，无法确定工作区写入范围，请在工作区根目录更新');
    const parent = await localFile(root, file);
    const workspace = cargo ? /^\s*\[workspace(?:\.|\])/m.test(parent) : JSON.parse(parent).workspaces;
    requireCheck(!workspace, '子项目由上层工作区管理，请使用工作区的更新方式');
  }
}

// 只处理能从该清单旁的锁文件确定的直接依赖。禁止把不同包管理器当作彼此的回退。
async function dependencyPlan(root, item, profileDir, readback = false) {
  const { name, ecosystem, manifest, current, latest, depType, range } = item;
  requireCheck(['npm', 'cargo'].includes(ecosystem), `${ecosystem} 暂无安全的自动更新方式，请在项目中手动升级`);
  requireCheck(validPackage(name) && item.id === dependencyId(item), '依赖名称或标识无效');
  requireVersion(current);
  requireVersion(latest);
  requireCheck(newerVersion(current, latest) && !name.startsWith('@types/'), '仅支持升级到更高版本，类型定义需跟随对应库更新');
  const cargo = ecosystem === 'cargo';
  const expected = cargo ? 'Cargo.toml' : 'package.json';
  requireCheck(typeof manifest === 'string' && !/[\\:\0]/.test(manifest) &&
    manifest.split('/').every((p) => p && !p.startsWith('.') && p !== 'node_modules') && path.basename(manifest) === expected, '依赖清单路径不安全');
  const file = path.join(root, manifest);
  const cwd = path.dirname(file);
  await checkOutsideManagedDirs(cwd, profileDir);
  const raw = await localFile(root, file);
  const member = (fileName) => path.join(cwd, fileName);
  const present = await readdir(cwd);
  const locks = (cargo ? ['Cargo.lock'] : ['bun.lock', 'bun.lockb', 'package-lock.json', 'npm-shrinkwrap.json', 'pnpm-lock.yaml', 'yarn.lock'])
    .filter((lock) => present.includes(lock));
  requireCheck(locks.length === 1, '未找到唯一的锁文件，不能确定本次更新使用的包管理器');
  const lockName = locks[0];
  const lock = await localFile(root, member(lockName));
  let command, args, type;
  const version = readback ? latest : current;
  if (cargo) {
    const deps = parseCargoToml(raw.toString()).filter((dep) => dep.name === name);
    requireCheck(/^[a-z0-9][a-z0-9_-]*$/i.test(name) && deps.length === 1 && !/^\s*workspace\s*=\s*['"]/m.test(raw), 'Cargo 依赖或工作区归属不明确');
    type = deps[0].depType;
    requireCheck(!range || range === deps[0].range, 'Cargo 版本约束已变化');
    const matches = lock.toString().split('[[package]]').filter((block) =>
      block.match(/^name\s*=\s*"([^"]+)"/m)?.[1] === name && block.match(/^version\s*=\s*"([^"]+)"/m)?.[1] === version);
    requireCheck(matches.length === 1 && /^source\s*=\s*"registry\+https:\/\/github\.com\/rust-lang\/crates\.io-index"/m.test(matches[0]), 'Cargo.lock 中找不到对应的 crates.io 版本');
    command = 'cargo';
    args = ['update', `${name}@${current}`, '--precise', latest, '--manifest-path', 'Cargo.toml'];
  } else {
    command = { 'bun.lock': 'bun', 'package-lock.json': 'npm' }[lockName];
    requireCheck(command, `${lockName} 暂不支持安全自动更新，请使用项目指定的包管理器`);
    const pkg = JSON.parse(raw);
    requireCheck(!pkg.packageManager || pkg.packageManager.split('@')[0] === command, '项目声明的包管理器与锁文件不一致');
    const sections = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies'].filter((s) => Object.hasOwn(pkg[s] || {}, name));
    const section = sections[0];
    requireCheck(sections.length === 1 && ['dependencies', 'devDependencies'].includes(section), '依赖类型不明确或并非直接依赖');
    type = section === 'devDependencies' ? 'dev' : 'prod';
    const spec = pkg[section][name];
    requireCheck(typeof spec === 'string' && /^[~^=]?\d+(?:\.\d+){0,2}$/.test(spec) && (readback || !range || spec === range), '清单中的依赖版本范围不受支持或已变更');
    const bun = command === 'bun';
    const data = JSON.parse(bun ? stripTrailingCommas(lock.toString()) : lock.toString());
    const declared = (bun ? data.workspaces : data.packages)?.['']?.[section]?.[name];
    const locked = bun ? data.packages?.[name]?.[0] === `${name}@${version}` : data.packages?.[`node_modules/${name}`]?.version === version;
    requireCheck(locked && declared === spec, `${lockName} 与清单、依赖类型或版本不一致`);
    const modules = await info(member('node_modules'));
    requireCheck(!modules || modules.isDirectory(), 'node_modules 目录不安全');
    args = bun ? ['add', '--ignore-scripts', ...(type === 'dev' ? ['--dev'] : [])]
      : ['install', '--ignore-scripts', '--no-audit', '--no-fund', '--global=false', '--prefix=.', '--workspaces=false', type === 'dev' ? '--save-dev' : '--save-prod'];
    args.push(`${name}@${latest}`);
  }
  requireCheck(!depType || depType === type, '依赖类型已变化，请重新扫描');
  await checkWorkspace(root, cwd, command);
  const state = [cwd, command, sha256(raw), sha256(lock)];
  for (const config of cargo ? ['.cargo/config', '.cargo/config.toml', 'rust-toolchain', 'rust-toolchain.toml'] : ['.npmrc', 'bunfig.toml']) {
    if (await info(member(config))) state.push(config, sha256(await localFile(root, member(config))));
  }
  return { item, cwd, command, args, type, group: member(lockName), state: sha256(JSON.stringify(state)) };
}

async function pluginPlan(manager, item) {
  const { name, packageName, id, current, latest } = item;
  requireCheck(validPackage(name) && name === packageName && id === `plugin:${name}`, '插件包名或标识无效');
  requireVersion(current);
  requireVersion(latest);
  requireCheck(newerVersion(current, latest), '插件目标版本必须高于本地版本');
  requireCheck(manager?.listBundles && manager.listVersions && manager.updateBundle, '当前 DSH 没有可用的官方插件更新服务，请在插件管理页检查');
  const bundles = await manager.listBundles({ names: [name] });
  const bundle = bundles.find((entry) => entry.name === name);
  requireCheck(bundle?.installed && bundle.update === 'registry' && bundle.version === current, '插件不是可升级的市场安装包，或本地版本已变化');
  return { item, manager, state: JSON.stringify([bundle.version, bundle.enabled, bundle.source]) };
}

async function checkPlugin({ item, manager }) {
  const list = await manager.listVersions(item.name);
  requireCheck(list?.status === 'listed' && list.installed === item.current, `DSH 未能核实此插件的版本（${list?.problem || '本地版本变化'}）`);
  const target = list.versions.find((entry) => entry.version === item.latest);
  requireCheck(target?.bundle === true, 'DSH 没有找到可用的目标插件包');
  requireCheck(!target.incompatible, `与当前 DSH ${target.incompatible?.runtimeVersion || ''} 不兼容`);
  requireCheck(!target.deprecated, '该插件版本已被作者弃用');
  requireCheck(list.registry === null || typeof list.registry === 'string', 'DSH 未返回已核实的安装源');
  return list.registry;
}

async function updatePlugin({ item, manager }, registry) {
  const { name, current, latest } = item;
  const reply = await manager.updateBundle(name, latest, { registry });
  const result = reply.result;
  const application = result.application;
  const ok = reply.from === current && reply.to === latest && reply.step === 'install' && result.changed === true &&
    !result.error && (!result.version || result.version === latest) && ['applied', 'restart-required'].includes(application);
  let output = application === 'restart-required' ? '已安装，重启 DSH 后生效' : 'DSH 已应用更新';
  if (!ok) {
    output = result.pendingBuilds?.length ? '需要在 DSH 插件管理页单独审批构建脚本' : `DSH 更新未完成（${result.error?.code || application || '状态未知'}）`;
    if (reply.restore) output += `，旧版本恢复状态为 ${reply.restore.application}`;
  }
  return { ok, application, output };
}

// skills-lock v2 的 computedHash 覆盖整个目录，按路径、字节数及规范化内容分帧。
// 采集器只获取 SKILL.md，不能用这个文件的哈希替代一个多文件技能包的哈希。
// https://github.com/vercel-labs/skills/blob/main/src/skills/hash.ts
function singleSkillHash(text) {
  const bytes = Buffer.from(text.replaceAll('\r\n', '\n'));
  return sha256(Buffer.concat([Buffer.from(`SKILL.md\0${bytes.length}\0`), bytes]));
}

function skillHeader(text, name) {
  const match = text.replaceAll('\r\n', '\n').match(/^---\n([\s\S]*?)\n---\n([\s\S]+)$/);
  requireCheck(!text.includes('\0') && !text.includes('\uFFFD') && match?.[2].trim() &&
    match[1].match(/^name:[ \t]+([a-z0-9-]+)[ \t]*$/m)?.[1] === name && /^description:[ \t]+\S/m.test(match[1]), 'Skill 的名称、描述或正文无效');
  return match[1];
}

async function skillPlan(context, item) {
  const { name, id, newContent } = item;
  requireCheck(validSkill(name) && id === `skill:${name}`, 'Skill 名称或标识无效');
  const lock = await readSkillLock(context.projectPath);
  const meta = lock?.data.skills[name];
  requireCheck(lock?.data.version === 2 && meta?.sourceType === 'github' &&
    item.scope === (lock.project ? 'project' : 'user'), '未找到同一作用域的 Skill 来源锁定记录');
  const url = rawUrlFor(meta.source, meta.skillPath);
  requireCheck(url && url === item.rawUrl && !meta.ref && !meta.commit && (!meta.installMode || meta.installMode === 'copy'), 'Skill 来源无效或已固定版本，请使用原安装工具更新');
  const { file, raw } = await skillFile(lock, name);
  await checkOutsideManagedDirs(file, context.profileDir);
  const currentHash = sha256(raw);
  requireCheck(currentHash === item.currentHash && currentHash.slice(0, 8) === item.current, '本地 Skill 已变化，请重新扫描');
  const text = raw.toString('utf8');
  requireCheck(meta.computedHash, '锁文件没有记录安装时的哈希，无法排除本地改动');
  const entries = await readdir(path.dirname(file));
  requireCheck(entries.every((entry) => ['SKILL.md', 'metadata.json'].includes(entry)), '多文件 Skill 无法只更新入口文件，请使用原安装工具更新整包');
  requireCheck(meta.computedHash === singleSkillHash(text), 'Skill 存在本地改动或安装哈希不匹配，请先核对差异');
  requireCheck(typeof newContent === 'string' && newContent.trim() && sha256(newContent) === item.latestHash &&
    item.latestHash.slice(0, 8) === item.latest && currentHash !== item.latestHash, '上游 Skill 内容为空或哈希不匹配');
  requireCheck(skillHeader(text, name) === skillHeader(newContent, name), 'Skill 的元数据或调用策略有变化，请先手动审阅');
  return { item, file, lock, group: lock.file, state: lock.hash };
}

async function replaceChecked(root, file, expectedHash, content) {
  const tmp = `${file}.${randomBytes(12).toString('hex')}.tmp`;
  const stat = await info(file);
  await writeFile(tmp, content, { flag: 'wx', mode: stat.mode & 0o777 });
  try {
    requireCheck(sha256(await localFile(root, file)) === expectedHash, '检测到并发修改，已停止写入');
    await rename(tmp, file);
  } catch (error) {
    await unlink(tmp).catch(() => {});
    throw error;
  }
}

async function updateSkill({ item, file, lock }) {
  const backup = path.join(path.dirname(path.dirname(file)), `.${item.name}.${randomBytes(10).toString('hex')}.bak`);
  const original = await localFile(lock.root, file);
  requireCheck(sha256(original) === item.currentHash, '本地 Skill 已变化，已停止写入');
  await copyFile(file, backup, constants.COPYFILE_EXCL);
  lock.data.skills[item.name].computedHash = singleSkillHash(item.newContent);
  const next = JSON.stringify(lock.data, null, 2) + '\n';
  await replaceChecked(lock.root, file, item.currentHash, item.newContent);
  try {
    await replaceChecked(lock.root, lock.file, lock.hash, next);
  } catch (error) {
    await replaceChecked(lock.root, file, item.latestHash, original);
    throw error;
  }
  requireCheck(sha256(await localFile(lock.root, file)) === item.latestHash &&
    sha256(await localFile(lock.root, lock.file)) === sha256(next), 'Skill 或锁文件写入后读回不一致');
  return { ok: true, output: `已更新并核对文件与锁定哈希，原文件备份在 ${backup}`, state: sha256(next) };
}

function selectionKey(items, { projectPath, project, profileDir }) {
  requireCheck(Array.isArray(items) && items.length && new Set(items.map((item) => item.id)).size === items.length, '没有选择要升级的条目或存在重复条目');
  const selection = items.map((item) => [item.id, item.source, item.ecosystem, item.name, item.packageName,
    item.current, item.latest, item.manifest, item.depType, item.range, item.scope, item.rawUrl, item.currentHash, item.latestHash]);
  selection.sort(([a], [b]) => a.localeCompare(b));
  return sha256(JSON.stringify([projectPath, project?.kind, project?.path, project?.url, project?.confirmedAt, profileDir, selection]));
}

async function projectState(items, context) {
  const writesProject = items.some((item) => item.source === 'deps' || (item.source === 'skills' && item.scope === 'project'));
  return writesProject ? confirmedProject(context) : null;
}

function commandLabel(plan) {
  const { item } = plan;
  if (item.source === 'plugins') return `DSH 更新 ${item.name}@${item.latest}`;
  if (item.source === 'skills') return `更新 ${item.name}/SKILL.md`;
  return [plan.command, ...plan.args].join(' ');
}

// 一个 Host 实例持有一组短期凭据。两个入口都只接受服务端重新采集的条目。
// runner / getPluginManager 由 Host 构造时提供，请求体不能替换执行器或关掉校验。
export function createUpdateGate({ getPluginManager = () => null, runner = run, now = Date.now, ttlMs = 300_000 } = {}) {
  const pending = new Map();
  let applying = false;

  async function inspect(item, context, project) {
    if (item.source === 'deps') return dependencyPlan(project.root, item, context.profileDir);
    if (item.source === 'plugins') return pluginPlan(getPluginManager(), item);
    if (item.source === 'skills') return skillPlan(context, item);
    throw new Error('不支持此更新来源');
  }

  async function preflight(items, context = {}) {
    const checks = [];
    try {
      const key = selectionKey(items, context);
      for (const [token, proof] of pending) if (proof.expires <= now() || proof.key === key) pending.delete(token);
      const project = await projectState(items, context);
      const approved = new Map();
      const rows = new Array(items.length);
      // 仅读取官方插件候选版本、检查技能内容或请求包管理器预演。任一失败都不发凭据。
      await pool(items.map((item, index) => ({ item, index })), 3, async ({ item, index }) => {
        const label = item.source === 'deps' ? `${item.name} · ${item.manifest}` : item.name;
        try {
          const plan = await inspect(item, context, project);
          const proof = { state: plan.state, file: plan.file };
          let message;
          if (item.source === 'plugins') {
            proof.registry = await checkPlugin(plan);
            message = `DSH 已核实插件包 ${item.latest} 及运行版本兼容性`;
          } else if (item.source === 'skills') {
            message = '已核对来源、安装哈希、本地文件和上游内容';
          } else {
            const args = [...plan.args, '--dry-run'];
            const check = await runner(plan.command, args, plan.cwd);
            requireCheck(check?.ok === true, `${plan.command} 升级预演失败，${check?.output || '没有收到通过结果'}`);
            message = `${[plan.command, ...args].join(' ')} 通过`;
          }
          rows[index] = { label, ok: true, message };
          approved.set(item.id, proof);
        } catch (error) {
          rows[index] = { label, ok: false, message: error.message || '校验失败' };
        }
      });
      checks.push(...rows);
      if (project?.verifyHash && checks.every((row) => row.ok)) {
        requireCheck(JSON.stringify(await confirmedProject(context)) === JSON.stringify(project), '项目或校验脚本已变化，请重新校验');
        const check = await runner(path.join(project.root, 'aiman'), ['verify', '--fast'], project.root, 600_000);
        checks.push({ label: './aiman verify --fast', ok: check?.ok === true, message: check?.ok === true ? '项目校验通过' : check?.output || '项目校验未通过' });
      }
      const failed = checks.find((check) => !check.ok);
      if (failed) return { ok: false, checks, error: `${failed.label} · ${failed.message}` };
      const token = randomBytes(32).toString('hex');
      if (pending.size >= 64) pending.delete(pending.keys().next().value);
      pending.set(token, { key, project, approved, expires: now() + ttlMs });
      return { ok: true, checks, token };
    } catch (error) {
      const message = error.message || '未能完成校验';
      checks.push({ label: '更新前校验', ok: false, message });
      return { ok: false, checks, error: message };
    }
  }

  async function apply(items, context = {}) {
    const proof = pending.get(context.token);
    pending.delete(context.token); // 在第一个 await 前消费，重复点击也不能重复执行。
    requireCheck(proof && now() < proof.expires, '校验凭据缺失、已使用或过期，请重新校验');
    requireCheck(!applying, '另一个更新正在执行，请稍后重新校验');
    requireCheck(selectionKey(items, context) === proof.key, '项目、选择或版本已变化，请重新校验');
    applying = true;
    try {
      const project = await projectState(items, context);
      requireCheck(JSON.stringify(project) === JSON.stringify(proof.project), '项目或校验脚本已变化，请重新校验');
      const changed = new Map();
      const fresh = async (item) => {
        const plan = await inspect(item, context, project);
        const checked = proof.approved.get(item.id);
        requireCheck(plan.file === checked.file && plan.state === (changed.get(plan.group) || checked.state), `${item.name} 的本地状态已变化，请重新校验`);
        return plan;
      };
      // 先把整批读一遍，再允许第一项写入。共享清单或锁文件的后续条目以本批读回结果为准。
      const plans = new Array(items.length);
      await pool([...items.keys()], 3, async (index) => { plans[index] = await fresh(items[index]); });
      requireCheck(now() < proof.expires, '校验凭据已过期，请重新校验');
      const results = [];
      let stopped = false;
      for (const initial of plans) {
        const { item } = initial;
        const record = { id: item.id, command: commandLabel(initial) };
        if (stopped) {
          results.push({ ...record, ok: false, skipped: true, output: '前一项更新失败，已停止后续操作' });
          continue;
        }
        try {
          const plan = await fresh(item);
          let result;
          if (item.source === 'plugins') {
            result = await updatePlugin(plan, proof.approved.get(item.id).registry);
          } else if (item.source === 'skills') {
            result = await updateSkill(plan);
            changed.set(plan.group, result.state);
          } else {
            const action = await runner(plan.command, plan.args, plan.cwd);
            requireCheck(action?.ok === true, action?.output || '包管理器升级失败');
            const after = await dependencyPlan(project.root, item, context.profileDir, true);
            requireCheck(after.type === plan.type && after.command === plan.command, '读回发现包管理器或依赖类型变化');
            changed.set(plan.group, after.state);
            result = { ok: true, output: `已核对锁文件中的 ${item.name}@${item.latest}` };
          }
          results.push({ ...record, ok: result.ok, output: result.output, application: result.application });
          stopped = !result.ok;
        } catch (error) {
          stopped = true;
          results.push({ ...record, ok: false, output: error.message || '无法确认更新结果' });
        }
      }
      return { results };
    } finally {
      applying = false;
    }
  }
  return { preflight, apply };
}
