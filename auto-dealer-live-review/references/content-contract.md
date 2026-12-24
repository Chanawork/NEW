# content.json 编写契约

模型只写 `<caseDir>/content.json`（JSON 对象，UTF-8，无注释，字段名区分大小写）。其余所有数字与关联由 `scripts/prepare_data.js` 计算。任何不符合本契约的输入都会让脚本直接报错退出，按报错提示修正后重跑即可。

## 1. 顶层字段总览

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `meta` | object | 否 | `{ title?, roleLabel?, scopeNote? }`，默认标题为“<后台账号名> · 抖音直播话术复盘报告”，`roleLabel` 默认“当班主播 / 直播小组” |
| `resultSummary` | string[] | **是** | **正好 3 条**结果摘要（放在右上角“查看结果摘要”二级页，写数据层面三条核心结论） |
| `resultHint` | string | 否 | 结果摘要底部一句引导语，不写则脚本按参考线达标情况自动生成 |
| `summaries` | object[] | **是** | **正好 3 条**复盘摘要折叠卡，见 2.1 |
| `insufficientDims` | string[] | 否 | 证据不足维度 key 子集（`"P"`/`"I"`/`"L"`/`"O"`），严格按 `scoring-model.md` 条件使用 |
| `dimConclusions` | object | 否 | `{ P: "一句能力结论", I: "...", L: "...", O: "..." }`（也可用 `scoresExtra.conclusions`） |
| `modules` | object | 建议必填 | 7 个模块 key 各 `{ brief, tip }`，见 2.2 |
| `problems` | object[] | **是**（可空数组但不推荐） | 问题卡数组，见 2.3 |
| `goods` | object[] | 否 | 优秀卡数组，见 2.4 |
| `quickSwaps` | object[] | 建议必填 | **正好 3 条** `{ typeCode, scene, old, nw }`，“优化建议”Tab 的旧话→新话速查；`typeCode` 必须存在于 `problems` 中 |
| `compliance` | object[] | 建议必填 | 通用合规风险提醒数组 `{ level, text }`，`level` 写中文短标题（可带 `[待核验]`），不要写 `RED`、`P0` 等代码 |
| `complianceSummaryText` | string | 否 | 合规折叠概述自定义文案，不填则按条数自动汇总 |
| `learning` | object[] | **是** | 1–3 条 `{ title, how, check }`（标题、怎么练、怎么验收），超过 3 条只取前 3 |
| `segments` | object[] | **是** | 语义切段，非空，建议 25–60 段覆盖全场，见 2.5 |
| `timeline` | object[] | 建议必填 | 话术对照表行，见 2.6 |
| `curveEvents` | object[] | 建议必填 | 曲线主图彩色事件签，见 2.7 |
| `curveReadNote` | string | 否 | 曲线下方读图说明，默认带防因果提示 |
| `commentTopics` | object[] | 建议必填 | 评论主题分组，见 2.8 |
| `userFocus` | object | 否 | 按 `"观众 A"`（注意中间有空格）为键给重点观众的关注点文案，不填自动摘第一条发言 |
| `profileNotes` | object | 否 | `{ age?: {sub,note}, gender?: {sub,note}, city?: {sub,note} }` 画像副标题与短注覆盖 |
| `evidenceNotes` | object | 否 | `{ gapsExtra?: string[], assumptionsExtra?: string[] }` 补充本场特有的证据缺口或口径假设（不写“参考文件缺失”，类型库已内置） |
| `maskNames` | object[] | 按需 | `[{ text: "原称呼", as: "某观众" }]` 替换口播中明确念出的观众昵称/同事姓名；`as` 默认 `某观众（昵称已隐去）` |
| `dataReview` | object[] | **是** | ≥3 条（建议 5 条）`{ title, facts, analysis, next }`（数据事实、复盘解读、下场怎么验证） |
| `tips` | object | 否 | 覆盖页面悬停批注的少量固定文案 key，一般不用改 |

## 2. 各核心字段细则

### 2.1 `summaries`（复盘摘要，正好 3 条）

```json
{
  "title": "一句说透核心矛盾的中文标题",
  "evidence": "展开后才显示的原话与数据证据概述，可带时间点与精确数字",
  "action": "改进方向（默认可见，写清下一场怎么做）",
  "links": [
    { "kind": "p", "typeCode": "I2", "label": "看模板回复话术卡" },
    { "kind": "p", "typeCode": "L1", "label": "看留资路径卡" }
  ]
}
```
- `links[].kind` 取 `"p"`（问题卡）或 `"g"`（优秀卡），`typeCode` 必须存在于对应数组里，否则该链接被忽略。脚本自动把 `typeCode` 转为内部跳转 id，页面不显示任何内部卡号。
- 默认折叠态只显示 `title`、`action` 与跳转按钮，`evidence` 点击后展开。

### 2.2 `modules`（7 个业务 Tab 的导语）

