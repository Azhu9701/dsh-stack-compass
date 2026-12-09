# 贡献指南

感谢你愿意改进 `dsh-project-ops`。这个插件的目标很窄：**把版本差距讲清楚，不制造噪音**。请围绕这一点提改动。

## 开发环境

- Node.js ≥ 20，无需构建工具；插件是纯 ESM。
- 安装到本地 DSH 后，改 `client.js` 可热重载前端；改 `index.js` / `scanner.js`、`ai.js` 需要重新加载插件（或用 DSH 自带的重启/刷新方式）。

```bash
node --check index.js && node --check scanner.js && node --check ai.js && node --check client.js
node --test test/
node examples/scan-cli.mjs fixtures/sample-repo --offline
```

## 项目选择与状态

项目由用户手动确认，存在 `~/.dsh/project-ops/state.json`；远程仓库浅克隆到 `~/.dsh/project-ops/repos` 下。不要加"自动扫描某目录"的默认行为，也不要扩大允许的仓库站点白名单而不写测试。单测里可以用 `PROJECT_OPS_STATE_DIR` 指向临时目录。

## 设计约束（请先读）

1. **Unknown > Guess**：拿不到版本就标 `unknown` 并说明原因，不填默认值、不用字符串相似度猜。
2. **当前版本只认锁文件/清单**：`package.json` 的 semver 范围不是已安装版本，不能拿来当现状。
3. **风险分可复现**：分数只由差距幅度与依赖类型决定；改规则要同时改文档与测试。
4. **AI 输出是观点**：不得在 UI 里把模型结论写成事实；提示词不得编造发布说明。
5. **不做黑箱**：新增数据源必须写清来源，接口失败要在界面里可见。

## 新增一个上游数据源

在 `scanner.js` 的 `LATEST_SOURCES` 里加一个 `(name, force, cache) => Promise<{ version, source, error? }>`：

```js
pypi: (name, force, cache) => cached(cache, `pypi:${name}`, async () => {
  const res = await fetchJson(`https://pypi.org/pypi/${name}/json`);
  // 返回 { version, source: 'PyPI' } 或 { version: null, source: 'PyPI', error }
}, force),
```

然后在 `scanRoots` 里把对应的组件接到这个源，并在 `gradeComponent` 里决定差距语义（例如 Python 的预发布版本要不要参与比较）。

## 新增一个生态（首选：声明式适配器）

多数语言只需要在 `adapters.js` 的 `BUILTIN_ADAPTERS` 里加一条规则数据（清单文件名、逐行正则、捕获组、可选区块、上游源），不需要写解析代码：

```js
{
  id: 'dart',
  label: 'Dart / Flutter',
  upstream: 'none',
  manifests: ['pubspec.yaml'],
  rules: [{ pattern: '^\\s{2}([a-z_]+):\\s*([0-9][\\d.]*)', nameGroup: 1, versionGroup: 2,
            sectionStart: '^dependencies:$', sectionEnd: '^\\w' }],
}
```

规则会经过 `validateAdapter` 校验（id 格式、正则编译、长度上限），并必须有 dry-run 测试证明能提取出依赖。需要新的上游源时，在 `LATEST_SOURCES` 里加一个 `(name, force, cache) => { version, source }`，并在适配器的 `upstream` 里引用。

只有在"需要解析锁文件/多行结构"时才写结构化解析器（参考 npm / Cargo 两条路径）。

## 新增一个生态（需要完整解析时）

1. `discover*Projects(root)`：找到项目目录。
2. `load*Project(root, dir)`：解析清单与锁文件，返回统一结构（`name`、`installed`、`range`、`manifest`、`lockfile`、`depType`、`dependents`、`service`）。
3. 在 `scanRoots` 里挂上、在 `gradeComponent` 里处理特殊语义。
4. 在 `fixtures/` 加一个最小仓库夹具，并在 `test/scanner.test.mjs` 里断言：
   - 当前版本取自锁文件而不是范围；
   - 依赖类型与引用数正确；
   - 离线模式下是 `unknown` 而不是瞎猜。

## 新增镜像上游版本

`INFRA_PRODUCTS` 加映射（镜像名 → endoflife.date 的 product slug）；endoflife 没有的产品，就在 `LATEST_SOURCES` 里单独写适配器。

## 新增数据源（以热门榜为例）

抓取类数据源请遵守三条：按日期落快照、当天不重复抓、失败时明确报错或标注回落口径。解析逻辑抽成纯函数（`parseTrendingHtml`），在 `fixtures/` 放一份精简 HTML 夹具，测试只断言真实字段，不联网。上游站点结构可能变化，解析失败要有回落或明确错误，不能拿旧快照冒充今天。

## 提交与 PR

- 提交信息用 Conventional Commits：`feat: …`、`fix: …`、`docs: …`、`test: …`。
- 一个 PR 一件事；改行为要带测试，改规则要带文档。
- PR 描述里写清：改了什么、为什么、怎么验证的（贴命令输出）。
- 不要在代码或示例里提交真实密钥、内网地址和私有仓库路径。

## 报告问题

请附上：

- 你的仓库形态（包管理器、是否有锁文件、monorepo 还是单包）；
- 面板里的组件名与「数据来源」那一行；
- 如果涉及解析错误，附最小可复现的 `package.json` / `Cargo.toml` 片段（脱敏）。

## 行为准则

就事论事，不人身攻击；对事不对人。维护者保留合并与否的决定权。