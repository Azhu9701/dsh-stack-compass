// DSH 工作区发现：读 DSH 自己给每个会话存的工程缓存（session_projcache），
// 提取正在开发的目录，作为"点一下就能选"的项目选项。
//
// 只读：读取每个会话文件的前 8KB 里的 cwd 字段 + 文件修改时间，不解析整份会话。
// 不读聊天内容、不读凭据；跳过 DSH 内部目录与不存在的路径。

import path from 'node:path';
import os from 'node:os';
import { open, readdir, readFile, stat } from 'node:fs/promises';

const HEAD_BYTES = 8 * 1024;
const CACHE_TTL_MS = 60 * 1000;
const MANIFEST_FILES = ['package.json', 'Cargo.toml', 'go.mod', 'requirements.txt', 'pyproject.toml', 'CMakeLists.txt', 'conanfile.txt', 'Pipfile'];

let cached = null;

export function projcacheDir() {
  return process.env.PROJECT_OPS_SESSION_DIR || path.join(os.homedir(), '.dsh', 'storages', 'session_projcache', 'sessions');
}

async function readCwd(file) {
  let handle;
  try {
    handle = await open(file, 'r');
    const buffer = Buffer.alloc(HEAD_BYTES);
    const { bytesRead } = await handle.read(buffer, 0, HEAD_BYTES, 0);
    const head = buffer.subarray(0, bytesRead).toString('utf8');
    const match = head.match(/"cwd"\s*:\s*"((?:[^"\\]|\\.)+)"/);
    if (!match) return null;
    return JSON.parse('"' + match[1] + '"');
  } catch {
    return null;
  } finally {
    if (handle) await handle.close().catch(() => {});
  }
}

async function hasManifest(dir) {
  try {
    const names = await readdir(dir);
    return MANIFEST_FILES.some((file) => names.includes(file));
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

export async function listDshWorkspaces(options) {
  const opts = options || {};
  if (!opts.force && cached && Date.now() - cached.at < CACHE_TTL_MS) {
    return { ...cached.value, cached: true };
  }

  const dir = projcacheDir();
  let names = [];
  try {
    names = await readdir(dir);
  } catch {
    return { workspaces: [], source: dir, error: '读不到 DSH 会话缓存：' + dir, cached: false };
  }
  const files = names.filter((name) => name.endsWith('.json'));
  const byPath = new Map();

  // 从最新会话开始扫，命中足够的独立工作区就停，避免每次都遍历上千个文件。
  const entries = [];
  for (const name of files) {
    const full = path.join(dir, name);
    try {
      const info = await stat(full);
      entries.push({ full, mtime: info.mtimeMs });
    } catch {
      /* 跳过 */
    }
  }
  entries.sort((a, b) => b.mtime - a.mtime);

  for (const entry of entries) {
    const cwd = await readCwd(entry.full);
    if (!cwd || !path.isAbsolute(cwd)) continue;
    if (cwd.startsWith(path.join(os.homedir(), '.dsh'))) continue;
    const existing = byPath.get(cwd);
    if (existing) {
      existing.sessions += 1;
      existing.lastActiveAt = Math.max(existing.lastActiveAt, entry.mtime);
      continue;
    }
    byPath.set(cwd, { path: cwd, name: path.basename(cwd) || cwd, sessions: 1, lastActiveAt: entry.mtime });
    if (byPath.size >= 120) break;
  }

  const workspaces = [];
  for (const item of byPath.values()) {
    if (!(await existsDir(item.path))) continue;
    workspaces.push({
      ...item,
      lastActiveAt: new Date(item.lastActiveAt).toISOString(),
      detected: await hasManifest(item.path),
    });
  }
  workspaces.sort((a, b) => Number(b.detected) - Number(a.detected) || String(b.lastActiveAt).localeCompare(String(a.lastActiveAt)));

  const value = { workspaces, source: dir, cached: false };
  cached = { at: Date.now(), value };
  return value;
}