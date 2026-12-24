# 汽车抖音直播话术复盘工具（WorkBuddy Skill + 固定提示词）

面向**全品牌、全城市、全门店**开放的一套汽车经销商抖音直播复盘方案，跑在腾讯 WorkBuddy 上。输入只需要你指定哪个账号、哪一天哪一场，自动从懂车云店后台只读取数、在本机离线转写回放音频，产出排版字体已定稿的单文件 HTML 复盘报告和逐字稿精读二级页。

不绑定任何特定汽车品牌、门店名称、账号昵称或车型，**不需要维护“主播与门店映射表”**：账号和门店全部从你当前登录的懂车云店后台动态发现。

## 目录结构

```text
├── README.md
├── prompts/
│   └── 汽车抖音直播话术复盘提示词_固定版.md   # 可直接复制使用的完整独立提示词
└── auto-dealer-live-review/                  # 可直接放进 ~/.workbuddy/skills/ 的 Skill 源码
    ├── SKILL.md                              # Skill 触发说明与标准工作流
    ├── scripts/                              # 抓数、转写、数据组装、HTML 构建、自动化 QA
    ├── references/                           # 评分模型、类型库、指标口径、content.json 契约
    └── assets/
        ├── template/                         # 已冻结的单文件 HTML 模板（CSS/字体/配色固定）
        └── example_case/                     # 完全虚构的离线示例（门店/品牌/评论均为合成）
```

## 它能做什么

- **全自动只读取数**：复用用户自己在 Chrome 里登录好的懂车云店后台会话，抓直播大屏概览、分钟趋势（在线/评论/小风车点击/留资）、流量结构、年龄/性别/城市画像、观众评论与官方回复、私信会话消息数状态、线索来源路径与回放地址。绝不导出 Cookie 或密码，绝不关闭用户的浏览器。
- **本机离线语音转写**：ffmpeg 拉回放流转 16k 音频，用本地 SenseVoice（sherpa-onnx）模型离线识别，音频与文字不出本机。
- **无权重扣分制评分**：四维（产品话术、互动话术、留资话术、异议处理）不做加权。普通问题每类 −5、经确认的违规类型每类 −3、优秀每类 +1，同一类型整场只计一次；综合分 = `100 −（累计扣分 − 优秀加分）`。内置 20 个问题类型 + 12 个优秀类型库，不设等级星级；证据不足标“暂不出分”。
- **防编造与自动脱敏**：引用的原话必须能在转写原文中精确匹配切片，匹配不到直接报错不出报告；改写话术里禁止写具体金额数字（强制留 `【口播前核对：…】`）。观众昵称编号脱敏、官方回复 `@` 隐去、11 位手机号自动替换、口播点名的昵称按配置替换；HTML 里不暴露 open_id 等字段和内部编号。
- **排版字体定稿不改**：浅色极简商务风。一级固定 6 模块（数据概览、四维评分、复盘摘要、话术复盘与提升、学习计划、通用合规风险提醒）；KPI 两行各 5 卡同宽、第二行更矮字更小；四维简评与合规默认折叠；复盘摘要 3 条折叠卡；7 个业务 Tab 每页 3 张卡；红底按钮进二级数据复盘页（大屏与 4 个并排漏斗、4 指标曲线、纯观众评论分析、话术对照表、数据复盘结论），所有列表/逐字稿分页每页不超过 4 条（段），金额可见取整、百分比 1 位小数、精确原值放 `?` 悬停批注。
- **57 项自动化 QA 兜底**：交付前脚本用无头浏览器逐项点一遍折叠、翻页、跳转、搜索焦点、`?` 批注、精度、脱敏和 390px 窄屏溢出，全绿才交付。

## 安装方式（任选其一）

### 方式 A：完整离线 zip 包（推荐给门店直接安装，免 npm）

如果你拿到了作者打包好的 `auto-dealer-live-review.zip`（里面已带 `vendor/playwright-core`）：

1. 解压后你会看到 `auto-dealer-live-review` 文件夹（里面有 `SKILL.md` 和 `vendor/`）。
2. 把整个 `auto-dealer-live-review` 文件夹放到你的 WorkBuddy 用户技能目录：
   - Windows：`C:\Users\<你的用户名>\.workbuddy\skills\auto-dealer-live-review`
   - macOS / Linux：`~/.workbuddy/skills/auto-dealer-live-review`
3. 确认路径不要多套一层（正确结构是 `~/.workbuddy/skills/auto-dealer-live-review/SKILL.md`）。重启或新开一个 WorkBuddy 会话即可触发。

### 方式 B：从本仓库源码安装

```bash
git clone https://github.com/Chanawork/NEW.git
# 把子目录 auto-dealer-live-review 复制到用户技能目录
# Windows 示例（PowerShell）：
# Copy-Item -Recurse ./NEW/auto-dealer-live-review "$env:USERPROFILE/.workbuddy/skills/auto-dealer-live-review"
# macOS / Linux：
# cp -r ./NEW/auto-dealer-live-review ~/.workbuddy/skills/
```

