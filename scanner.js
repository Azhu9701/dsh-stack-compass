// 技术栈雷达扫描器：读仓库真实版本，对比上游最新版，输出风险分级与建议。
// 纯 Node 模块，不依赖 DSH 运行时，可直接在测试脚本或 CI 里复用。
//
// 设计原则（与 UI 解耦，方便他人贡献）：
// - "当前版本"一律取锁文件/清单里的已解析版本，不用 semver 范围冒充。
// - "最新版本"只来自公开接口（npm registry / crates.io / endoflife.date / GitHub），
//   查询失败标 unknown 并保留原因，不用猜测值填充。
// - 风险分只由差距幅度与依赖类型决定，规则公开、可复现。

import { readFile, readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { DEFAULT_STACK_CONFIG, resolveStackConfig, stackFromConfig } from './stack-config.js';
import { adaptersFromConfig, parseDependencies } from './adapters.js';

const FETCH_TIMEOUT_MS = 8000;
const UA = 'dsh-project-ops/1.0 (+https://github.com/aiman-world/dsh-project-ops)';

// ---------- 文本解析 ----------

export function stripTrailingCommas(text) {
  let out = '';
  let inString = false;
  let escaped = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inString) {
      out += ch;
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      out += ch;
      continue;
    }
    if (ch === ',') {
      let j = i + 1;
      while (j < text.length && /\s/.test(text[j])) j += 1;
      if (text[j] === '}' || text[j] === ']') continue;
    }
    out += ch;
  }
  return out;
}

async function readJsonc(file) {
  const raw = await readFile(file, 'utf8');
  return JSON.parse(stripTrailingCommas(raw));
}

async function readJson(file) {
  return JSON.parse(await readFile(file, 'utf8'));
}

async function tryRead(file) {
  try {
    return await readFile(file, 'utf8');
  } catch {
    return null;
  }
}

// ---------- semver ----------

export function parseVersion(value) {
  if (typeof value !== 'string') return null;
  const match = value.trim().match(/^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?/);
  if (!match) {
    const loose = value.trim().match(/^v?(\d+)(?:\.(\d+))?$/);
    if (!loose) return null;
    return { major: Number(loose[1]), minor: Number(loose[2] || 0), patch: 0, pre: '' };
  }
  return { major: Number(match[1]), minor: Number(match[2]), patch: Number(match[3]), pre: match[4] || '' };
}

function cmpVersion(a, b) {
  if (a.major !== b.major) return a.major < b.major ? -1 : 1;
  if (a.minor !== b.minor) return a.minor < b.minor ? -1 : 1;
  if (a.patch !== b.patch) return a.patch < b.patch ? -1 : 1;
  if (a.pre === b.pre) return 0;
  if (!a.pre) return 1;
  if (!b.pre) return -1;
  return a.pre < b.pre ? -1 : 1;
}

function rangeBounds(range, ecosystem) {
  let text = String(range || '').trim();
  if (!text || text === '*' || text === 'latest' || /^(workspace|link|file|git|http|catalog):/.test(text)) return null;
  text = text.replace(/^[=v]/, '');
  if (text.startsWith('^') || text.startsWith('~')) {
    const op = text[0];
    const base = parseVersion(text.slice(1));
    if (!base) return null;
    if (op === '^') {
      const upper =
        base.major > 0
          ? { major: base.major + 1, minor: 0, patch: 0 }
          : base.minor > 0
            ? { major: 0, minor: base.minor + 1, patch: 0 }
            : { major: 0, minor: 0, patch: base.patch + 1 };
      return [base, upper];
    }
    return [base, { major: base.major, minor: base.minor + 1, patch: 0 }];
  }
  if (text.startsWith('>=')) {
    const base = parseVersion(text.slice(2));
    return base ? [base, null] : null;
  }
  const parsed = parseVersion(text);
  if (!parsed) return null;
  const parts = text.split('.').length;
  // Cargo 的裸版本是 caret 语义（0.8 表示 ^0.8）；npm 裸版本是精确匹配。
  if (ecosystem === 'cargo') {
    if (parts >= 3) return [parsed, { major: parsed.major, minor: parsed.minor, patch: parsed.patch + 1 }];
    if (parts === 2) {
      const upper =
        parsed.major > 0
          ? { major: parsed.major + 1, minor: 0, patch: 0 }
          : { major: 0, minor: parsed.minor + 1, patch: 0 };
      return [parsed, upper];
    }
    return [parsed, { major: parsed.major + 1, minor: 0, patch: 0 }];
  }
  return [parsed, { major: parsed.major, minor: parsed.minor, patch: parsed.patch + 1 }];
}

export function satisfies(range, version, ecosystem) {
  const bounds = rangeBounds(range, ecosystem);
  if (!bounds) return false;
  const v = parseVersion(version);
  if (!v) return false;
  const [lower, upper] = bounds;
  if (cmpVersion(v, lower) < 0) return false;
  if (upper && cmpVersion(v, upper) >= 0) return false;
  return true;
}

function pickInstalled(versions, range, ecosystem) {
  const parsed = versions
    .map((v) => ({ raw: v, sem: parseVersion(v) }))
    .filter((v) => v.sem)
    .sort((a, b) => cmpVersion(b.sem, a.sem));
  if (!parsed.length) return null;
  const exact = parsed.find((v) => satisfies(range, v.raw, ecosystem));
  if (exact) return { version: exact.raw, matched: true };
  return { version: parsed[0].raw, matched: false };
}