7 个 key 一个不少地给出：
- `open` 开场留人、`product` 车型卖点表达、`interact` 互动引导、`objection` 用户异议处理、`convert` 逼单转化、`rhythm` 节奏衔接、`advice` 优化建议。
- 每项 `{ "brief": "本模块一句话诊断概述", "tip": "教练建议（本模块优先练什么）" }`。`advice` 的 `tip` 页面会加“落地建议：”前缀，`brief` 写优化落地总思路即可。

### 2.3 `problems`（问题卡）

每个元素：
- `typeCode`（必填，字符串）：只能来自 `type-library.json` 的 20 个问题 `code`，全场不可重复。所属维度由类型库自动决定，不用自己填 `dim`。
- `modules`（必填，`string[]`）：至少包含 1 个业务模块 key（`open`/`product`/`interact`/`objection`/`convert`/`rhythm`）。`primaryModule` 可选（需在 `modules` 内，否则取 `modules[0]`）。
- `shortNote`（必填）：折叠态显示在“原话摘录”下方的一句话诊断。
- `quotes`（默认必填，`object[]`）：元素为 `{ "start": "原话起始子串", "end": "原话结束子串", "label": "可选角标说明" }`。
  - `start` 与 `end` 必须在 `transcript.txt` 中逐字精确存在，且之间跨度 ≤7 行（脚本在行文本中查找子串，不跨行找 `start`）。不要从 HTML 渲染稿里复制改写过的标点。
  - 脚本切出原话后会删除未脱敏副本，只保留脱敏后的展示文本。
  - 书面评论证据卡（如 `I2` 书面模板化）可以设 `commentEvidence: true` 并提供非空 `commentPairs`，此时允许 `quotes` 为空数组。
- `commentEvidence` 为 `true` 时，`commentPairs` 格式为 `[{ "qIdx": 15, "replyBj": "16:22:38" }]`。其中 `qIdx` 是 `comments_index.txt` 中观众行的 `[#数字]`（整数，1 到观众评论数之间）；`replyBj` 是官方回复的北京 `HH:MM:SS`（可省略，省略时自动匹配该提问后 3 分钟内最近一条官方回复）。页面展开显示全部配对与全量回复统计，折叠时自动取第 2 对（不足 2 对取第 1 对）。
- `contextSummary`（必填）：语境还原概述（明确标注非原话，脚本渲染已带该提示）。
- `diagnosis`（必填）：问题诊断理由。
- `recurrence`（可选）：同类复现时间点概述（不重复计分）。默认“本场未单列其他复现时间点，主锚点如上。”
- `evidenceSignal`（可选）：旁证数据描述（如某 60 秒窗评论量、在线变化），只展示不计分。缺失写 `—` 或交由默认文案。
- `sideEvidenceNote`（可选）：旁证混杂说明（如当时付费流量占比高、无独立因果）。
- `extraTemplate`（可选）：补充句模板（没有则不填，不要留“—”占位框）。
- `complianceFlag`（可选）：中文合规提醒文本（仅提醒不叠加扣分）。
- `isViolation`（可选布尔）：是否经严格确认的违规类型（`true` 时扣 −3，默认 `false` 扣 −5）。确认条件见 `scoring-model.md`。
- `rewrites`（必填，**字符串数组长度必须为 4**）：按固定顺序给 4 种第一人称可直接念的话术：
  1. 自然顾问式
  2. 真诚稳重式
  3. 有感染力的主播口播
  4. 强营销促单式
  每段不少于 10 字；**不得出现具体金额数字**（脚本正则拦截 5 位以上连续数字或带“万/元/块”的数字，避免编造价格与优惠）。未知价格、补贴、优惠、库存数量用 `【口播前核对：…】` 或【变量名】占位（页面会高亮 `【…】`）。注意车型年款或排量写 `1.5` / `2.0` / 具体年款数字时避免紧跟“万/元/块”。
- `recommended`：推荐版下标，整数 `0`–`3`（默认 0）。一般选最适合门店人设的“自然顾问式”或“真诚稳重式”。
- `points`：提升要点，字符串数组，**至少 2 条**（折叠态露前 2 条，展开态全显）。

### 2.4 `goods`（优秀卡）

每个元素：
- `typeCode`：12 个优秀类型编码之一（`PE1`–`OE3`），全场不可重复。
- `modules`、`primaryModule`、`shortNote`：同问题卡规则。
- `quotes`：至少 1 条 `{ start, end, label? }` 原话锚点（优秀卡必须提供口播原话，不支持纯书面证据模式）。
- `contextSummary`、`goodWhy`（好在哪）、`variables`（变量位说明，如 `【车型】【场景】`）、`boundary`（适用边界，什么情况下别这么用）均为必填非空字符串。
- `template`：可直接套的句式模板，用 `【…】` 标变量，不得出现具体金额数字（同正则拦截规则）。
- `recurrence`（可选）：同类亮点其它出现位置说明。

