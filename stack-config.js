// 技术栈知识配置：插件不硬编码"这个项目用什么"。
// 生态、清单/锁文件名、镜像→上游产品映射、工具链探测、扫描深度与跳过目录，
// 全部从这里解析：内置默认 → 插件 config.stack 覆盖 → 环境变量 PROJECT_OPS_STACK_CONFIG 再覆盖。
//
// 环境变量用法：PROJECT_OPS_STACK_CONFIG='{"infra":{"enabled":false}}'（JSON，深层合并）。

import process from 'node:process';

export const DEFAULT_STACK_CONFIG = {
  // 要扫哪些生态；不在列表里的整段跳过。
  ecosystems: ['npm', 'cargo', 'go', 'python', 'c'],
  // 热门榜只标记当前扫描实际命中的生态。自定义适配器可覆写语言别名。
  languages: { npm: ['JavaScript', 'TypeScript'], cargo: ['Rust'], go: ['Go'], python: ['Python'], c: ['C', 'C++'] },
  // 各生态的清单文件名（用于发现项目目录）。
  manifests: {
    npm: 'package.json',
    cargo: 'Cargo.toml',
  },
  // 各生态的锁文件，按顺序尝试；文件名以 bun.lock 结尾按 bun 格式解析，
  // 否则按 npm package-lock / cargo lock 解析。
  lockfiles: {
    npm: ['bun.lock', 'package-lock.json'],
    cargo: ['Cargo.lock'],
  },
  scan: {
    depth: 3,
    skipDirs: [
      'node_modules', '.git', '.jj', '.svn', 'dist', 'build', 'target', 'output', 'vendor',
      '.venv', 'venv', 'coverage', '.cache', '.next', '.nuxt', '__pycache__', 'migrations-applied-archive',
      // macOS 系统目录：扫描家目录时避免无意义遍历
      'Library', 'Applications', 'System', 'Volumes',
    ],
  },
  infra: {
    enabled: true,
    // docker-compose 文件名（在仓库根和一层子目录里找）。
    composeFiles: ['docker-compose.yml', 'docker-compose.yaml', 'compose.yml'],
    // 镜像名 → endoflife.date 产品 slug；映射之外的镜像标"未接入查询"。
    products: {
      postgres: 'postgresql',
      redis: 'redis',
      caddy: 'caddy',
      nginx: 'nginx',
      minio: 'minio',
      rabbitmq: 'rabbitmq',
    },
  },
  toolchains: {
    // 根 package.json 的 packageManager（bun@x.y.z）
    bun: true,
    // 根 package.json 的 engines.node
    node: true,
    // .nvmrc（engines.node 缺失时才读）
    nvmrc: true,
    // rust-toolchain.toml
    rust: true,
  },
  // 声明式适配器：enabled 控制内置的 go / python / c；custom 直接内联自定义适配器。
  adapters: {
    enabled: ['go', 'python', 'c'],
    custom: [],
  },
  // 认得但不是"可比对版本"的项目标记：命中时提示用户这类项目暂不支持版本比对，
  // 而不是笼统说"没找到清单"。可按需增删。
  recognize: ['Makefile', 'CMakeLists.txt', 'go.mod', 'pyproject.toml', 'pom.xml', 'build.gradle', 'Gemfile', 'composer.json'],
  // 源码引用扫描（AI 用途证据）接受的扩展名，按生态。
  usage: {
    exts: {
      npm: ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.mts', '.cts', '.vue', '.svelte'],
      cargo: ['.rs'],
    },
  },
};

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function mergeInto(base, patch) {
  const out = Array.isArray(base) ? base.slice() : { ...base };
  for (const [key, value] of Object.entries(patch || {})) {
    if (isPlainObject(value) && isPlainObject(out[key])) out[key] = mergeInto(out[key], value);
    else out[key] = value;
  }
  return out;
}

export function resolveStackConfig(...overrides) {
  let result = mergeInto(DEFAULT_STACK_CONFIG, {});
  for (const override of overrides) {
    if (!override) continue;
    if (typeof override === 'string') {
      let parsed;
      try {
        parsed = JSON.parse(override);
      } catch (error) {
        throw new Error('PROJECT_OPS_STACK_CONFIG 不是合法 JSON：' + (error instanceof Error ? error.message : String(error)));
      }
      if (!isPlainObject(parsed)) throw new Error('PROJECT_OPS_STACK_CONFIG 需要是 JSON 对象');
      result = mergeInto(result, parsed);
      continue;
    }
    if (!isPlainObject(override)) throw new Error('stack 配置需要是对象');
    result = mergeInto(result, override);
  }
  result.scan.skipDirs = Array.isArray(result.scan.skipDirs) ? result.scan.skipDirs : DEFAULT_STACK_CONFIG.scan.skipDirs;
  result.ecosystems = Array.isArray(result.ecosystems) && result.ecosystems.length ? result.ecosystems : DEFAULT_STACK_CONFIG.ecosystems;
  return result;
}

export function stackFromConfig(config) {
  const stackOverride = config && isPlainObject(config.stack) ? config.stack : null;
  const envRaw = typeof process.env.PROJECT_OPS_STACK_CONFIG === 'string' ? process.env.PROJECT_OPS_STACK_CONFIG.trim() : '';
  const parts = [];
  if (stackOverride) parts.push(stackOverride);
  if (envRaw) parts.push(envRaw);
  return resolveStackConfig(...parts);
}

export function projectLanguages(components, stack) {
  const result = new Set();
  for (const { ecosystem } of components) {
    const aliases = stack.languages?.[ecosystem];
    for (const name of Array.isArray(aliases) ? aliases : [ecosystem]) {
      if (typeof name === 'string' && name.trim()) result.add(name.trim().toLowerCase());
    }
  }
  return [...result];
}
