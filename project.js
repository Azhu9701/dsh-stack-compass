// 项目选择：不再自动扫固定目录。用户必须先选定项目（本地目录或远程仓库），
// 校验通过、确认之后才写入状态，后续扫描只认这个项目。
//
// 状态文件：~/.dsh/project-ops/state.json
// 远程仓库缓存：~/.dsh/project-ops/repos/<host>/<owner>/<repo>
//
// 安全边界：
// - 只接受 https 的公开仓库地址（github / gitee / gitlab / codeberg / bitbucket），
//   拒绝 file://、ssh、带凭据的 URL；克隆时关掉终端交互，避免卡在密码提示。
// - 只读克隆，不执行仓库里的任何脚本、不跑构建。

import path from 'node:path';
import { createHash } from 'node:crypto';
import os from 'node:os';
import { access, mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { discoverCargoProjects, discoverNpmProjects } from './scanner.js';
import { stackFromConfig } from './stack-config.js';

const execFileAsync = promisify(execFile);

const CLONE_TIMEOUT_MS = 120_000;
const ALLOWED_HOSTS = new Set(['github.com', 'www.github.com', 'gitee.com', 'www.gitee.com', 'gitlab.com', 'codeberg.org', 'bitbucket.org']);

export function stateDir() {
  return process.env.PROJECT_OPS_STATE_DIR || path.join(os.homedir(), '.dsh', 'project-ops');
}

function stateFile() {
  return path.join(stateDir(), 'state.json');
}

export function reposDir() {
  return path.join(stateDir(), 'repos');
}

export async function readState() {
  try {
    const raw = await readFile(stateFile(), 'utf8');
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return { project: null };
    const project = parsed.project && typeof parsed.project === 'object' ? parsed.project : null;
    return { project };
  } catch {
    return { project: null };
  }
}

export async function writeState(project) {
  await mkdir(stateDir(), { recursive: true });
  await writeFile(stateFile(), JSON.stringify({ project }, null, 2), 'utf8');
}

export async function clearState() {
  await writeState(null);
}

async function isFile(target) {
  try {
    const info = await stat(target);
    return info.isFile();
  } catch {
    return false;
  }
}

async function existsDir(target) {
  try {
    const info = await stat(target);
    return info.isDirectory();
  } catch {
    return false;
  }
}

// 只认 https 的仓库页地址；ssh / file / 带账号前缀的都不接受。
export function parseRepoUrl(value, extraHosts) {
  const raw = String(value || '').trim();
  if (!raw) throw new Error('请填写仓库地址');
  if (/^(?:git@|ssh:\/\/|git:\/\/)/i.test(raw)) {
    throw new Error('只支持 https 地址；ssh 和 file 地址不支持（需要本机密钥，且容易误触）');
  }
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new Error('地址格式不对，需要 https:// 开头的仓库地址，例如 https://github.com/owner/repo');
  }
  if (url.protocol !== 'https:') {
    throw new Error('只支持 https 地址；ssh 和 file 地址不支持（需要本机密钥，且容易误触）');
  }
  if (url.username || url.password) throw new Error('地址里不要带账号密码');
  const host = url.hostname.toLowerCase();
  const allowed = ALLOWED_HOSTS.has(host) || (Array.isArray(extraHosts) ? extraHosts.map((h) => String(h).toLowerCase()) : []).includes(host);
  if (!allowed) throw new Error('这个仓库站点暂不支持，目前支持 github.com、gitee.com、gitlab.com、codeberg.org');
  const segments = url.pathname.split('/').filter(Boolean);
  if (segments.length < 2) throw new Error('地址里需要包含 owner/repo');
  const decode = (segment) => {
    try {
      return decodeURIComponent(segment);
    } catch {
      return segment;
    }
  };
  const owner = decode(segments[0]);
  const repo = decode(segments[1]).replace(/\.git$/, '');
  const nameOk = (value) => /^[\p{L}\p{N}._-]+$/u.test(value);
  if (!nameOk(owner) || !nameOk(repo)) {
    throw new Error('owner/repo 只能包含字母、数字、点、下划线和连字符');
  }
  const cleanUrl = `https://${host}/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
  return { url: cleanUrl, host, owner, repo, slug: `${host}/${owner}/${repo}` };
}

function firstLineOf(error) {
  const stderr = error && typeof error.stderr === 'string' ? error.stderr : '';
  const text = stderr || (error instanceof Error ? error.message : String(error));
  const lines = String(text)
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '' && !/^Command failed:/.test(line));
  return (lines[0] || text.trim()).slice(0, 240);
}

async function git(args, cwd) {
  const { stdout } = await execFileAsync('git', args, {
    cwd,
    timeout: CLONE_TIMEOUT_MS,
    env: Object.assign({}, process.env, { GIT_TERMINAL_PROMPT: '0', GIT_ASKPASS: '/bin/echo' }),
    maxBuffer: 4 * 1024 * 1024,
  });
  return stdout;
}

async function cloneOrPull(info) {
  const target = path.join(reposDir(), info.host, info.owner, info.repo);
  let hadRepo = false;
  try {
    await access(path.join(target, '.git'));
    hadRepo = true;
  } catch {
    hadRepo = false;
  }

  if (hadRepo) {
    try {
      await git(['-C', target, 'pull', '--ff-only'], undefined);
    } catch (error) {
      throw new Error('仓库已存在但更新失败（可能有本地改动或网络问题）：' + firstLineOf(error));
    }
    return { path: target, cloned: false };
  }

  await mkdir(path.dirname(target), { recursive: true });
  try {
    await git(['clone', '--depth', '1', info.url, target]);
  } catch (error) {
    throw new Error('克隆失败：' + firstLineOf(error));
  }
  return { path: target, cloned: true };
}

async function findManifestHints(root, stack, maxDepth = 6, limit = 5) {
  const hints = [];
  const skipSet = new Set(stack.scan.skipDirs);
  const manifests = [stack.manifests.npm, stack.manifests.cargo].filter(Boolean);
  const queue = [{ dir: root, depth: 0 }];
  let visited = 0;
  while (queue.length && hints.length < limit && visited < 3000) {
    visited += 1;
    const { dir, depth } = queue.shift();
    if (depth > 0) {
      try {
        const names = await readdir(dir);
        if (manifests.some((m) => names.includes(m))) hints.push(path.relative(root, dir) || '.');
      } catch {
        /* 忽略读不了的目录 */
      }
    }
    if (depth >= maxDepth) continue;
    let dirents;
    try {
      dirents = await readdir(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of dirents) {
      if (!entry.isDirectory() || entry.name.startsWith('.') || skipSet.has(entry.name)) continue;
      queue.push({ dir: path.join(dir, entry.name), depth: depth + 1 });
    }
  }
  return hints;
}

function selectionError(message, extra) {
  const error = new Error(message);
  if (extra) Object.assign(error, extra);
  return error;
}

async function describeProject(kind, root, extra, stack) {
  const project = { kind, path: root, name: path.basename(root) };
  if (extra && extra.url) project.url = extra.url;
  if (extra && extra.cloned !== undefined) project.cloned = extra.cloned;

  const npmDirs = [];
  for (const dir of await discoverNpmProjects(root, stack)) {
    npmDirs.push(path.relative(root, dir) || '.');
  }
  const cargoDirs = [];
  for (const dir of await discoverCargoProjects(root, stack)) {
    cargoDirs.push(path.relative(root, dir) || '.');
  }
  let composeFiles = [];
  try {
    for (const name of await readdir(root)) {
      if (/^docker-compose.*\.ya?ml$|^compose\.ya?ml$/.test(name)) composeFiles.push(name);
    }
  } catch {
    composeFiles = [];
  }
  const markers = [];
  try {
    const names = await readdir(root);
    for (const marker of stack.recognize || []) {
      if (names.includes(marker)) markers.push(marker);
    }
  } catch {
    /* 忽略 */
  }
  project.projects = { npm: npmDirs, cargo: cargoDirs, compose: composeFiles };
  project.recognized = markers;
  project.detected = npmDirs.length + cargoDirs.length > 0;
  return project;
}

// 预览：本地校验目录、远程克隆或更新，然后返回项目概览（不写状态）。
export async function prepareProject(input, config) {
  const stack = stackFromConfig(config);
  const kind = input && input.kind === 'remote' ? 'remote' : 'local';
  const value = input && typeof input.value === 'string' ? input.value.trim() : '';
  const extraHosts = config && Array.isArray(config.allowedHosts) ? config.allowedHosts : [];

  if (kind === 'local') {
    if (!value) throw new Error('请填写本地目录的绝对路径');
    if (!path.isAbsolute(value)) throw new Error('本地目录需要绝对路径，例如 /Users/you/code/repo');
    const root = path.resolve(value);
    if (!(await existsDir(root))) {
      const file = await isFile(root);
      throw new Error(file ? '这是一个文件，不是目录：' + root : '目录不存在：' + root);
    }
    const project = await describeProject('local', root, null, stack);
    if (!project.detected) {
      const hints = await findManifestHints(root, stack);
      const ecosystems = (stack.ecosystems || []).join(' / ');
      const parts = [`这个目录下没有找到可扫描的清单（当前只扫 ${ecosystems || 'npm / cargo'}）。`];
      if (project.recognized.length) parts.push('识别到项目标记：' + project.recognized.join('、') + '——这类生态暂时不支持版本比对。');
      if (hints.length) parts.push('向下找有清单的目录：' + hints.join('、'));
      else parts.push('向下 6 层也没有找到清单目录。');
      throw selectionError(parts.join(' '), { hints, recognized: project.recognized });
    }
    return project;
  }

  const info = parseRepoUrl(value, extraHosts);
  const cloned = await cloneOrPull(info);
  const project = await describeProject('remote', cloned.path, { url: info.url, cloned: cloned.cloned }, stack);
  if (!project.detected) {
    const hints = await findManifestHints(cloned.path, stack);
    const parts = ['仓库克隆完成，但里面没有找到可扫描的清单。'];
    if (project.recognized.length) parts.push('识别到项目标记：' + project.recognized.join('、') + '——这类生态暂时不支持版本比对。');
    if (hints.length) parts.push('仓库里有清单的子目录：' + hints.join('、'));
    throw selectionError(parts.join(' '), { hints: hints.map((item) => path.join(cloned.path, item)), recognized: project.recognized });
  }
  return project;
}

// 确认：只接受预览返回过的路径，防止用户手工构造任意路径。
export async function confirmProject(input, config) {
  const stack = stackFromConfig(config);
  if (!input || typeof input.path !== 'string') throw new Error('缺少项目路径');
  const kind = input.kind === 'remote' ? 'remote' : 'local';
  const root = path.resolve(input.path);
  if (!(await existsDir(root))) throw new Error('目录不存在：' + root);
  if (kind === 'remote') {
    const repos = path.resolve(reposDir());
    if (!root.startsWith(repos + path.sep)) throw new Error('远程仓库路径必须位于插件缓存目录内');
  }
  const project = await describeProject(kind, root, null, stack);
  if (!project.detected) throw new Error('这个目录下没有找到可扫描的清单');
  if (typeof input.url === 'string' && input.url.startsWith('https://')) project.url = input.url;
  const saved = {
    kind,
    name: project.name,
    path: root,
    url: project.url || null,
    confirmedAt: new Date().toISOString(),
  };
  await writeState(saved);
  return saved;
}
// ---------- 项目自述：让 AI 先读懂项目再开口 ----------

const README_FILES = ['README.zh.md', 'README.zh-CN.md', 'README_CN.md', 'README.md', 'readme.md', 'Readme.md'];
const BRIEF_MAX_CHARS = 6000;

export async function readProjectBrief(root, options) {
  const maxChars = options && Number(options.maxChars) > 0 ? Number(options.maxChars) : BRIEF_MAX_CHARS;
  let description = null;
  try {
    const pkg = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
    if (typeof pkg.description === 'string' && pkg.description.trim()) description = pkg.description.trim();
  } catch {
    /* 没有 package.json 或没有描述 */
  }
  let readme = null;
  let readmeFile = null;
  let truncated = false;
  for (const name of README_FILES) {
    try {
      const raw = await readFile(path.join(root, name), 'utf8');
      readme = raw.slice(0, maxChars);
      readmeFile = name;
      truncated = raw.length > maxChars;
      break;
    } catch {
      /* 试下一个文件名 */
    }
  }
  const readmeHash = readme ? createHash('sha256').update(readme).digest('hex').slice(0, 16) : null;
  return { description, readme, readmeFile, truncated, readmeHash };
}

// ---------- 目录浏览：选择项目时不要求手打路径 ----------

const BROWSE_SKIP = new Set([
  'node_modules', '.git', '.jj', '.svn', 'dist', 'build', 'target', '.next', '.nuxt',
  '.venv', 'venv', 'coverage', '.cache', '.idea', '.vscode', 'Library', 'Applications', 'System',
]);
const BROWSE_MAX_ENTRIES = 500;

export async function browseDirectories(target, config) {
  const requested = typeof target === 'string' && target.trim() !== '' ? target.trim() : os.homedir();
  if (!path.isAbsolute(requested)) throw new Error('需要绝对路径');
  const dir = path.resolve(requested);
  if (!(await existsDir(dir))) throw new Error('目录不存在：' + dir);

  let dirents;
  try {
    dirents = await readdir(dir, { withFileTypes: true });
  } catch (error) {
    throw new Error('读不了这个目录（权限或不是目录）：' + (error instanceof Error ? error.message : String(error)));
  }

  const entries = [];
  for (const entry of dirents) {
    if (entries.length >= BROWSE_MAX_ENTRIES) break;
    if (!entry.isDirectory()) continue;
    if (entry.name.startsWith('.') || BROWSE_SKIP.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    const marks = { npm: false, cargo: false, compose: false };
    try {
      const names = await readdir(full);
      marks.npm = names.includes('package.json');
      marks.cargo = names.includes('Cargo.toml');
      marks.compose = names.some((name) => /^docker-compose.*\.ya?ml$|^compose\.ya?ml$/.test(name));
    } catch {
      /* 读不了内层就当作普通目录 */
    }
    entries.push({ name: entry.name, path: full, ...marks });
  }
  entries.sort((a, b) => Number(b.npm || b.cargo) - Number(a.npm || a.cargo) || a.name.localeCompare(b.name));

  const parent = path.dirname(dir);
  const shortcuts = [];
  const roots = config && Array.isArray(config.roots) ? config.roots : [];
  for (const item of roots) {
    if (typeof item === 'string' && item.trim() !== '') shortcuts.push({ label: item.trim(), path: path.resolve(item.trim()) });
  }
  shortcuts.push({ label: '主目录', path: os.homedir() });
  if (path.resolve(process.cwd()) !== os.homedir()) shortcuts.push({ label: '当前工作目录', path: path.resolve(process.cwd()) });

  return {
    path: dir,
    parent: parent === dir ? null : parent,
    entries,
    shortcuts: shortcuts.filter((item) => item.path !== dir),
  };
}