### 2.5 `segments`（语义段与逐字稿精读）

每个元素 `{ "startLine": 1, "endLine": 4, "topic": "本段主题", "tag": "中性", "module": "open", "note": "复盘短注" }`：
- `startLine`、`endLine` 是 `transcript.txt` 的 1 起始行号（含首尾），`endLine >= startLine` 且不超过总行数。
- 建议按主题切换切 25–60 段覆盖全场（脚本按 `startLine` 排序后重新编号为第 01 段起，每页展示 4 段）。尽量让段落首尾相接、不互相重叠，方便观众评论和卡片定位。
- `tag` 常用 `"问题观察"`、`"优秀"`、`"中性"`、`"风险观察"`（页面非“优秀”/“中性”标签显示红色徽章；筛选“有卡片关联或风险提示”时会额外保留 `tag === "风险观察"` 的段）。
- `module` 填业务模块 key（`open`/`product`/`interact`/`objection`/`convert`/`rhythm` 或 `advice`）。
- `note` 写简短复盘短注，不需要手动填 `problemIds`/`goodIds`，脚本根据卡片锚点行号自动双向关联。

### 2.6 `timeline`（二级页“话术对照表”）

元素 `{ "kind": "p", "typeCode": "P1", "start": "原话起始子串", "end": "原话结束子串", "note": "信号摘要", "tag": "问题", "moduleLabels": ["车型卖点表达"] }`：
- `kind` 为 `"p"`（问题）或 `"g"`（优秀）。脚本从对应数组里找同 `typeCode` 的卡做关联跳转；找不到时会回退到该数组第一张卡，所以**务必写真实存在的 `typeCode`**，最好与该行主题一致。
- `start`/`end` 原话锚点规则同前（必须在转写中精确匹配，不能写带省略号拼接的非连续片段）。`note` 里不要再手动写“关联问题卡 03”之类内部编号，页面关联由脚本生成“看卡片”按钮。
- `tag` 只能取 `"问题"`、`"优秀"` 或 `"中性"`（其他值按中性显示）。`moduleLabels` 可省略，默认取关联卡片前 2 个模块中文名。`delta` 一般省略，由卡片加减分自动生成。

### 2.7 `curveEvents`（曲线事件签）

元素 `{ "t": "16:22", "label": "问错了", "kind": "bad", "segNo": 13 }`：
- `t` 为北京时间 `HH:MM`（24 小时制，小时和分钟均两位），**必须等于曲线某一个分钟点的 `t`** 才会在主图上画出标签（曲线分钟点可在 `backend_summary.json` 的 `curveSummary` 或运行一次 `prepare_data` 后 `review_data.json` 的 `curve` 里查看，建议先算好时间或按开播分钟整数推算核对）。落在非整数分钟时间点的事件，可取最接近的那一分钟并在 `label` 保持简短（标签宽度有限，控制在 4–8 个汉字最佳）。
- `label` 简短中文事件名；`kind` 取 `"good"`（绿）、`"bad"`（红）或 `"lead"`（橙棕）。
- `segNo` 可省略，省略时脚本按时间自动映射到最近的语义段编号（填已知的语义段顺序号也可以，脚本会校验该号存在）。

### 2.8 `commentTopics`（评论内容分析主题）

元素 `{ "topic": "外观颜色咨询", "tag": "回应较好", "replyStatus": "主播口头接住并带看……", "idxs": [1, 5, 12] }`：
- `idxs` 为 `comments_index.txt` 里的观众评论 `[#数字]`。所有主题之间 `idxs` 不得重复，脚本会严格校验互斥性与序号存在性。
- 未写进任何主题的观众评论会自动汇总为一个“其他零散评论”主题（条数守恒）。若某主题最后 `idxs` 为空会被忽略。
- `tag` 取 `"回应较好"`（绿徽章）、`"部分回应"`（琥珀徽章）或其他中文（如 `"未收口"`，显示红徽章）。

## 3. 文案中的数字与代码禁则

- 模型写的非原话叙述里，金额和百分比也可直接交给 `fmtVisible` 规范化（金额写 `¥512.75` 会被转为 `¥513`，`4.37%` 会转为 `4.4%`）；但希望保留精确值对账时放 `tip`（本契约中无需自己拼 KPI tip，脚本已生成）。
- 原话 `start`/`end` 引文本身和逐字稿正文不经过数字格式化。
- 任何会进入页面展示的字段（`title`、`shortNote`、`diagnosis`、`note`、`evidence`、`facts`、`analysis`、`compliance` 等）都不要写 `P0`/`P1`/`P2` 优先级、`W1`/`E1` 卡号、`open_id`、`room_id`、客户手机号、客户姓名或 UUID 形式的 open_id。`qa_report.js` 会逐页检查并拦截。
