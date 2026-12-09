// 声明式生态适配器：把"某个语言/工具链怎么列依赖"写成数据规则，而不是 if/else 分支。
//
// 目标：
// - 内置适配器（go / python / c）走同一套引擎；
// - 用户/AI 可以新增适配器（配置或 ~/.dsh/project-ops/adapters.json），无需改代码；
// - 通用规则（版本比较、风险分级、上游查询、AI 用途证据）与语言无关。
//
// 规则格式（kind: 'lines'）：
//   manifests: ['go.mod']                 出现这些文件即认为是该生态的项目
//   upstream:  'goproxy' | 'pypi' | 'none' 上游版本源（引擎内固定枚举，避免任意代码）
//   rules: [{
//     sectionStart?: '^\\[packages\\]$'     只在某个区块内生效（可选）
//     sectionEnd?:   '^\\['
//     pattern:       '^([\\w./-]+)\\s+v?([\\d][\\w.+-]*)'
//     nameGroup: 1, versionGroup: 2, dev?: false
//   }]
//
// 安全边界：正则只允许在文件行上运行，长度受限；适配器不含任何可执行代码。

export const BUILTIN_ADAPTERS = [
  {
    id: 'go',
    label: 'Go',
    upstream: 'goproxy',
    manifests: ['go.mod'],
    rules: [
      {
        pattern: '^require\\s+([\\w./-]+)\\s+v?([0-9][\\w.+-]*)',
        nameGroup: 1,
        versionGroup: 2,
      },
      {
        // indirect 依赖同样算依赖，但标成传递依赖，风险口径更保守（排在通用块规则前）
        sectionStart: '^require\\s*\\($',
        sectionEnd: '^\\)$',
        pattern: '^\\s*([\\w./-]+)\\s+v?([0-9][\\w.+-]*)\\s+//\\s+indirect',
        nameGroup: 1,
        versionGroup: 2,
        depType: 'indirect',
      },
      {
        sectionStart: '^require\\s*\\($',
        sectionEnd: '^\\)$',
        pattern: '^\\s*([\\w./-]+)\\s+v?([0-9][\\w.+-]*)',
        nameGroup: 1,
        versionGroup: 2,
      },
    ],
  },
  {
    id: 'python',
    label: 'Python',
    upstream: 'pypi',
    manifests: ['requirements.txt', 'pyproject.toml', 'Pipfile', 'setup.py'],
    rules: [
      {
        // requirements.txt: package==1.2.3 / package>=1.2（后者无法确定已装版本，跳过）
        pattern: '^\\s*([A-Za-z0-9][A-Za-z0-9._-]*)\\s*==\\s*([0-9][\\w.*+-]*)',
        nameGroup: 1,
        versionGroup: 2,
      },
      {
        // poetry: [tool.poetry.dependencies] 下 name = "1.2.3" 或 "^1.2"；python 是解释器版本，不是依赖
        sectionStart: '^\\[tool\\.poetry\\.dependencies\\]$',
        sectionEnd: '^\\[',
        pattern: '^\\s*([A-Za-z0-9][A-Za-z0-9._-]*)\\s*=\\s*"\\s*[=~^<>\\s]*([0-9][^"]*)"',
        nameGroup: 1,
        versionGroup: 2,
        ignoreNames: ['python'],
      },
      {
        // Pipfile: [packages] 下 name = "==1.2.3"
        sectionStart: '^\\[packages\\]$',
        sectionEnd: '^\\[',
        pattern: '^\\s*([A-Za-z0-9][A-Za-z0-9._-]*)\\s*=\\s*"[=~>]*\\s*([0-9][^"]*)"',
        nameGroup: 1,
        versionGroup: 2,
      },
    ],
  },
  {
    id: 'c',
    label: 'C / C++',
    upstream: 'none',
    manifests: ['conanfile.txt', 'CMakeLists.txt', 'vcpkg.json'],
    rules: [
      {
        // conanfile.txt: [requires] 下 name/1.2.3
        sectionStart: '^\\[requires\\]$',
        sectionEnd: '^\\[',
        pattern: '^\\s*([A-Za-z0-9][A-Za-z0-9._+-]*)/([0-9][\\w.+-]*)',
        nameGroup: 1,
        versionGroup: 2,
      },
      {
        // CMakeLists: find_package(Foo 1.2 REQUIRED)
        pattern: 'find_package\\s*\\(\\s*([A-Za-z0-9_][A-Za-z0-9_.-]*)\\s+([0-9][0-9.]*)',
        nameGroup: 1,
        versionGroup: 2,
      },
    ],
  },
];

const MAX_PATTERN_LENGTH = 200;

