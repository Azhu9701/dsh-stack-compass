# dsh-project-ops · 技术栈雷达

给 DeepSeek Harness（DSH）用的项目运维插件：把仓库里的依赖、运行时和基础设施镜像版本摊开，对比上游最新版，按风险排好序，并让模型解读「升上去有什么好处、会踩什么坑」。

不开新的构建流程、不联网写任何东西、不需要额外密钥：版本读你仓库的锁文件，最新版查公开接口，AI 走 DSH 已经配置好的模型。

## 它能做什么

- **一眼看出哪些组件该升级**：卡片用颜色 + 进度条表示差距等级，分数就是缺口大小。
- **按风险排序和筛选**：风险、落后幅度、名称、服务四种排序；风险 chips、服务下拉、搜索、隐藏已最新。
- **点卡片看建议与影响范围**：差距是怎么算出来的、会影响到哪个服务、同一个锁文件里还有多少包依赖它。
- **AI 解读好处与风险**：用 DSH 当前模型分析这个组件升级的收益、风险与行动建议；没有可用模型时明确提示，不静默降级。
- **两种卡片密度**：默认紧凑视图，适合一屏扫很多组件；也可以切成舒适视图。

## 安装

1. 确认 DSH 版本支持第三方插件（本插件不需要编译，纯 ESM JS）。
2. 在 DSH 里打开 **插件 → 添加插件 → 选择本地目录**，指向本仓库根目录；或让 Agent 执行：

   ```text
   plugin_manager(action: "install_bundle", target: "/absolute/path/to/dsh-project-ops")
   ```

3. 侧栏出现 **项目运维**，点进去就是技术栈雷达。

## 第一次打开：手动选择项目

插件**不会**按配置目录自动扫描。打开面板时先进入选择页：

1. 选「本地目录」或「远程仓库」；
2. 本地目录可以直接点「浏览文件夹」逐层进入（会标出哪些文件夹含 npm / Cargo / compose），也可以手打绝对路径；远程仓库填 https 地址；
3. 点「校验」；
4. 预览里确认项目名、路径、检测到的 npm / Cargo / compose 清单；
5. 点「确认并开始扫描」才真正拉数据。

选错随时点右上角「切换项目」。选择结果存在 `~/.dsh/project-ops/state.json`，重启后仍然有效。

- **本地目录**：必须是绝对路径，且向下 3 层内能找到 `package.json` 或 `Cargo.toml`。
- **远程仓库**：只接受 https 地址（github.com、gitee.com、gitlab.com、codeberg.org、bitbucket.org），浅克隆到 `~/.dsh/project-ops/repos/<host>/<owner>/<repo>`；已存在时执行 `git pull --ff-only` 更新。只读解析，不执行仓库里的脚本。

## 一键掌握现状

进入项目后，点右上角「AI 分析现状」：插件把组件总数、风险分布、按服务的分布、风险分最高的组件和已 EOL 的分支交给模型，一次性给出：

- **总评**：多少组件要动、最重的风险是什么；
- **优先处理**：2–5 个先动的组件，每条带原因和第一步动作；
- **跨组件观察**：例如同一服务普遍落后、0.x 依赖偏多；
- **可以暂缓**：明确不用动的部分和理由。

分析基于事实清单，不是发布说明；具体行为仍以官方 CHANGELOG 和测试为准。

## 配置

插件读取宿主行配置里的 `config`：

```yaml
# 自己的 profile patch 层，覆盖同一 id
- id: project-ops
  config:
    roots:
      - /Users/you/code/your-repo
```

- `roots`：**只作为选择页的建议项**（点一下填进输入框），不再自动扫描；想省事可以先在这里列几个常用仓库。
- `allowedHosts`（可选）：额外允许的 https 仓库站点，例如 `['git.example.com']`。
- `stack`（可选）：技术栈知识，见下一节。不填就用内置默认（npm / Cargo / compose / 工具链）。

### 技术栈知识从配置读，不写死在代码里

要扫哪些生态、清单和锁文件叫什么、镜像对应哪个上游产品、探测哪些工具链文件、扫描多深、跳过哪些目录，都可以覆盖；环境变量 `PROJECT_OPS_STACK_CONFIG`（JSON）优先级最高，适合 CI：

```yaml
- id: project-ops
  config:
    roots: ['/Users/you/code/app']
    stack:
      ecosystems: ['npm', 'cargo']
      manifests:
        npm: package.json
        cargo: Cargo.toml
      lockfiles:
        npm: [bun.lock, package-lock.json]
        cargo: [Cargo.lock]
      scan:
        depth: 3
        skipDirs: [node_modules, .git, dist, build, target]
      infra:
        enabled: true
        composeFiles: [docker-compose.yml, compose.yml]
        products:
          postgres: postgresql
          redis: redis
          your-db: your-product-slug   # endoflife.date 的 slug
      toolchains:
        bun: true
        node: true
        nvmrc: true
        rust: true
      usage:
        exts:
          npm: ['.ts', '.tsx', '.js', '.jsx']
          cargo: ['.rs']
```