源码仓库里**不包含 `vendor/`**，进入安装后的 Skill 目录跑一次依赖安装即可（纯 JS 包 `playwright-core`，不会下载浏览器，直接用你电脑上的 Chrome / Edge）：

```bash
cd ~/.workbuddy/skills/auto-dealer-live-review
node scripts/setup_deps.js
```

### 运行环境要求

- Node.js **≥ 18**（脚本使用原生 `fetch` 与 Node 内置模块，无需 npm 全局安装其它包）。
- Python **≥ 3.10**（仅本机转写用；转写脚本会自动寻找或创建独立虚拟环境安装 `sherpa-onnx`、`numpy`、`imageio-ffmpeg`，无需手动配 ffmpeg）。
- 本机装有 **Google Chrome 或 Microsoft Edge**。

## 怎么用

### 最简单的用法：在 WorkBuddy 对话框里直接说

> 用 auto-dealer-live-review 复盘我们店（或某品牌某城市门店）2026-XX-XX 晚上 19:00 那场直播，先列出当天场次让我确认。

或者直接复制 `prompts/汽车抖音直播话术复盘提示词_固定版.md` 全文粘贴进对话框，末尾补一句你要复盘的门店/账号关键词、日期和开播时间。

第一次使用：
1. Skill 会启动一个专用 Chrome（默认调试端口 `9334`），如果未登录懂车云店，会打开登录页请你**本人用手机扫码**。AI 不会碰密码、验证码或 Cookie。
2. 首次跑语音转写会自动下载 SenseVoice 模型（约 230MB，只需下载一次，存在 `~/.workbuddy/cache/sensevoice`）和 Python 依赖，耗时取决于网速；之后每场直接复用。

### 输出文件放在哪

- 正式 HTML 报告：默认在当前工作区根目录，命名为 `<账号名>_<日期>_<HHmm>_直播话术复盘.html`。
- 逐字稿副本：`<工作区>/转写/<账号名>_<日期>_<HHmm>.txt`。
- 中间证据包与 `content.json`：`<工作区>/.tmp/dealer-live-review/<roomId>/`（含原始 `detail.json`，**仅限本机留档，别外传**）。

## 离线自检（不用登录后台也能验证装好没）

包里的 `assets/example_case/` 是一个**纯虚构**门店与场次的完整示例（品牌“星澜汽车”、门店“青屿海岸店”、车型参数和评论全是合成），适合在新电脑首次部署后自检：

```bash
SKILL_DIR="$HOME/.workbuddy/skills/auto-dealer-live-review"   # Windows 换成你的实际路径
mkdir -p /tmp/example_run
cp "$SKILL_DIR/assets/example_case/"{detail.json,transcript.txt,content.json} /tmp/example_run/

node "$SKILL_DIR/scripts/prepare_data.js" --dir=/tmp/example_run
node "$SKILL_DIR/scripts/build_report.js" --dir=/tmp/example_run --out=/tmp/example_run/demo.html
node "$SKILL_DIR/scripts/qa_report.js" --html=/tmp/example_run/demo.html --dir=/tmp/example_run
```

预期综合分 `70`、四维 `91 / 92 / 91 / 96`，QA 输出 `通过 57 项，失败 0 项`。

## 常见问题

- **提示未登录 / 退出码 2**：在弹出的那个自动化 Chrome 窗口里扫码登录懂车云店，然后告诉 AI“已登录”重跑，不要关闭该窗口。
- **9334 端口被占或浏览器启动超时**：可能是有一个同样配置目录的 Chrome 已经打开但没开调试端口。先关掉那个 Chrome 窗口，或手动加 `--profile` 指定一个全新的配置目录、`--port` 换一个端口。
- **转写报“ffmpeg 下载失败 / 回放链接过期”**：回放流地址有时效，重新跑一遍 `pull_session.js` 刷新 `detail.json` 再执行 `run_asr.js`（必要时加 `--force`）。
- **场次数为空或接口报参数错误**：查的日期不能晚于当前时间；脚本已把查询时间窗封顶到当前时刻。也可以加 `--account=关键词` 缩小账号范围，或确认当前登录主体是否有该抖音号的查看权限。
- **默认 Python 环境装不上 sherpa-onnx**：手动建一个 Python 3.10–3.12 环境装好 `sherpa-onnx numpy imageio-ffmpeg`，设环境变量 `ASR_PYTHON=<该环境 python 可执行文件路径>` 再跑转写。

## 隐私、合规与数据安全约定

1. 后台接口全部是**只读**抓取，不做任何写入、改价、发消息、投放修改动作。
2. 报告里不展示客户真实姓名、手机号、微信号和 `open_id`，不展示客户私信聊天正文（只统计会话数和用户消息数状态）。
3. 合规模块只做**通用风险提醒**，非法律结论；未经品牌/法务明确词库或用户确认，疑似违规标 `[待核验]` 不扣分，页面不出现英文 `RED` 标签。
4. 报告包含门店真实经营指标和主播评分，**仅限门店内部复盘使用**。未经报告所有人对“本份报告 + 本次收件人”的明确确认，不要群发或上传到公开网站。

开源协议见仓库根目录 `LICENSE`。