export function escapeRegExp(text) {
  return String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function compile(pattern, label) {
  if (typeof pattern !== 'string' || pattern === '') throw new Error(label + '：pattern 不能为空');
  if (pattern.length > MAX_PATTERN_LENGTH) throw new Error(label + '：pattern 太长（上限 ' + MAX_PATTERN_LENGTH + '）');
  try {
    return new RegExp(pattern);
  } catch (error) {
    throw new Error(label + '：正则无效（' + (error instanceof Error ? error.message : String(error)) + '）');
  }
}

// 校验适配器结构；返回规范化后的副本。
export function validateAdapter(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('适配器需要是对象');
  const id = typeof input.id === 'string' ? input.id.trim() : '';
  if (!/^[a-z0-9][a-z0-9-]{0,31}$/.test(id)) throw new Error('适配器 id 只能是小写字母、数字、连字符（1-32 位）');
  const label = typeof input.label === 'string' && input.label.trim() ? input.label.trim() : id;
  const manifests = Array.isArray(input.manifests) ? input.manifests.filter((m) => typeof m === 'string' && m.trim() !== '') : [];
  if (!manifests.length) throw new Error('适配器至少需要一个 manifests 文件名');
  const upstream = ['npm', 'crates', 'pypi', 'goproxy', 'endoflife', 'none'].includes(input.upstream) ? input.upstream : 'none';
  const rules = Array.isArray(input.rules) ? input.rules : [];
  if (!rules.length) throw new Error('适配器至少需要一条提取规则');
  const normalizedRules = rules.map((rule, index) => {
    const at = 'rules[' + index + ']';
    const pattern = compile(rule && rule.pattern, at);
    const nameGroup = Number(rule && rule.nameGroup);
    if (!Number.isInteger(nameGroup) || nameGroup < 1) throw new Error(at + '：nameGroup 需要是正整数组号');
    const versionGroup = rule && rule.versionGroup !== undefined ? Number(rule.versionGroup) : null;
    if (versionGroup !== null && (!Number.isInteger(versionGroup) || versionGroup < 1)) {
      throw new Error(at + '：versionGroup 需要是正整数组号');
    }
    const sectionStart = rule && rule.sectionStart ? compile(rule.sectionStart, at + '.sectionStart') : null;
    const sectionEnd = rule && rule.sectionEnd ? compile(rule.sectionEnd, at + '.sectionEnd') : null;
    return {
      pattern: pattern.source,
      nameGroup,
      versionGroup,
      sectionStart: sectionStart ? sectionStart.source : null,
      sectionEnd: sectionEnd ? sectionEnd.source : null,
      depType: rule && rule.depType === 'dev' ? 'dev' : rule && rule.depType === 'indirect' ? 'indirect' : 'prod',
      ignoreNames: Array.isArray(rule && rule.ignoreNames) ? rule.ignoreNames.filter((n) => typeof n === 'string' && n).slice(0, 20) : [],
    };
  });
  return { id, label, upstream, manifests, rules: normalizedRules, kind: 'lines' };
}

// 用规则解析一份清单文本。
export function parseDependencies(text, adapter) {
  const rules = adapter.rules.map((rule) => ({
    pattern: new RegExp(rule.pattern),
    nameGroup: rule.nameGroup,
    versionGroup: rule.versionGroup,
    sectionStart: rule.sectionStart ? new RegExp(rule.sectionStart) : null,
    sectionEnd: rule.sectionEnd ? new RegExp(rule.sectionEnd) : null,
    depType: rule.depType || 'prod',
    ignoreNames: Array.isArray(rule.ignoreNames) ? rule.ignoreNames : [],
  }));
  const seen = new Map();
  const lines = String(text).split('\n').slice(0, 20000);
  for (const rule of rules) {
    let inSection = !rule.sectionStart;
    for (const rawLine of lines) {
      const line = rawLine.replace(/#.*$/, '').replace(/\s+/g, ' ').trim();
      if (!line) continue;
      if (rule.sectionStart) {
        if (!inSection && rule.sectionStart.test(rawLine)) {
          inSection = true;
          continue;
        }
        if (inSection && rule.sectionEnd && rule.sectionEnd.test(rawLine)) {
          inSection = false;
          continue;
        }
        if (!inSection) continue;
      }
      const match = rule.pattern.exec(rawLine);
      if (!match) continue;
      const name = (match[rule.nameGroup] || '').trim();
      if (!name) continue;
      if (rule.ignoreNames.length && rule.ignoreNames.includes(name.toLowerCase())) continue;
      const rawVersion = rule.versionGroup ? (match[rule.versionGroup] || '').trim() : '';
      const version = normalizeVersion(rawVersion);
      const key = name + '@' + (version || 'unknown');
      if (seen.has(key)) continue;
      seen.set(key, { name, version, depType: rule.depType });
    }
  }
  return Array.from(seen.values());
}

// 各语言常见版本写法归一化；无法确定就返回 null（宁可 Unknown，不猜）。
export function normalizeVersion(raw) {
  if (typeof raw !== 'string') return null;
  let text = raw.trim();
  if (!text) return null;
  text = text.replace(/^v/, '');
  text = text.replace(/^[=~^<>\s]+/, '');
  // python: 1.2.* / 1.2.x → 取到具体能比较的部分
  // Go 的伪版本（0.0.0-20240101000000-abcdef）没有可比语义，标记为未知
  if (/^\d+\.\d+\.\d+-\d{14}-[0-9a-f]+$/i.test(text)) return null;
  text = text.replace(/\.\*$/, '').replace(/\.x$/, '');
  const match = text.match(/^(\d+(?:\.\d+){0,2})(?:[-+][0-9A-Za-z.+*-]+)?$/);
  if (!match) return null;
  return match[1];
}

// ---------- 自定义适配器（配置 + AI 保存） ----------

export function adaptersFromConfig(stack) {
  const list = [];
  for (const adapter of BUILTIN_ADAPTERS) {
    if (!stack || !stack.adapters || !Array.isArray(stack.adapters.enabled)) {
      list.push(adapter);
      continue;
    }
    if (stack.adapters.enabled.includes(adapter.id)) list.push(adapter);
  }
  const custom = stack && stack.adapters && Array.isArray(stack.adapters.custom) ? stack.adapters.custom : [];
  for (const candidate of custom) {
    try {
      list.push(validateAdapter(candidate));
    } catch {
      /* 配置里写错的自定义适配器跳过，由上层记录 */
    }
  }
  return list;
}