function isPastDate(value) {
  if (!value || typeof value !== 'string') return false;
  const time = Date.parse(value);
  return Number.isFinite(time) && time <= Date.now();
}

function versionFromTag(tag) {
  const match = String(tag || '').match(/^v?(\d+(?:\.\d+)*)/);
  if (!match) return null;
  const parts = match[1].split('.').map(Number);
  return { major: parts[0] || 0, minor: parts[1] || 0, patch: parts[2] || 0, pre: '' };
}

// ---------- 目录发现 ----------

async function listDirs(dir, skipSet) {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const dirs = [];
  for (const entry of entries) {
    if (!entry.isDirectory() || skipSet.has(entry.name) || entry.name.startsWith('.')) continue;
    dirs.push(path.join(dir, entry.name));
  }
  return dirs;
}

export async function discoverProjects(root, stack, kind) {
  const found = [];
  const manifestName = stack.manifests[kind];
  if (!manifestName) return found;
  const skipSet = new Set(stack.scan.skipDirs);
  const queue = [{ dir: root, depth: 0 }];
  while (queue.length) {
    const { dir, depth } = queue.shift();
    if (await exists(path.join(dir, manifestName))) found.push(dir);
    if (depth >= stack.scan.depth) continue;
    for (const child of await listDirs(dir, skipSet)) queue.push({ dir: child, depth: depth + 1 });
  }
  return found;
}

export function discoverNpmProjects(root, stack) {
  return discoverProjects(root, stack, 'npm');
}

export function discoverCargoProjects(root, stack) {
  return discoverProjects(root, stack, 'cargo');
}

async function exists(file) {
  try {
    await stat(file);
    return true;
  } catch {
    return false;
  }
}

// ---------- npm 项目 ----------

async function loadNpmProject(root, projectDir, stack) {
  let manifest;
  try {
    manifest = await readJson(path.join(projectDir, 'package.json'));
  } catch {
    return null;
  }
  const rel = path.relative(root, projectDir) || '.';
  const service = rel === '.' ? rootNameOf(root) : rel;
  const prefix = rel === '.' ? rootNameOf(root) : rel;

  const versions = new Map();
  const dependents = new Map();
  let lockKind = null;

  for (const lockName of stack.lockfiles.npm) {
    const raw = await tryRead(path.join(projectDir, lockName));
    if (!raw) continue;
    const bunStyle = lockName.endsWith('.lock');
    try {
      const lock = JSON.parse(bunStyle ? stripTrailingCommas(raw) : raw);
      const packages = lock.packages && typeof lock.packages === 'object' ? lock.packages : {};
      for (const [key, value] of Object.entries(packages)) {
        let name = null;
        let version = null;
        let meta = {};
        if (bunStyle) {
          if (!Array.isArray(value) || typeof value[0] !== 'string') continue;
          const spec = value[0];
          const at = spec.lastIndexOf('@');
          if (at <= 0) continue;
          name = spec.slice(0, at);
          version = spec.slice(at + 1);
          meta = value[2] && typeof value[2] === 'object' ? value[2] : {};
        } else {
          name = key.replace(/^node_modules\//, '').replace(/\/node_modules\/.*$/, '');
          version = value && typeof value.version === 'string' ? value.version : null;
          meta = value && typeof value === 'object' ? value : {};
          if (!name || !version) continue;
        }
        if (!versions.has(name)) versions.set(name, []);
        versions.get(name).push(version);
        for (const dep of Object.keys(Object.assign({}, meta.dependencies, meta.optionalDependencies))) {
          dependents.set(dep, (dependents.get(dep) || 0) + 1);
        }
      }
      lockKind = lockName;
      break;
    } catch {
      continue;
    }
  }

  // 其他包管理器（pnpm/yarn）退回 node_modules 的实际安装版本。
  if (!lockKind) {
    const nmDir = path.join(projectDir, 'node_modules');
    for (const scope of ['dependencies', 'devDependencies', 'peerDependencies']) {
      const deps = manifest[scope];
      if (!deps || typeof deps !== 'object') continue;
      for (const name of Object.keys(deps)) {
        const pkgJsonPath = name.startsWith('@')
          ? path.join(nmDir, name.split('/')[0], name.split('/')[1], 'package.json')
          : path.join(nmDir, name, 'package.json');
        try {
          const meta = await readJson(pkgJsonPath);
          if (typeof meta.version === 'string') {
            if (!versions.has(name)) versions.set(name, []);
            versions.get(name).push(meta.version);
          }
        } catch {
          /* 未安装则留空 */
        }
      }
    }
    if (versions.size > 0) lockKind = 'node_modules';
  }

  const out = [];
  for (const [section, depType] of [['dependencies', 'prod'], ['devDependencies', 'dev']]) {
    const deps = manifest[section];
    if (!deps || typeof deps !== 'object') continue;
    for (const [name, range] of Object.entries(deps)) {
      if (typeof range !== 'string') continue;
      if (/^(workspace|link|file|git|http|catalog):/.test(range)) continue;
      const picked = pickInstalled(versions.get(name) || [], range, 'npm');
      out.push({
        name,
        range,
        installed: picked ? picked.version : null,
        rangeMatched: picked ? picked.matched : null,
        manifest: path.posix.join(rel === '.' ? '' : rel, 'package.json'),
        lockfile: lockKind ? `${lockKind}（${path.posix.join(rel === '.' ? '' : rel, lockKind)}）` : null,
        depType,
        dependents: dependents.get(name) || 0,
        service: prefix,
      });
    }
  }
  return out;
}

function rootNameOf(root) {
  return path.basename(root) || root;
}

// ---------- cargo ----------

export function parseCargoToml(text) {
  const deps = [];
  let section = '';
  for (const rawLine of text.split('\n')) {
    const line = rawLine.replace(/#.*$/, '').trim();
    if (!line) continue;
    const header = line.match(/^\[([^\]]+)\]$/);
    if (header) {
      section = header[1];
      continue;
    }
    if (line.startsWith('[')) {
      section = '';
      continue;
    }
    if (!/^(dependencies|dev-dependencies|build-dependencies)$/.test(section)) continue;
    const depType = section === 'dependencies' ? 'prod' : 'dev';
    const inline = line.match(/^([A-Za-z0-9_-]+)\s*=\s*"([^"]+)"/);
    if (inline) {
      deps.push({ name: inline[1], range: inline[2], depType });
      continue;
    }
    const table = line.match(/^([A-Za-z0-9_-]+)\s*=\s*\{(.*)\}$/);
    if (table) {
      const version = table[2].match(/version\s*=\s*"([^"]+)"/);
      if (version) deps.push({ name: table[1], range: version[1], depType });
    }
  }
  return deps;
}