```bash
# 临时关掉基础设施与工具链探测（CI 里只比对依赖）
PROJECT_OPS_STACK_CONFIG='{"infra":{"enabled":false},"toolchains":{"rust":false}}'   node examples/scan-cli.mjs /path/to/repo --offline
```

命令行的 `--offline` 与配置无关：只读本地清单和锁文件，不访问上游。
- `ai`（可选）：固定 AI 解读使用的模型，例如 `{ provider: "deepseek", model: "deepseek-chat" }`；不填就用 DSH 当前默认模型，或第一个可用模型。

多个仓库：
```yaml
- id: project-ops
  config:
    roots: ['/Users/you/code/frontend', '/Users/you/code/api']
```

## 数据口径

| 项目 | 取值 |
| --- | --- |
| 当前版本 | 锁文件/清单里的**已解析版本**：`bun.lock`、`package-lock.json`、`Cargo.lock`；没有锁文件时回退到 `node_modules/<pkg>/package.json` |
| 最新版本 | npm registry、crates.io、endoflife.date、GitHub Releases |
| 基础设施 | `docker-compose*.yml` 的镜像 tag（如 `postgres:19.0-alpine`），EOL 来自 endoflife.date |
| 工具链 | `packageManager`、`engines.node`、`.nvmrc`、`rust-toolchain.toml` |
| 项目来源 | 用户在面板里确认的本地目录或克隆下来的远程仓库（`~/.dsh/project-ops/state.json`） |
| 目录浏览 | 只读列目录（跳过 node_modules/.git 等），不读文件内容 |
| 缓存 | 上游查询结果缓存 6 小时；面板上的「重新比对上游」强制刷新 |

原则：拿不到就标「待核验」并带上失败原因，不用旧值、默认值或猜测值填充。

### 风险分怎么算

分数只表示版本差距幅度，不代表故障概率：

| 差距 | 分数 | 说明 |
| --- | --- | --- |
| 已最新 | 0 | — |
| 补丁落后 | 15–33 | 一般是修复与安全补丁 |
| 小版本落后 | 45–75 | 通常向后兼容，先读 CHANGELOG |
| 大版本落后 | 80–100 | 按破坏性升级处理 |
| 0.x 跨版本 | 70–90 | 0.x 每个小版本都可能破坏 |
| 已 EOL | ≥90 | 分支已停止支持，优先升级 |

开发依赖按 0.8 折算；`@types/*` 跟随对应运行时大版本，不计入落后。

## 支持的生态与已知限制

- **npm**：`bun.lock`、`package-lock.json` 直接解析；pnpm/yarn 项目回退读 `node_modules` 的实际安装版本（不解析 pnpm-lock/yarn.lock 的完整依赖图）。
- **Rust**：`Cargo.toml` + `Cargo.lock`，支持 `[dependencies]`、`[dev-dependencies]`、`[build-dependencies]`；不展开 workspace 继承与 target 条件依赖。
- **镜像**：compose 文件里的 `image:`，识别 postgres、redis、caddy、nginx、minio、rabbitmq 的上游版本；其他镜像标「未接入查询」。
- **扫描深度**：每个 root 向下 3 层，跳过 `node_modules`、`dist`、`target` 等目录。
- **私有 registry / 内网包**：暂不支持自定义 registry，查询失败会标待核验。

## AI 解读

- 走 DSH 的 LLM 服务（`ctx.get('llm')`），不需要在插件里配置 API Key。
- 解读的第一段是**用途**：这个技术在本项目里承担什么职责。模型拿到的证据包括：
  - 注册表里的官方简介（npm / crates.io 的 `description` 字段，随最新版一起返回）；
  - 本项目源码里的真实引用位置（扫 `import` / `require` / `use xxx::`，最多 3 处，测试文件排后）。
- 好处与风险要求扣住这些真实用途来写；模型只拿到以上事实，拿不到发布说明，所以输出是**观点**，界面里也这么标注。
- 输出强制 JSON（用途 / 好处 / 风险 / 行动建议 / 紧急度）；缺 `purpose` 会自动重试一次，解析失败直接报错，不做文本兜底。
- 同一组件同一版本组合的解读会缓存，「重新解读」可强制重来。

## 不开 DSH 也能用扫描器

`scanner.js` 是纯 Node 模块，可以在 CI 或脚本里复用：

```bash
node examples/scan-cli.mjs /path/to/repo          # 在线比对
node examples/scan-cli.mjs /path/to/repo --offline # 只读本地版本，不访问网络
```

## 开发

```bash
node --test test/        # 单元测试（含离线扫描夹具）
node --check scanner.js   # 语法检查；client.js / index.js / ai.js 同理
```

## 贡献

见 [CONTRIBUTING.md](./CONTRIBUTING.md)。欢迎补充新的生态适配器、镜像上游源和测试夹具。

## License

[MIT](./LICENSE)

---

**English** — A DeepSeek Harness plugin that scans a repository's lockfiles and manifests, compares installed versions against upstream latest (npm, crates.io, endoflife.date), ranks version gaps by risk with compact cards, and explains upgrade benefits and risks with the model already configured in DSH. Install by adding the local directory in Plugins, configure `roots`, run `node --test test/` for development. MIT licensed.