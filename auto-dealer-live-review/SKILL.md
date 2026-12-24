---
name: auto-dealer-live-review
description: 面向任意汽车品牌和经销商门店的单场抖音直播话术复盘工具。通过懂车云店后台只读接口自动抓数（动态发现当前账号可见的全部抖音号与门店，无需门店映射表），在本机离线转写回放音频，按固定无权重扣分模型评分和诊断话术，产出排版字体已冻结的单文件 HTML 复盘报告与逐字稿精读二级页。当用户要求复盘某门店或某场抖音直播话术、分析懂车云店直播大屏数据、生成汽车直播话术复盘报告，或提到“话术复盘”“逐字稿复盘”“直播数据复盘报告”时使用。不用于周度多账号汇总看板。
agent_created: true
---

# 汽车经销商抖音直播话术复盘（固定版）

## 适用范围与底线

本 Skill 面向全品牌、全城市、全门店开放，不限定任何品牌名、门店名、车型名或账号昵称。账号与门店全部从用户已登录的懂车云店后台动态发现，绝不读取或依赖任何“主播与门店映射表”。

严格遵守以下底线，任何情况下不得突破：
- 只做自动抓取这一条数据链路：懂车云店后台只读接口取数 + 本机回放本地离线转写。不做手动上传转写文件的替代通道，音频与转写不上传任何云端 ASR 服务。
- 不索要密码、验证码，不读取或导出 Cookie、令牌；登录只能由用户本人在受控 Chrome 窗口内扫码完成。
- 连接 CDP 的脚本结束时绝不调用 `browser.close()`（会关掉用户浏览器）。统一由脚本内的 `finishBackend` 关闭自建标签页并退出进程。
- 评分对象统一写“当班主播 / 直播小组”，同一场只评一套分；评分不设权重、不设等级、星级或“合格 / 不合格”标签。
- 页面排版、CSS、字体、颜色变量已经定稿冻结在 `assets/template/part1.html` 与 `assets/template/part2.js`。不要修改模板样式，不要提供风格选项，直接产出成品。

## 运行环境准备

- 需要 Node.js ≥ 18、Python ≥ 3.10、本机安装 Chrome 或 Edge。
- `playwright-core` 已随完整分发包放在 `vendor/playwright-core`（纯 JS，不下载浏览器）。若目录不存在（例如从 GitHub 源码克隆），先运行一次 `node scripts/setup_deps.js`。
- 本地离线转写依赖 `sherpa-onnx`、`numpy`、`imageio-ffmpeg` 和 SenseVoice 模型。`scripts/run_asr.js` 会自动探测已有 Python 环境（可用环境变量 `ASR_PYTHON` 指定），找不到时在 `~/.workbuddy/cache/dealer-live-asr-venv` 自动创建环境安装；模型首次运行自动下载到 `~/.workbuddy/cache/sensevoice` 并复用。可用 `node scripts/run_asr.js --setup-only` 提前准备。

## 标准工作流

### 第 1 步 检查登录并确认目标场次

在用户的当前工作区（下文记作 `<ws>`）执行：

```bash
node <skill>/scripts/check_login.js --workspace="<ws>"
```

- 退出码为 0 表示已登录，JSON 中列出当前可见账号数量与样例。
- 退出码为 2 表示未登录。把提示告诉用户，请其本人在弹出的 Chrome 窗口里扫码登录懂车云店，等用户明确说“已登录”后再重跑本步。不要替用户输入任何凭据。

列出候选场次并让用户确认要复盘的具体场次（用户已指定精确到日的场次时可直接查）：

```bash
node <skill>/scripts/list_sessions.js --date=YYYY-MM-DD --workspace="<ws>"
# 或 --days=7 / --from=YYYY-MM-DD --to=YYYY-MM-DD，可加 --account=账号或门店关键词过滤
```

脚本会自动拉取当前登录态有权查看的全部抖音号场次（无需映射表），输出账号、开播时间、时长、场观、线索、标题和 `room_id` 表格。若用户没有明确指定哪一场，把候选列表简明列给用户挑一场，不要擅自替用户决定。注意接口限制时间上限不能超过当前时间，脚本已做切片与截断。

### 第 2 步 抓取单场后台只读数据

```bash
node <skill>/scripts/pull_session.js --room-id="<roomId>" --dir="<caseDir>" --workspace="<ws>"
```

- 默认 `<caseDir>` 为 `<ws>/.tmp/dealer-live-review/<roomId>`，显式传 `--dir` 保持路径清晰。
- 也可用 `--date=YYYY-MM-DD --time=HH:MM [--account=关键词]` 定位场次（匹配不唯一时脚本会报错并要求指定精确时间或 `--room-id`）。
- 产出 `detail.json`、`backend_summary.json`（已脱敏的指标与口径摘要）、`comments_index.txt`（观众评论索引 `[#数字]` 与官方回复参考，供 `content.json` 引用序号）。
- 回放流地址有有效期，抓完后尽快做下一步转写；若报回放下载失败，重新跑一遍 `pull_session.js` 刷新 `detail.json`。

### 第 3 步 本机离线转写回放

