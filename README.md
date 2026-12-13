# 技术罗盘 · StackCompass

![License](https://img.shields.io/badge/license-MIT-blue.svg)
![DSH plugin](https://img.shields.io/badge/DSH-plugin-7c3aed)

<p align="center">
  <a href="https://ai.caileme.top">
    <img src="assets/sponsors/caileme-1200x200-sponsor.png" alt="采了么 AI 中转 · 稳定好用的大模型 API" width="900">
  </a>
  <br>
  <a href="https://www.aiman.world">
    <img src="https://img.shields.io/badge/聚身之家-机器人产业目录-0ea5e9?style=for-the-badge" alt="聚身之家 · 机器人产业目录">
  </a>
</p>


给 DeepSeek Harness（DSH）用的项目技术罗盘：把仓库里的依赖、运行时和基础设施镜像版本摊开，对比上游最新版，按风险排好序，并让模型解读「升上去有什么好处、会踩什么坑」。

版本来自项目锁文件，最新版查公开接口，AI 使用 DSH 已配置的模型。浏览不会触发升级。更新中心会先校验，只有明确确认后才应用变更。

## 开源早报

左侧主栏完整展示 GitHub 热门项目、简介和星标，右侧是技术栈雷达与更新中心。顶部导航可直达三个区块。窄窗口和手机优先展示早报，雷达和更新排在下方。项目名旁的菜单可以切换项目。

## 它能做什么

- **查看升级优先级**。点选雷达分布条下方的分类即可筛选。风险分表示版本差距，待核验的组件单独列出。
- **按风险排序和筛选**：风险、落后幅度、名称、服务四种排序；风险 chips、服务下拉、搜索、隐藏已最新。
- **点组件查看建议与影响范围**。详情显示版本来源、服务与依赖关系。
- **AI 解读好处与风险**：用 DSH 当前模型分析这个组件升级的收益、风险与行动建议；没有可用模型时明确提示，不静默降级。
- **两种清单密度**。默认紧凑视图，舒适视图额外显示差距说明。

## 安装

最快的方式是从 npm 装（本插件不需要编译，纯 ESM JS）：

```bash
dsh plugin add dsh-stack-compass
```

要装某个确定版本就写全版本号：

```bash
dsh plugin add dsh-stack-compass@1.8.0
```

> 刚发布的版本有时还进不了可安装的范围，`add` 会落到上一版。装完发现版本不对，就写全版本号再装一次。

也可以从源码装：在 DSH 里打开 **插件 → 添加插件 → 选择本地目录**，指向本仓库根目录；或让 Agent 执行：

```text
plugin_manager(action: "install_bundle", target: "/absolute/path/to/dsh-stack-compass")
```

装完侧栏出现 **技术罗盘**，点进去就是左侧开源早报、右侧技术栈雷达和更新中心。

## 第一次打开：手动选择项目

没有绑定项目时，可以直接阅读早报。点左上角「选择项目」后再开始设置。配置目录仅作为建议项，未经确认不会自动扫描。

1. 选「本地目录」或「远程仓库」；本地模式会先列出**DSH 里正在开发的项目**（读取 DSH 会话缓存里的工作目录，按最近活跃排序），点一下直接校验；
2. 本地目录可以直接点「浏览文件夹」逐层进入（会标出哪些文件夹含 npm / Cargo / compose），也可以手打绝对路径；远程仓库填 https 地址；
3. 点「校验」；
4. 预览里确认项目名、路径、检测到的 npm / Cargo / compose 清单；
5. 点「确认并开始扫描」才真正拉数据。

点左上角的项目名即可切换。选择结果存在 `~/.dsh/project-ops/state.json`，重启后仍然有效。

- **本地目录**：必须是绝对路径，且向下 3 层内能找到 `package.json` 或 `Cargo.toml`。
- **远程仓库**：只接受 https 地址（github.com、gitee.com、gitlab.com、codeberg.org、bitbucket.org），浅克隆到 `~/.dsh/project-ops/repos/<host>/<owner>/<repo>`；已存在时执行 `git pull --ff-only` 更新。只读解析，不执行仓库里的脚本。

## 热门榜与先进技术推荐

面板顶部可切到「热门榜」：

- **三个周期**：
  - **今日**：`github.com/trending?since=daily`（页面解析失败自动退回 GitHub 搜索 API：近 14 天新仓库按 star 排序，界面会标注口径）。
  - **本周**：`github.com/trending?since=weekly`，按 ISO 周存快照（`weekly-2026-W50.json`），同一周内每天最多刷新一次。
  - **归档**：`bonfy/github-trending` 仓库的每日 markdown 归档（按语言分区块）；没有 star 数据，界面如实显示「—」。
- **每天最多一份快照**：存在 `~/.dsh/project-ops/trending/<YYYY-MM-DD>.json`；当天已有快照就直接用，10 分钟内重复点刷新会复用，避免打满请求。
- **回看**。日榜选日期，周榜选期数，归档按年份和日期选择。归档目录来自 bonfy 仓库文件树。指定日期或期数没有快照时会提示缺失，AI 推荐也使用当前选中的期数。
- **排名变化**：与上一份快照比较，标「新上榜 / ↑n / ↓n」，并显示总 star 与今日新增 star。
- **简介自动翻译**：复用 DSH 官方翻译服务（`ctx.translator`，即「思考过程翻译」组合包使用的同一个服务），把英文简介翻成中文；匿名 Bing/Google 端点，不需要密钥。结果按原文哈希缓存在 `~/.dsh/project-ops/translations.json`，重复打开不重复请求；翻译服务没启用时原样显示英文，界面标注翻译状态。
- **AI 推荐先进技术**：所选周期（今日/本周/归档）的榜单 + 你的技术栈事实（生态、组件、风险分布）一起给模型，输出 2–5 条推荐，每条包含「为什么适合我们、榜单证据、引入风险、第一步怎么小成本试水」。硬约束：只能推荐榜单里出现的仓库，star 只能引用给定数字，编造会被服务端拒绝。

## 一键掌握现状

进入项目后，点技术栈雷达旁的「AI 解读」。模型根据项目简介、风险与服务分布、重点组件和已停止支持的分支，提供以下分析。

- **总评**：多少组件要动、最重的风险是什么；
- **优先处理**：2–5 个先动的组件，每条带原因和第一步动作；
- **跨组件观察**：例如同一服务普遍落后、0.x 依赖偏多；
- **可以暂缓**：明确不用动的部分和理由。

分析基于事实清单，不是发布说明；具体行为仍以官方 CHANGELOG 和测试为准。

## 配置

插件读取宿主行配置里的 `config`：

```yaml
# 自己的 profile patch 层，覆盖同一 id
- id: stack-compass
  config:
    roots:
      - /Users/you/code/your-repo
```

- `roots`：**只作为选择页的建议项**（点一下填进输入框），不再自动扫描；想省事可以先在这里列几个常用仓库。
- `allowedHosts`（可选）：额外允许的 https 仓库站点，例如 `['git.example.com']`。
- `stack`（可选）：技术栈知识，见下一节。不填就用内置默认（npm / Cargo / compose / 工具链）。
- `ai.maxTokens`（可选）：AI 分析的默认输出额度，默认 6000（单组件解读 4000）。检测到输出被截断或不是完整 JSON 时会自动用翻倍的额度重试一次（上限 16000）。

### 技术栈知识从配置读，不写死在代码里

要扫哪些生态、清单和锁文件叫什么、镜像对应哪个上游产品、探测哪些工具链文件、扫描多深、跳过哪些目录，都可以覆盖；环境变量 `PROJECT_OPS_STACK_CONFIG`（JSON）优先级最高，适合 CI：

```yaml
- id: stack-compass
  config:
    roots: ['/Users/you/code/app']
    stack:
      ecosystems: ['npm', 'cargo']
      languages:
        npm: ['TypeScript', 'JavaScript']
        cargo: ['Rust']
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
- id: stack-compass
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
| DSH 工作区 | 只读会话缓存前 8KB 的 `cwd` 字段与修改时间，不读聊天内容 |
| 热门榜 | github.com/trending 每日快照（失败退回 GitHub 搜索 API），按日期落盘 |
| 缓存 | 上游版本通常缓存 6 小时。面板上的「刷新」会重新查询上游 |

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

**结构化解析**（锁文件语义复杂，单独实现）：

- **npm**：`bun.lock`、`package-lock.json` 直接解析；pnpm/yarn 项目回退读 `node_modules` 的实际安装版本。
- **Rust**：`Cargo.toml` + `Cargo.lock`，支持依赖/开发/构建依赖；不展开 workspace 继承与 target 条件依赖。

**声明式适配器**（规则是数据，不是代码分支）：

| 生态 | 清单 | 上游源 | 说明 |
| --- | --- | --- | --- |
| Go | `go.mod` | Go module proxy | 支持单行 `require`、`require (...)` 块、`// indirect`；伪版本没有比较语义，标待核验 |
| Python | `requirements.txt`、pyproject（poetry）、`Pipfile` | PyPI | 只认精确 pin（`==1.2.3`）；`>=` 这类范围不猜已装版本 |
| C / C++ | `conanfile.txt`、`CMakeLists.txt`、`vcpkg.json` | 无 | 只提取能得到版本的条目；C 生态没有公开版本源，一律标待核验 |

**自定义适配器**：`config.stack.adapters.custom` 内联，或落盘到 `~/.dsh/project-ops/adapters.json`。规则形如：

```json
{
  "id": "dart",
  "label": "Dart / Flutter",
  "manifests": ["pubspec.yaml"],
  "upstream": "none",
  "rules": [{
    "pattern": "^\\s{2}([a-z_]+):\\s*([0-9][\\d.]*)",
    "nameGroup": 1,
    "versionGroup": 2,
    "sectionStart": "^dependencies:$",
    "sectionEnd": "^\\w"
  }]
}
```

**AI 探索未知生态**：选择页点「AI 探索生态」，模型读候选清单文件后提出上面的适配器 JSON；插件先在本地试跑，提取不到依赖就重试、再失败直接报错，成功才让你确认保存。模型只能产出规则，不能执行代码。

**翻译的边界**：翻译是对外发送请求（匿名端点，不含账号信息），会把简介文本发给 Bing/Google；单条受 `maxTextChars` 限制；失败时保留英文原文，不影响榜单展示。

**热门榜的已知限制**：GitHub trending 页面结构变化时解析会失败，此时退回搜索 API（口径是"近 14 天新仓库按 star"，与 trending 的"今日涨星"不同，界面会标明来源）；每天只抓一次，当天中途的榜单变化不会反映；回看只能看到有快照的日期。

**工作区发现的边界**：只认 DSH 会话缓存里记录过的工作目录；不在 DSH 里打开过的项目不会出现；会话缓存被清理后列表会变短。目录里没有可扫清单时仍会如实报错，不会因为"是工作区"就跳过校验。

**已知限制**：正则提取不是完整语法解析，复杂写法（多行数组、条件依赖、build tag）可能漏；私有 registry / 内网包暂不支持；C 生态没有上游版本源；扫描深度默认 3 层，可在 `stack.scan.depth` 调。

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

## 更新中心

「更新中心」汇总项目直接依赖、已安装的 DSH 插件与记录了 GitHub 来源的 Skill。插件候选使用 npm latest，确认前再由 DSH 插件管理器校验。Skill 通过内容哈希比较，文件变化不能直接证明有更高版本。重要更新用红标提示。点击条目可查看发布说明和上游链接。

1. 点一项，或在桌面点「校验全部」。批量范围包含全部来源，和当前列表筛选无关。
2. 核对项目和版本后点「开始校验」。只对信任的本地项目执行此操作。校验可运行包管理器预演和项目已有的 `./aiman verify --fast`，可能产生缓存或校验记录。远程仓库只读。
3. 所有条目通过后，5 分钟内可以确认一次。确认时会复核项目、版本和本地文件。过期、内容变化、任一检查失败都需要重新校验。
4. 执行后查看每一项的结果。执行中遇到失败会停止后续操作，已成功的项目不会自动回滚。若结果未确认，请核对刷新后的清单再决定是否重试。

自动更新支持能定位到清单和锁文件的 npm、Bun、Cargo 直接依赖，以及 DSH 管理器支持的插件包。Skill 需要可核对的安装基线、单文件和匹配的元数据。存在本地修改、缺少基线或无法确认管理器时会阻止自动更新。

## 手机端

插件自带一个手机扩展页（`extensions/stack-compass/`），装了这个插件后，手机上「扩展页」下拉刷新一次就会出现，不需要单独安装：

- 页面是普通网页（`index.html` + `manifest.json`），读取电脑端同一套接口（`/project-ops/stack-report`、`/project-ops/trending`），数据通道在 `package.json` 的 `dshMobileDataServices` 里声明。
- 手机单列展示，顶部导航可跳转雷达和更新。简介全文展开，行高 1.6，段间距 14 像素。
- 热榜仓库名是真实外链，点开由 App 内置浏览器打开（App 0.5.47+），不会把扩展页带走；详情里也能复制链接。
- 功能与桌面端对齐：风险筛选（全部/需优先升级/建议排期/只看生产依赖）、点组件看升级建议与影响范围、单组件 AI 解读、AI 分析现状、热门榜今日/本周/归档（归档按期数下拉）。
- 手机可逐项校验、确认和查看结果。桌面主区宽度不超过 790 像素时切换为单列。

## 开发

```bash
npm test       # 单元测试（含离线扫描夹具）
npm run check  # 检查插件主要脚本的语法
```

## 贡献

见 [CONTRIBUTING.md](./CONTRIBUTING.md)。欢迎补充新的生态适配器、镜像上游源和测试夹具。

## 赞助

本项目由两处自家产品提供赞助位，都免费使用、欢迎常来：

<p align="center">
  <a href="https://ai.caileme.top">
    <img src="assets/sponsors/caileme-2400x400-dark.png" alt="采了么 AI 中转 · 稳定好用的大模型 API" width="1200">
  </a>
</p>

- **[采了么 AI 中转](https://ai.caileme.top)** — 稳定好用的大模型 API，一个 Key 调多家模型，按量计费；技术罗盘里「AI 分析」和「推荐」用到的模型就想从这一路走。
- **[聚身之家](https://www.aiman.world)** — 机器人产业目录与数据服务，把厂商、产品、事件整理成可查、可追溯的事实层；技术罗盘就是从这里内部长出来的工具。

> 赞助位只放自家产品的入口，不接第三方广告，也不影响插件功能。

## License

[MIT](./LICENSE)

---

**English** — Stack Compass: a DeepSeek Harness plugin that scans a repository's lockfiles and manifests, compares installed versions against upstream latest (npm, crates.io, endoflife.date), ranks version gaps by risk with compact cards, and explains upgrade benefits and risks with the model already configured in DSH. Install by adding the local directory in Plugins, configure `roots`, run `node --test test/` for development. MIT licensed.