async function loadCargoProject(root, projectDir, stack) {
  const manifestText = await tryRead(path.join(projectDir, 'Cargo.toml'));
  if (!manifestText) return null;
  const rel = path.relative(root, projectDir) || '.';
  const prefix = rel === '.' ? rootNameOf(root) : rel;
  const deps = parseCargoToml(manifestText);
  const versions = new Map();
  const dependents = new Map();
  let lockKind = null;
  const cargoLockName = Array.isArray(stack.lockfiles.cargo) ? stack.lockfiles.cargo[0] : null;
  const lock = cargoLockName ? await tryRead(path.join(projectDir, cargoLockName)) : null;
  if (lock) {
    lockKind = cargoLockName;
    for (const block of lock.split('[[package]]')) {
      const name = block.match(/^name\s*=\s*"([^"]+)"/m);
      const version = block.match(/^version\s*=\s*"([^"]+)"/m);
      if (!name || !version) continue;
      if (!versions.has(name[1])) versions.set(name[1], []);
      versions.get(name[1]).push(version[1]);
      const depBlock = block.match(/dependencies\s*=\s*\[([\s\S]*?)\]/);
      if (depBlock) {
        for (const item of depBlock[1].split(',')) {
          const trimmed = item.trim().replace(/^"|"$/g, '');
          if (!trimmed) continue;
          const depName = trimmed.split(/\s+/)[0];
          dependents.set(depName, (dependents.get(depName) || 0) + 1);
        }
      }
    }
  }
  return deps.map((dep) => {
    const picked = pickInstalled(versions.get(dep.name) || [], dep.range, 'cargo');
    return {
      name: dep.name,
      range: dep.range,
      installed: picked ? picked.version : null,
      rangeMatched: picked ? picked.matched : null,
      manifest: path.posix.join(rel === '.' ? '' : rel, 'Cargo.toml'),
      lockfile: lockKind ? path.posix.join(rel === '.' ? '' : rel, lockKind) : null,
      depType: dep.depType,
      dependents: dependents.get(dep.name) || 0,
      service: prefix,
    };
  });
}

// ---------- 基础设施镜像与工具链 ----------