```bash
node <skill>/scripts/run_asr.js --dir="<caseDir>" --workspace="<ws>"
```

产出 `<caseDir>/transcript.txt`，格式为 `[MM:SS-MM:SS] 文本`（MM 可超过 59），并同步一份到 `<ws>/转写/`。已有超过 10 行转写时默认复用，需重做加 `--force`。转写完成后检查行数与最后时间戳是否覆盖整场时长，明显偏短或为空时先查回放链接与音轨，不要拿空转写硬写诊断。

### 第 4 步 完成话术诊断并写 content.json

在写诊断前读取以下参考文件：
1. `references/scoring-model.md`：四维无权重评分公式、加减分与违规确认纪律、暂不出分规则、类型库说明。
2. `references/type-library.json`：20 个问题类型、12 个优秀类型的精确 `code` 与中文名，以及 7 个业务模块 `key`。
3. `references/data-standard.md`：接口与指标口径、KPI 公式、漏斗与画像口径、曲线 4 指标、数字精度与 60 秒旁证纪律。
4. `references/content-contract.md`：`content.json` 每个字段的完整契约与硬性约束。

然后阅读 `<caseDir>/transcript.txt`、`backend_summary.json`、`comments_index.txt`，把模型判断写入 `<caseDir>/content.json`。模型只负责定性分析、模块归属、原话切片锚点和改写话术；所有分数、KPI、漏斗、曲线、评论统计、用户排行与段号关联都由脚本确定性计算。

写原话锚点时务必遵守：
- `quotes` 与时间线的 `start`、`end` 必须逐字复制自 `transcript.txt` 的连续原文子串（起止之间跨度不超过 7 行）。不要凭记忆补字、修正错别字或加标点。脚本找不到精确匹配会直接报错拒绝出报告，这是防编造机制。
- 口播中念出的观众昵称或同事姓名，在 `maskNames: [{text, as}]` 中显式声明替换，只填确实指向具体人的称呼，不要把“哈喽”“好的”等日常词填进去。
- 改写话术与优秀模板里绝不写具体价格、补贴或优惠金额数字，一律用 `【口播前核对：…】` 或变量位。
- `typeCode` 只写在 `content.json` 供脚本计分，报告页面只显示中文类型名，绝不写进任何会展示的文字。

### 第 5 步 确定性组装、构建 HTML 并跑自动化 QA

依次执行三条命令（任何一步非 0 退出都必须停下排查）：

```bash
node <skill>/scripts/prepare_data.js --dir="<caseDir>"
node <skill>/scripts/build_report.js --dir="<caseDir>" --workspace="<ws>"
node <skill>/scripts/qa_report.js --html="<build_report 输出的 out 路径>" --dir="<caseDir>"
```

- 默认报告保存到 `<ws>/<账号名>_<日期>_<HHmm>_直播话术复盘.html`（可用 `--out` 指定路径）。
- `qa_report.js` 使用无头 Chrome 自检版式、顺序、折叠与分页交互、口径精度、手机号与昵称脱敏、代码标签残留、外部网络请求与窄屏溢出。可加 `--shots=<目录>` 保存截图并人工抽查首页、话术模块和数据大屏漏斗。
- 如果修改了 `content.json` 的文案导致 QA 报禁词或未脱敏昵称，修正后从 `prepare_data.js` 重新跑完整链路。

### 第 6 步 在对话中交付

- 默认只在当前对话交付。未经用户对“本份报告 + 本次收件人”的明确确认，不把报告发送给门店群或任何第三方，也不上传公开网络。
- 用 `present_files` 展示生成的 HTML 报告，并在回复里用简短几条说清综合分、四维分、最关键的 2 到 3 个话术问题、参考线未达标项与报告文件位置。不需要再把整篇 HTML 代码贴进对话。

## 离线自检（无需登录后台）

包内 `assets/example_case/` 放了一个完全虚构的门店与场次示例（品牌、门店、车型参数、评论昵称均为虚构）。把它复制到工作区临时目录后可直接跑通 `prepare_data.js`、`build_report.js` 和 `qa_report.js`，用于在新电脑上验证模板、依赖和 QA 是否正常。不要往示例文件里填入真实客户数据。

## 参考文件与资源导航

- `scripts/check_login.js` / `list_sessions.js` / `pull_session.js`：登录检查、动态账号与场次发现、单场全量只读取数。
- `scripts/run_asr.js` / `transcribe.py` / `setup_asr.py`：本地 Python 环境准备、SenseVoice 模型下载、ffmpeg 拉流转 16k 单声道 wav 并离线转写。
- `scripts/prepare_data.js` / `build_report.js` / `qa_report.js`：确定性数据组装与脱敏、固定模板拼接、无头浏览器自动化验收。
- `references/scoring-model.md`、`references/type-library.json`、`references/data-standard.md`、`references/content-contract.md`：诊断前必读。
- `references/prompt-template.md`：与 Skill 配套的完整独立提示词，用户要复制提示词或贴给团队其他成员时直接提供这份文件内容。
- `assets/template/part1.html`、`part2.js`：冻结版式模板，平时不要修改。
