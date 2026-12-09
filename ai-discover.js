// AI 生态探索：遇到插件不认识的清单文件时，让模型读候选文件、提出一个
// 声明式适配器（JSON 规则），本地先 dry-run 验证能提取出依赖，再由用户确认保存。
//
// 约束：
// - 模型只能提出数据规则，不能执行代码；规则在 adapters.js 里校验并试跑。
// - dry-run 提取不到依赖就重试一次，仍失败则报错，不保存半成品。
// - 保存落在 ~/.dsh/project-ops/adapters.json；与仓库代码无关，可随时删。

import path from 'node:path';
import { mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import { runJsonPrompt } from './ai.js';
import { parseDependencies, validateAdapter } from './adapters.js';
import { stateDir } from './project.js';

const CANDIDATE_FILES = [
  'go.mod', 'go.sum', 'requirements.txt', 'pyproject.toml', 'Pipfile', 'setup.py', 'setup.cfg',
  'conanfile.txt', 'conanfile.py', 'vcpkg.json', 'CMakeLists.txt', 'Makefile',
  'pom.xml', 'build.gradle', 'build.gradle.kts', 'Gemfile', 'composer.json', 'mix.exs',
  'package.json', 'bun.lock', 'package-lock.json', 'Cargo.toml', 'Cargo.lock', 'deno.json', 'pubspec.yaml',
];
const MAX_FILES = 8;
const MAX_LINES = 120;
const MAX_BYTES = 64 * 1024;

const PROBE_SYSTEM = [
  '你是构建系统专家。用户给出一批候选清单文件（含路径与开头若干行），你要为其中一种生态提出一个"声明式适配器"。',
  '适配器必须是严格 JSON，遵守以下结构：',
  '{"id":"小写字母数字连字符","label":"展示名","manifests":["清单文件名"],"upstream":"pypi|goproxy|crates|npm|endoflife|none","rules":[{"pattern":"正则","nameGroup":1,"versionGroup":2,"sectionStart":"可选：区块开始正则","sectionEnd":"可选：区块结束正则","depType":"prod|dev|indirect","ignoreNames":["可选的忽略名"]}]}',
  '规则约束：pattern 是逐行匹配的正则（最多 200 字符），nameGroup/versionGroup 是捕获组号；只在真正有依赖与版本的文件上提规则；不确定上游源就用 none。',
  '不要编造文件名；manifests 必须来自给出的候选文件。只输出 JSON，不要解释文字。',
].join('\n');

function insideAllowed(file) {
  return file && !file.split(/[\\/]/).some((segment) => segment === '..');
}

async function readCandidate(root, rel) {
  const full = path.join(root, rel);
  try {
    const info = await stat(full);
    if (!info.isFile() || info.size > MAX_BYTES) return null;
    const text = await readFile(full, 'utf8');
    const lines = text.split('\n').slice(0, MAX_LINES).join('\n');
    return { file: rel, lines: lines.slice(0, 8000) };
  } catch {
    return null;
  }
}

async function collectCandidates(root) {
  const found = [];
  const dirs = [''];
  try {
    for (const entry of await readdir(root, { withFileTypes: true })) {
      if (entry.isDirectory() && !entry.name.startsWith('.') && entry.name !== 'node_modules' && found.length < 40) {
        dirs.push(entry.name);
      }
    }
  } catch {
    /* 忽略 */
  }
  for (const dir of dirs) {
    let names = [];
    try {
      names = await readdir(path.join(root, dir));
    } catch {
      continue;
    }
    for (const name of CANDIDATE_FILES) {
      if (!names.includes(name)) continue;
      const rel = dir ? path.join(dir, name) : name;
      if (!insideAllowed(rel)) continue;
      const candidate = await readCandidate(root, rel);
      if (candidate) found.push(candidate);
      if (found.length >= MAX_FILES) return found;
    }
  }
  return found;
}

function dryRun(adapter, candidates) {
  const matched = [];
  let total = 0;
  for (const candidate of candidates) {
    const base = path.basename(candidate.file);
    if (!adapter.manifests.includes(base)) continue;
    const deps = parseDependencies(candidate.lines, adapter);
    if (!deps.length) continue;
    total += deps.length;
    matched.push({ file: candidate.file, deps: deps.slice(0, 12) });
  }
  return { matched, total };
}

export async function probeEcosystem(ctx, config, target) {
  const root = path.resolve(target);
  const candidates = await collectCandidates(root);
  if (!candidates.length) {
    throw new Error('这个目录下没有可识别的清单文件（看了 go.mod、requirements.txt、CMakeLists.txt、pyproject.toml 等）');
  }

  const prompt = '候选文件（JSON，路径 + 开头若干行）：\n' + JSON.stringify(candidates, null, 2);
  let lastError = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const { parsed, route } = await runJsonPrompt(ctx, config, PROBE_SYSTEM, prompt, { maxTokens: 1600 });
    let adapter;
    try {
      adapter = validateAdapter(parsed);
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error));
      continue;
    }
    const result = dryRun(adapter, candidates);
    if (result.total === 0) {
      lastError = new Error('AI 给的规则在候选文件里提取不到依赖');
      continue;
    }
    return {
      adapter,
      files: candidates.map((c) => c.file),
      matched: result.matched,
      total: result.total,
      model: route,
      generatedAt: new Date().toISOString(),
    };
  }
  throw lastError || new Error('AI 没有给出可用的适配器');
}

function adaptersPath() {
  return path.join(stateDir(), 'adapters.json');
}

export async function loadUserAdapters() {
  try {
    const raw = await readFile(adaptersPath(), 'utf8');
    const parsed = JSON.parse(raw);
    const list = Array.isArray(parsed && parsed.adapters) ? parsed.adapters : [];
    const valid = [];
    for (const item of list) {
      try {
        valid.push(validateAdapter(item));
      } catch {
        /* 存坏的条目跳过 */
      }
    }
    return valid;
  } catch {
    return [];
  }
}

export async function saveUserAdapter(input) {
  const adapter = validateAdapter(input);
  const current = await loadUserAdapters();
  const next = current.filter((item) => item.id !== adapter.id);
  next.push(adapter);
  await mkdir(stateDir(), { recursive: true });
  await writeFile(adaptersPath(), JSON.stringify({ adapters: next }, null, 2), 'utf8');
  return { adapter, adapters: next };
}

export async function removeUserAdapter(id) {
  const current = await loadUserAdapters();
  const next = current.filter((item) => item.id !== id);
  await mkdir(stateDir(), { recursive: true });
  await writeFile(adaptersPath(), JSON.stringify({ adapters: next }, null, 2), 'utf8');
  return next;
}