async function loadComposeImages(root, stack) {
  const images = new Map();
  const skipSet = new Set(stack.scan.skipDirs);
  const composeFiles = Array.isArray(stack.infra.composeFiles) && stack.infra.composeFiles.length
    ? stack.infra.composeFiles
    : DEFAULT_STACK_CONFIG.infra.composeFiles;
  for (const dir of [root, ...(await listDirs(root, skipSet))]) {
    for (const name of composeFiles) {
      const text = await tryRead(path.join(dir, name));
      if (!text) continue;
      const rel = path.relative(root, dir) || '.';
      for (const line of text.split('\n')) {
        const match = line.match(/^\s*image:\s*["']?([^\s"'#]+)/);
        if (!match) continue;
        const ref = match[1];
        const slash = ref.lastIndexOf('/');
        const tagIndex = ref.lastIndexOf(':');
        if (tagIndex <= slash) continue;
        const repo = ref.slice(slash + 1, tagIndex);
        const tag = ref.slice(tagIndex + 1);
        if (!images.has(repo)) images.set(repo, { tag, files: [] });
        images.get(repo).files.push(path.posix.join(rel === '.' ? '' : rel, name));
      }
    }
  }
  return images;
}

async function loadToolchain(root, stack) {
  const out = [];
  const rootManifestRaw = await tryRead(path.join(root, 'package.json'));
  let rootManifest = null;
  if (rootManifestRaw) {
    try {
      rootManifest = JSON.parse(rootManifestRaw);
    } catch {
      rootManifest = null;
    }
  }
  const flags = stack.toolchains || DEFAULT_STACK_CONFIG.toolchains;
  const bunPin = flags.bun && rootManifest && typeof rootManifest.packageManager === 'string'
    ? (rootManifest.packageManager.match(/^bun@(.+)$/) || [])[1]
    : null;
  if (bunPin) {
    out.push({
      ecosystem: 'toolchain', name: 'bun', service: `${rootNameOf(root)} · 工具链`,
      manifest: 'package.json（packageManager）', lockfile: null, depType: 'prod',
      installed: bunPin, range: 'bun@' + bunPin, dependents: 0,
    });
  }
  const nodeMin = flags.node && rootManifest && rootManifest.engines && rootManifest.engines.node ? String(rootManifest.engines.node) : null;
  if (nodeMin) {
    out.push({
      ecosystem: 'toolchain', name: 'node（engines 下限）', service: `${rootNameOf(root)} · 工具链`,
      manifest: 'package.json（engines.node）', lockfile: null, depType: 'prod',
      installed: nodeMin, range: nodeMin, dependents: 0,
    });
  }
  const nvmrcRaw = flags.nvmrc ? await tryRead(path.join(root, '.nvmrc')) : null;
  const nvmrc = nvmrcRaw ? String(nvmrcRaw).trim() : '';
  if (nvmrc && !nodeMin) {
    out.push({
      ecosystem: 'toolchain', name: 'node（.nvmrc）', service: `${rootNameOf(root)} · 工具链`,
      manifest: '.nvmrc', lockfile: null, depType: 'prod',
      installed: nvmrc.replace(/^v/, ''), range: nvmrc, dependents: 0,
    });
  }
  const rustText = flags.rust ? await tryRead(path.join(root, 'rust-toolchain.toml')) : null;
  if (rustText) {
    const channel = rustText.match(/channel\s*=\s*"([^"]+)"/);
    if (channel) {
      out.push({
        ecosystem: 'toolchain', name: 'rust toolchain', service: `${rootNameOf(root)} · 工具链`,
        manifest: 'rust-toolchain.toml', lockfile: null, depType: 'prod',
        installed: channel[1], range: channel[1], dependents: 0,
      });
    }
  }
  return out;
}

// ---------- 用途证据：在项目源码里找真实引用 ----------

const USAGE_MAX_FILES = 2500;
const USAGE_MAX_HITS = 3;
const USAGE_SCAN_HITS = 6;
const USAGE_MAX_BYTES = 512 * 1024;

function escapeRegExp(text) {
  return String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export async function findUsageEvidence(options) {
  const { root, projectDir, name, ecosystem } = options || {};
  const exts = (options && Array.isArray(options.exts))
    ? options.exts
    : (DEFAULT_STACK_CONFIG.usage.exts[ecosystem] || null);
  if (!exts || typeof name !== 'string' || name === '') return { hits: [], scanned: 0 };
  const base = path.resolve(root, projectDir && projectDir !== '.' ? projectDir : '');
  const matcher = ecosystem === 'cargo'
    ? new RegExp('\\b' + escapeRegExp(name) + '::')
    : new RegExp('([\'"`])' + escapeRegExp(name) + '([\'"`/])');
  const rawHits = [];
  let scanned = 0;
  const isTestish = (file) => /(^|\/)(tests?|__tests__)\//.test(file) || /\.(test|spec)\.[jt]sx?$/.test(file);
  const nonTestCount = () => rawHits.filter((hit) => !isTestish(hit.file)).length;
  const queue = [{ dir: base, depth: 0 }];
  while (queue.length && nonTestCount() < USAGE_MAX_HITS && scanned < USAGE_MAX_FILES) {
    const { dir, depth } = queue.shift();
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (nonTestCount() >= USAGE_MAX_HITS || scanned >= USAGE_MAX_FILES) break;
      if (entry.name.startsWith('.')) continue;
      if (entry.isDirectory()) {
        if ((options.skipDirs ? options.skipDirs.has(entry.name) : false) || depth >= 4) continue;
        queue.push({ dir: path.join(dir, entry.name), depth: depth + 1 });
        continue;
      }
      const ext = path.extname(entry.name);
      if (!exts.includes(ext)) continue;
      const full = path.join(dir, entry.name);
      let info;
      try {
        info = await stat(full);
      } catch {
        continue;
      }
      if (info.size > USAGE_MAX_BYTES) continue;
      scanned += 1;
      let text;
      try {
        text = await readFile(full, 'utf8');
      } catch {
        continue;
      }
      const lines = text.split('\n');
      for (let i = 0; i < lines.length; i += 1) {
        const line = lines[i];
        if (!matcher.test(line)) continue;
        if (ecosystem === 'npm' && !/(^|[\s(=])(import|require|from)\b/.test(line)) continue;
        rawHits.push({ file: path.relative(root, full), line: line.trim().slice(0, 160) });
        if (nonTestCount() >= USAGE_MAX_HITS) break;
      }
    }
  }
  // 测试文件也算证据，但排到后面：优先给出真实业务代码里的用法。
  const hits = rawHits
    .slice()
    .sort((a, b) => Number(isTestish(a.file)) - Number(isTestish(b.file)) || a.file.length - b.file.length)
    .slice(0, USAGE_MAX_HITS);
  return { hits, scanned };
}

// ---------- 上游最新版 ----------

export function createLatestCache() {
  return new Map();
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
    return { ok: true, status: res.status, data: await res.json() };
  } catch (error) {
    return { ok: false, status: 0, error: error instanceof Error ? error.message : String(error) };
  } finally {
    clearTimeout(timer);
  }
}

async function cached(cache, key, loader, force) {
  const hit = cache.get(key);
  if (!force && hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.value;
  const value = await loader();
  cache.set(key, { at: Date.now(), value });
  return value;
}

const CACHE_TTL_MS = 6 * 60 * 60 * 1000;

export const LATEST_SOURCES = {
  npm: (name, force, cache) => cached(cache, `npm:${name}`, async () => {
    const res = await fetchJson('https://registry.npmjs.org/' + name.replace('/', '%2F') + '/latest');
    const version = res.ok && res.data && typeof res.data.version === 'string' ? res.data.version : null;
    const description = res.ok && res.data && typeof res.data.description === 'string' ? res.data.description : null;
    return version
      ? { version, source: 'npm registry', description }
      : { version: null, source: 'npm registry', error: res.error || `HTTP ${res.status}` };
  }, force),
  cargo: (name, force, cache) => cached(cache, `cargo:${name}`, async () => {
    const res = await fetchJson('https://crates.io/api/v1/crates/' + encodeURIComponent(name));
    const crate = res.ok && res.data ? res.data.crate : null;
    const version = crate ? crate.max_stable_version || crate.max_version : null;
    const description = crate && typeof crate.description === 'string' ? crate.description : null;
    return version
      ? { version, source: 'crates.io', description }
      : { version: null, source: 'crates.io', error: res.error || `HTTP ${res.status}` };
  }, force),
  endoflife: (product, force, cache) => cached(cache, `eol:${product}`, async () => {
    const res = await fetchJson('https://endoflife.date/api/' + product + '.json');
    if (!res.ok || !Array.isArray(res.data)) {
      return { ok: false, latest: null, cycles: [], error: res.error || `HTTP ${res.status}` };
    }
    let latest = null;
    let latestSem = null;
    for (const cycle of res.data) {
      const sem = parseVersion(String(cycle.latest || cycle.cycle || ''));
      if (!sem) continue;
      if (!latestSem || cmpVersion(sem, latestSem) > 0) {
        latestSem = sem;
        latest = { version: String(cycle.latest || cycle.cycle), cycle: String(cycle.cycle) };
      }
    }
    return { ok: true, latest, cycles: res.data };
  }, force),
  bun: (_name, force, cache) => cached(cache, 'npm:bun-cli', async () => {
    const res = await fetchJson('https://registry.npmjs.org/bun/latest');
    const version = res.ok && res.data ? res.data.version : null;
    return version
      ? { version, source: 'npm registry' }
      : { version: null, source: 'npm registry', error: res.error || `HTTP ${res.status}` };
  }, force),
  pypi: (name, force, cache) => cached(cache, `pypi:${name}`, async () => {
    const res = await fetchJson('https://pypi.org/pypi/' + encodeURIComponent(name) + '/json');
    const version = res.ok && res.data && res.data.info && typeof res.data.info.version === 'string' ? res.data.info.version : null;
    const description = res.ok && res.data && res.data.info && typeof res.data.info.summary === 'string' ? res.data.info.summary : null;
    return version
      ? { version, source: 'PyPI', description }
      : { version: null, source: 'PyPI', error: res.error || `HTTP ${res.status}` };
  }, force),
  goproxy: (name, force, cache) => cached(cache, `go:${name}`, async () => {
    const res = await fetchJson('https://proxy.golang.org/' + name.toLowerCase() + '/@latest');
    const version = res.ok && res.data && typeof res.data.Version === 'string' ? res.data.Version : null;
    return version
      ? { version, source: 'Go module proxy' }
      : { version: null, source: 'Go module proxy', error: res.error || `HTTP ${res.status}` };
  }, force),
  rustStable: (_name, force, cache) => cached(cache, 'rust:stable', async () => {
    const res = await fetchJson('https://api.github.com/repos/rust-lang/rust/releases/latest');
    const tag = res.ok && res.data ? String(res.data.tag_name || '').replace(/^v?rust-/, '') : null;
    return tag
      ? { version: tag, source: 'GitHub rust-lang/rust' }
      : { version: null, source: 'GitHub rust-lang/rust', error: res.error || `HTTP ${res.status}` };
  }, force),
};


// ---------- 差距与风险 ----------

export function gapOf(installed, latest) {
  const current = parseVersion(installed);
  const target = parseVersion(latest);
  if (!current || !target) return { kind: 'unknown', label: '无法比较', score: 0 };
  if (cmpVersion(target, current) <= 0) {
    return { kind: 'none', label: '已是最新', majorBehind: 0, minorBehind: 0, patchBehind: 0, score: 0 };
  }
  if (target.major !== current.major) {
    const behind = target.major - current.major;
    if (current.major === 0) {
      const label = target.major >= 1 ? '从 0.x 进入 1.x（破坏性）' : `落后 ${behind} 个 0.x 大跨度`;
      return {
        kind: 'breaking', label, majorBehind: behind,
        minorBehind: target.minor - current.minor, patchBehind: 0,
        score: Math.min(100, 80 + Math.max(0, behind - 1) * 5),
      };
    }
    return {
      kind: 'major', label: `落后 ${behind} 个大版本`, majorBehind: behind, minorBehind: 0, patchBehind: 0,
      score: Math.min(100, 85 + Math.max(0, behind - 1) * 5),
    };
  }
  if (target.minor !== current.minor) {
    const behind = target.minor - current.minor;
    if (current.major === 0) {
      return {
        kind: 'breaking', label: `0.x 跨小版本 ×${behind}`, majorBehind: 0, minorBehind: behind, patchBehind: 0,
        score: Math.min(100, 70 + Math.max(0, behind - 1) * 5),
      };
    }
    return {
      kind: 'minor', label: `落后 ${behind} 个小版本`, majorBehind: 0, minorBehind: behind, patchBehind: 0,
      score: Math.min(75, 45 + Math.max(0, behind - 1) * 8),
    };
  }
  const behind = target.patch - current.patch;
  return {
    kind: 'patch', label: behind > 0 ? `仅补丁 ×${behind}` : '仅补丁',
    majorBehind: 0, minorBehind: 0, patchBehind: Math.max(0, behind),
    score: Math.min(33, 15 + Math.max(0, behind - 1) * 3),
  };
}

export function riskOf(score, depType) {
  const adjusted = depType === 'dev' ? Math.round(score * 0.8) : score;
  if (adjusted >= 80) return { risk: 'high', score: adjusted };
  if (adjusted >= 45) return { risk: 'medium', score: adjusted };
  if (adjusted >= 10) return { risk: 'low', score: adjusted };
  return { risk: 'ok', score: adjusted };
}

const RISK_RANK = { high: 0, medium: 1, low: 2, ok: 3, types: 4, unknown: 5 };

export function sortComponents(components) {
  return components.slice().sort((a, b) => {
    const ra = RISK_RANK[a.risk] ?? 9;
    const rb = RISK_RANK[b.risk] ?? 9;
    if (ra !== rb) return ra - rb;
    if (b.score !== a.score) return b.score - a.score;
    return String(a.name).localeCompare(String(b.name));
  });
}

// ---------- 主入口 ----------

export async function scanRoots(options) {
  const opts = options || {};
  const roots = Array.isArray(opts.roots) && opts.roots.length ? opts.roots : [opts.root || process.cwd()];
  const force = !!opts.force;
  const offline = !!opts.offline;
  const cache = opts.cache || createLatestCache();
  const stack = opts.stack || stackFromConfig(opts.config);
  const errors = [];
  const components = [];

  const ecosystems = Array.isArray(stack.ecosystems) ? stack.ecosystems : [];
  for (const root of roots) {
    const npmProjects = ecosystems.includes('npm') ? await discoverNpmProjects(root, stack) : [];
    const cargoProjects = ecosystems.includes('cargo') ? await discoverCargoProjects(root, stack) : [];
    if (!npmProjects.length && !cargoProjects.length) {
      errors.push(`${root} 下没找到 package.json 或 Cargo.toml`);
    }

    for (const dir of npmProjects) {
      const list = await loadNpmProject(root, dir, stack);
      if (!list) errors.push(`读不到 ${path.join(root, dir)} 的 package.json`);
      for (const dep of list || []) components.push({ id: `npm:${root}:${dep.manifest}:${dep.name}`, ecosystem: 'npm', root, ...dep });
    }
    for (const dir of cargoProjects) {
      const list = await loadCargoProject(root, dir, stack);
      if (!list) errors.push(`读不到 ${path.join(root, dir)} 的 Cargo.toml`);
      for (const dep of list || []) components.push({ id: `cargo:${root}:${dep.manifest}:${dep.name}:${dep.depType}`, ecosystem: 'cargo', root, ...dep });
    }

    const images = stack.infra && stack.infra.enabled ? await loadComposeImages(root, stack) : new Map();
    for (const [repo, info] of images) {
      const product = stack.infra && stack.infra.products ? stack.infra.products[repo] : null;
      if (!product) {
        components.push({
          id: `infra:${root}:${repo}`, ecosystem: 'infra', root, name: repo,
          service: `${rootNameOf(root)} · 镜像`, manifest: info.files.join('、'), lockfile: null,
          depType: 'prod', installed: info.tag, range: info.tag, dependents: 0,
        });
        continue;
      }
      components.push({
        id: `infra:${root}:${repo}`, ecosystem: 'infra', root, name: repo, infraProduct: product,
        service: `${rootNameOf(root)} · 镜像`, manifest: info.files.join('、'), lockfile: null,
        depType: 'prod', installed: info.tag, range: info.tag, dependents: 0,
      });
    }

    for (const item of await loadToolchain(root, stack)) {
      components.push({ id: `toolchain:${root}:${item.name}`, ecosystem: 'toolchain', root, ...item });
    }
  }

  // 声明式生态适配器（go / python / c 及自定义）：按清单发现，按规则提取依赖
  const adapterList = adaptersFromConfig(stack).filter((a) => !['npm', 'cargo'].includes(a.id) && ecosystems.includes(a.id));
  for (const root of roots) for (const adapter of adapterList) {
    const skipSet = new Set(stack.scan.skipDirs);
    const queue = [{ dir: root, depth: 0 }];
    while (queue.length) {
      const { dir, depth } = queue.shift();
      let manifestName = null;
      let text = null;
      try {
        const names = await readdir(dir);
        manifestName = adapter.manifests.find((file) => names.includes(file)) || null;
        if (manifestName) text = await readFile(path.join(dir, manifestName), 'utf8');
      } catch {
        /* 读不了就跳过 */
      }
      if (text !== null) {
        const rel = path.relative(root, dir) || '.';
        const manifestRel = path.posix.join(rel === '.' ? '' : rel, manifestName);
        const deps = parseDependencies(text, adapter);
        for (const dep of deps) {
          components.push({
            id: `${adapter.id}:${root}:${manifestRel}:${dep.name}`,
            ecosystem: adapter.id,
            root,
            name: dep.name,
            range: null,
            installed: dep.version,
            rangeMatched: null,
            manifest: manifestRel,
            lockfile: manifestRel,
            depType: dep.depType === 'dev' ? 'dev' : 'prod',
            dependents: 0,
            service: rel === '.' ? rootNameOf(root) : rel,
          });
        }
      }
      if (depth >= stack.scan.depth) continue;
      for (const child of await listDirs(dir, skipSet)) queue.push({ dir: child, depth: depth + 1 });
    }
  }

  const adapterById = new Map(adaptersFromConfig(stack).map((a) => [a.id, a]));

  // 上游查询（offline 模式下跳过，便于 CI 与单测）
  const latestByKey = new Map();
  if (!offline) {
    await pool(uniq(components.filter((c) => c.ecosystem === 'npm').map((c) => c.name)), 8, async (name) => {
      latestByKey.set('npm:' + name, await LATEST_SOURCES.npm(name, force, cache));
    });
    await pool(uniq(components.filter((c) => c.ecosystem === 'cargo').map((c) => c.name)), 8, async (name) => {
      latestByKey.set('cargo:' + name, await LATEST_SOURCES.cargo(name, force, cache));
    });
    const upstreamGroups = new Map();
    for (const component of components) {
      const adapter = adapterById.get(component.ecosystem);
      if (!adapter || adapter.upstream === 'none') continue;
      const key = adapter.upstream + ':' + component.name;
      if (!upstreamGroups.has(key)) upstreamGroups.set(key, { source: adapter.upstream, name: component.name });
    }
    await pool(Array.from(upstreamGroups.values()), 8, async (item) => {
      const loader = LATEST_SOURCES[item.source];
      if (!loader) return;
      latestByKey.set(item.source + ':' + item.name, await loader(item.name, force, cache));
    });
  }

  for (const component of components) {
    let latest = {};
    if (!offline) {
    const adapter = adapterById.get(component.ecosystem);
    if (component.ecosystem === 'npm') {
      latest = latestByKey.get('npm:' + component.name) || {};
    } else if (component.ecosystem === 'cargo') {
      latest = latestByKey.get('cargo:' + component.name) || {};
    } else if (adapter && adapter.upstream === 'none') {
      latest = { version: null, source: adapter.label, error: '该生态没有公开的版本源，暂不做版本比对' };
    } else if (adapter && latestByKey.has(adapter.upstream + ':' + component.name)) {
      latest = latestByKey.get(adapter.upstream + ':' + component.name) || {};
    } else if (component.ecosystem === 'infra' && component.infraProduct) {
      const eol = await LATEST_SOURCES.endoflife(component.infraProduct, force, cache);
      latest = eol.ok && eol.latest
        ? { version: eol.latest.version, source: 'endoflife.date', cycles: eol.cycles }
        : { version: null, source: 'endoflife.date', error: eol.error || 'endoflife 查询失败', cycles: eol.cycles || [] };
    } else if (component.name === 'bun') {
      latest = await LATEST_SOURCES.bun(component.name, force, cache);
    } else if (component.name === 'rust toolchain') {
      latest = await LATEST_SOURCES.rustStable(component.name, force, cache);
    } else if (component.name.startsWith('node')) {
      const eol = await LATEST_SOURCES.endoflife('nodejs', force, cache);
      latest = eol.ok && eol.latest
        ? { version: eol.latest.version, source: 'endoflife.date', cycles: eol.cycles }
        : { version: null, source: 'endoflife.date', error: eol.error || 'endoflife 查询失败', cycles: eol.cycles || [] };
    } else {
      latest = {};
    }
    }
    component.latest = latest.version || null;
    component.latestSource = latest.source || '';
    component.latestError = latest.error || null;

    const graded = gradeComponent(component, latest);
    Object.assign(component, graded);
  }

  const sorted = sortComponents(components);
  const summary = { total: sorted.length, high: 0, medium: 0, low: 0, ok: 0, unknown: 0, types: 0, averageScore: 0 };
  let scoreSum = 0;
  for (const component of sorted) {
    summary[component.risk] = (summary[component.risk] || 0) + 1;
    scoreSum += component.score;
  }
  summary.averageScore = sorted.length ? Math.round(scoreSum / sorted.length) : 0;

  return { roots, checkedAt: new Date().toISOString(), summary, components: sorted, errors };
}

function gradeComponent(component, latest) {
  const installedSem = component.ecosystem === 'infra'
    ? versionFromTag(component.installed)
    : parseVersion(component.installed);
  const latestSem = parseVersion(latest && latest.version);
  const isTypes = component.ecosystem === 'npm' && component.name.startsWith('@types/');
  const comparable = !!(installedSem && latestSem);

  let gap;
  if (isTypes) {
    gap = { kind: 'types', label: '类型定义（跟随对应库大版本）', score: 0 };
  } else if (component.name === 'rust toolchain') {
    gap = { kind: 'pinned', label: '日期钉住的 nightly', score: 0 };
  } else if (component.name === 'node（.nvmrc）') {
    gap = { kind: 'pinned', label: '项目钉住的 Node 版本', score: 0 };
  } else if (comparable) {
    const installedText = component.ecosystem === 'infra'
      ? `${installedSem.major}.${installedSem.minor}.${installedSem.patch}`
      : component.installed;
    gap = gapOf(installedText, latest.version);
  } else {
    gap = { kind: 'unknown', label: '无法比较', score: 0 };
  }

  const graded = riskOf(gap.score, component.depType);
  let risk = isTypes ? 'types' : comparable ? graded.risk : 'unknown';
  let score = isTypes ? 0 : comparable ? graded.score : 0;
  let eolNote = null;

  // node engines 下限：不按版本距离算，按所在分支是否 EOL 算。
  if (component.name.startsWith('node（engines')) {
    const minSem = parseVersion(String(component.installed).replace(/^[>=^~\s]+/, ''));
    const cycles = Array.isArray(latest && latest.cycles) ? latest.cycles : [];
    const cycle = minSem ? cycles.find((c) => String(c.cycle) === String(minSem.major)) : null;
    if (!latestSem) {
      risk = 'unknown';
      score = 0;
      gap = { kind: 'unknown', label: '无法比较', score: 0 };
    } else if (minSem && latestSem && cycle && isPastDate(cycle.eol)) {
      risk = 'high';
      score = 90;
      gap = { kind: 'min', label: `Node ${minSem.major} 已 EOL（${cycle.eol}）`, score };
      eolNote = `Node ${minSem.major} 已停止支持（EOL ${cycle.eol}）`;
    } else if (minSem && latestSem && latestSem.major - minSem.major >= 2) {
      risk = 'low';
      score = 15;
      gap = { kind: 'min', label: `引擎下限 v${minSem.major}，上游最新 v${latestSem.major}（属策略选择）`, score };
    } else {
      risk = 'ok';
      score = 0;
      gap = { kind: 'min', label: '引擎下限接近当前版本', score };
    }
  }

  // 基础设施/运行时的 EOL 检测
  if (!eolNote && component.ecosystem === 'infra' && comparable) {
    const cycles = Array.isArray(latest && latest.cycles) ? latest.cycles : [];
    const cycle = cycles.find((c) => String(c.cycle) === String(installedSem.major));
    if (cycle && isPastDate(cycle.eol)) {
      eolNote = `当前 ${installedSem.major} 分支已停止支持（EOL ${cycle.eol}）`;
      risk = 'high';
      score = Math.max(score, 90);
    }
  }

  return {
    gap,
    score,
    risk,
    eol: !!eolNote,
    pkgSummary: latest && typeof latest.description === 'string' ? latest.description : null,
    advice: adviceFor(component, gap, latest, isTypes, eolNote),
    impact: impactFor(component),
    latest: (latest && latest.version) || null,
  };
}

function adviceFor(component, gap, latest, isTypes, eolNote) {
  const out = [];
  if (isTypes) {
    return [
      '@types 包的大版本跟随对应运行时/库（例如 @types/node 跟随 Node 大版本），与 registry latest 差几个大版本通常是正常的。',
      '只在对应运行时或库升大版本时一起升；平时按补丁跟住即可。',
    ];
  }
  if (eolNote) out.push(eolNote + '，优先升级到受支持分支。');
  if (gap.kind === 'unknown') {
    out.push('缺少可比对的上游版本：先确认包名与上游是否仍维护，再决定升级或替换。');
    if (component.latestError) out.push('上游查询失败：' + component.latestError);
    return out;
  }
  if (gap.kind === 'none' || gap.kind === 'pinned') {
    out.push('与上游最新版本一致（或按固定策略钉住），无需处理。');
    return out;
  }
  if (gap.kind === 'patch') {
    out.push('补丁级差距，一般是缺陷与安全修复，可直接在依赖锁文件里升级。');
  } else if (gap.kind === 'minor') {
    out.push('小版本差距，通常保持向后兼容；升前读一遍上游 CHANGELOG 的破坏性变更段落。');
  } else if (gap.kind === 'major' || gap.kind === 'breaking') {
    out.push('跨大版本，按破坏性升级处理：独立分支升级 → 跑全量测试 → 回归后再合入。');
  }
  if (component.dependents > 0) {
    out.push(`同锁文件内另有 ${component.dependents} 个包依赖它，升级后先跑全量依赖它们的测试面。`);
  }
  if (component.depType === 'dev') {
    out.push('仅开发/构建期依赖，不影响线上运行时；可按批次集中升级。');
  }
  return out;
}

function impactFor(component) {
  const lines = [];
  lines.push('声明位置：' + component.service + '（' + component.manifest + '）');
  if (component.installed == null) {
    lines.push('锁文件里没有解析到已安装版本：可能未安装或依赖被移除，需要先确认现状。');
  }
  if (component.dependents > 0) {
    lines.push(`间接依赖：同锁文件内 ${component.dependents} 个包引用它`);
  } else if (component.lockfile) {
    lines.push('间接依赖：锁文件内没有其他包引用它（直接依赖单点）');
  }
  lines.push(component.depType === 'dev'
    ? '作用范围：仅构建/测试期，不进运行时产物'
    : '作用范围：进入运行时（生产行为相关，升级需按发布流程）');
  if (component.ecosystem === 'infra') {
    lines.push('部署范围：docker-compose 本地集成环境；生产实际版本以部署读回为准');
  }
  if (component.ecosystem === 'toolchain' && String(component.name).startsWith('node')) {
    lines.push('注意：这是最低要求，不是当前实际运行版本');
  }
  return lines;
}

async function pool(items, limit, worker) {
  const results = new Array(items.length);
  let next = 0;
  const runners = new Array(Math.min(limit, items.length)).fill(0).map(async () => {
    for (;;) {
      const index = next;
      next += 1;
      if (index >= items.length) return;
      results[index] = await worker(items[index], index);
    }
  });
  await Promise.all(runners);
  return results;
}

function uniq(list) {
  return Array.from(new Set(list));
}
