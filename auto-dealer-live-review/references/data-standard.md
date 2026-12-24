# 数据源、指标口径与证据纪律

## 1. 唯一数据链路

- 经营与互动数据：懂车云店后台只读 HTTP 接口，在已登录浏览器页面上下文内 `fetch(..., { credentials: 'include' })` 调用。
- 口播证据：直播回放 m3u8 由 ffmpeg 在本机拉流转 16k 单声道 wav，再由本机 SenseVoice（sherpa-onnx）离线转写。音频、转写文本不上传任何云端语音识别服务。
- 不提供“手动上传转写 TXT 替代自动抓取”的兜底流程。
- 所有接口前缀均为 `/motor/dealer/jdc_saas`。

## 2. 账号与场次发现（去门店映射表）

1. 登录校验：`GET /motor/dealer/jdc_saas/matrix_rank/account/member/list`，返回 `status === 0` 且 `data.members` 为数组即视为已登录。不通过读取 Cookie 判断登录。
2. 账号发现：合并请求 `member/list` 与 `member/list?has_live_scope=1`，按 `members[].user_info.open_id` 去重，得到 `open_id`、昵称 `user_info.nickname` / `name`、抖音号 `aweme_id`、`shop_name`、`tenant_name`、`city_name`。`--account` 关键词对名称、门店、主体、抖音号、城市做大小写不敏感匹配。
3. 场次列表：`POST /data/module_indicator/live_room_rank`，body 为 `{ open_ids: [...], fw_account_ids: [], filter_time_range: { min, max }, page, page_size: 100, account_type: 3 }`。脚本约束：
   - `open_ids` 每批不超过 20 个；
   - 时间窗切成不超过约 6.25 天的片段，且 `max` 封顶为当前秒级时间戳（超过当前时间会报业务参数错误）；
   - 按 `room_id` 去重，读取 `live_start_time`、`live_end_time`、`live_duration`、`live_watch_uv`、`live_ascribe_distinct_chance_cnt`、`ad_cost`、`dy_nick_name`、`live_room_title`。
4. 单场定位：`GET /live/room/info?room_id=<id>` 读取 `data.room` 的 `owner_info`（含 `account_name`、`open_id`、`main_dy_open_id`、`dealer_id`）、`start_time`、`end_time`、`title`。报告门店名取 `owner_info.account_name`（缺失时用 `dy_nickname`），来自后台本身，不写死任何门店。

## 3. 单场明细接口清单

以下路径均拼在前缀 `/motor/dealer/jdc_saas` 后：

| 落盘 key | 方法 | 路径 | 关键 body / query |
|---|---|---|---|
| `info` | GET | `/live/room/info` | `room_id` |
| `overviewCfg` | POST | `/live/screen/overview/config` | `{}` |
| `overview` | POST | `/live/screen/overview/data` | `{ room_id, is_private: false }` |
| `trend` | POST | `/live/screen/trend/data` | `{ room_id, is_private: false, time_dimension: 0 }` |
| `trendCfg` | POST | `/live/screen/trend/config` | `{ room_id }` |
| `trafficDetail` | POST | `/live/screen/traffic_source_detail` | `{ room_id }` |
| `trafficTrend` | POST | `/live/screen/traffic_source_trend` | `{ room_id, time_dimension: 'stat_time_minute' }` |
| `profile` | POST | `/data/screen/watched_user_profile` | `{ room_id, filter_time_range: { min: start, max: end } }` |
| `imAnalysis` | POST | `/data/screen/im_msg_analysis` | `{ room_id, query_type: 1, isLiving: false, page_size: 100000 }` |
| `comments` | GET | `/live/screen/comment/list_history_im` | `room_id`、`page_num=1`、`page_size=10000` |
| `clues` | POST | `/data/screen/clue_analysis_list` | `{ room_id, filter_time_range: { min, max }, dealer_id, page_size: 500, page_num: 1 }` |
| `replay` | GET | `/live/data/screen/get_replay_url` | `room_id` |

## 4. 指标映射：按 config_map 的 key，不按写死编号

`overview/config` 与 `trend/config` 返回的 `data.config_map` 编号体系不同，**绝不能把概览的列号套到趋势上，也不能跨场次写死列号**。统一用 `config_map[id].key` 把 `data_map` 或 `points[].data_map` 映射为字段名，找不到再用已核实的兜底编号。

概览常用 `key`（括号内为测试期见过的 id，仅供排查参考，代码以 key 为准）：
- `watch_uv`（场观/累计观看人数）、`watch_count`（观看次数）、`show_uv`（曝光人数）、`show_count`（曝光次数）
- `cost`（广告消耗，原值可能带两位小数）、`clue_cost`、`clue_uv`（全场景商机数）、`clue_uv_watch_uv_ratio`、`form_count`、`form_uv`
- `watch_duration`（人均观看时长秒数）、`chat_uv`（私信人数）、`max_watch_uv_by_minute_max`、`max_watch_uv_by_minute_avg`、`watch_count_over1m`
- `interaction_uv`、`interaction_ratio`、`like_uv`、`like_count`、`comment_uv`、`comment_count`、`follow_uv`、`follow_ratio`
- `windmill_show_count`、`windmill_click_count`、`windmill_click_count_windmill_show_count_ratio`、`windmill_card_click_uv`
- `card_show_count`、`card_click_count`、`card_click_count_card_show_count_ratio`、`natural_traffic_ratio`、`promotion_traffic_ratio`

趋势 4 指标（其余指标不画进曲线）：
- 在线人数：`max_watch_uv_by_minute`（兜底 id `2`）
- 评论数：`comment_count_by_minute`（兜底 id `7`）
- 小风车点击数：`windmill_click_count_by_minute`（兜底 id `10`）
- 留资数（全场景线索人数）：`clue_uv_by_minute`（兜底 id `9`）

趋势图固定为 1 张在线主图 + 3 张同时间轴小图（评论、小风车点击、留资），画事件签 `t`（北京 `HH:MM`）必须精确命中曲线某点的 `HH:MM` 才会在主图上显示标签。

## 5. 回放时间轴与对轴

- 回放 m3u8 地址形如 `..._1763500000_1763503600_record.m3u8`，用正则 `_(\d{10})_(\d{10})_record\.m3u8` 提取第一个 10 位秒级时间戳作为 `detail.replayStartTs`；匹配不到时兜底用 `room.start_time`。
- 转写每行 `[MM:SS-MM:SS] 文本` 是相对回放起点的秒数。行内单句近似位置按起止子串在该行文本中的字符位置做线性插值，再叠加 `replayStartTs` 得到北京时间。
- 卡片展示“开播后约 MM:SS（北京 HH:MM:SS）”与“转写区间 MM:SS–MM:SS”，明确标注近似区间，不伪造毫秒级精度。
- 评论时间使用接口 `event_time` 绝对秒级时间戳。若评论相对开播时间早于 0 或明显偏离转写区间，先检查 `replayStartTs` 与 `start_time` 差值（通常只有几秒），并在证据假设里说明。

## 6. 数字展示精度

- 一级、二级页面**可见的金额一律取整**并加千分位（如 `¥512.75` 显示为 `¥513`），**可见百分比一律保留 1 位小数**（如 `4.37%` 显示为 `4.4%`、`0.28%` 显示为 `0.3%`）。
- 指标卡“高 / 低多少”的差值也保留 1 位小数（“个百分点”或“秒”）。
- 悬停 `?` 批注（`tip`）保留后台原始精确值方便对账（例如 `¥512.75`、`4.37%`、`0.28%`）。
- 排量与动力参数（`1.5T`、`2.0T`、`L2` 等）以及**逐字原话、逐字稿正文**不做取整或数字改写，原话保留 ASR 原字（含同音错字，疑点标 `[待核验]`）。
- `prepare_data.js` 中的 `fmtVisible` 只作用于模型写的指标/叙述/标签文本，自动把 `¥金额` 取整、把 `X%` 统一为 `toFixed(1)%`，不要把它用于原话。

## 7. 一级 KPI 两行公式与参考线

第一行（重要转化结果，卡片较大）固定 5 张，顺序不可换：
1. **场观**：`watch_uv` 人（副标观看次数 `watch_count`、曝光人数 `show_uv`）。
2. **投流消耗**：`cost` 取整为 `¥xxx`（副标付费流量占比 `promotion_traffic_ratio`，tip 写原值精确到分）。
3. **私信量**：大屏 `chat_uv` 人（副标“用户实际开口 X 人”：统计 `im_msg_analysis` 返回会话中 `msg_cnt > 0` 的人数，未发消息的会话属于商家主动问候触发，不算开口）。
4. **线索量**：全场景商机数 `clue_uv` 人（副标线索明细路径 `retention_path` 分布与表单提交 `form_count`；留资率未达 1.5% 时卡片标红 `danger`）。
5. **CPL**：`cost ÷ clue_uv` 取整为 `¥xxx`。当 `clue_uv = 0` 时显示 `—` 并注明线索为 0 无法计算，**绝不用 ¥0 冒充**。

第二行（过程关注指标，卡片更矮、数字字号更小，宽度与第一行完全一致）固定 5 张，顺序不可换：
1. **人均观看时长**：`watch_duration` 秒，参考标准 `≥ 30 秒`。
2. **曝光进入率**：`watch_uv ÷ show_uv`（精确比值计算，不拿四舍五入后的字符串二次计算），参考标准 `≥ 3.0%`。
3. **互动率**：`interaction_uv ÷ watch_uv`（点赞、评论、分享去重人数占比），参考标准 `≥ 3.0%`；同时核对评论人数 `comment_uv` 是否过低（警惕互动率全靠点赞撑起）。
4. **小风车点击率**：`windmill_click_count ÷ windmill_show_count`（次数口径，只算小风车不算讲解卡），参考标准 `≥ 4.0%`。
5. **留资率**：`clue_uv ÷ watch_uv`（用户确认的公式：全场景线索人数 ÷ 场观），参考标准 `≥ 1.5%`。

以上参考线是门店运营参考线，不是平台官方考核线；页面注明这一点。页面不出现“核心转化数据 / 过程关注指标”分组标题字眼。

## 8. 漏斗与画像口径

- 转化漏斗固定 4 级（单位：人）：`曝光人数 show_uv` → `场观 watch_uv` → `互动人数 interaction_uv` → `全场景线索 clue_uv`。
  - 中间各行右侧显示相对上一层的转化率；最后一行右侧显示“互动转线索”转化，下方另标“占场观 xx.x%”留资率。底部结论用脚本按参考线自动判断断点，不要写死。
  - 页面已删除“小风车专项漏斗”，不要再加回来。小风车数据放在流量来源横条的 `compNote` 与直播大屏指标组里。
- 画像漏斗固定 3 个，排在转化漏斗右侧同一行：年龄（`kind_key = 1`）、性别（`kind_key = 2`，`man` 映射为男、`woman` 映射为女）、城市（`kind_key = 4`，过滤 `unknown` 和 0 值）。
- 画像接口只返回取整到个位的百分比（`detail_value` 如 `'48%'`），**没有人头数**。只展示占比（格式化为 `48.0%`），绝不拿场观去反推各分段人数。悬停 `?` 批注列出原始占比字符串。

## 9. 评论与书面回复证据

- 官方账号判定：`open_id` 属于 `room.owner_info.open_id` 或 `main_dy_open_id`（及内部声明的商家 ID）。官方评论不进入二级页评论列表（列表只放观众发言，观众编号按首次发言顺序编为 `观众 A`、`观众 B`…带空格的规范格式），但官方回复质量用于计算 `I2` 书面模板化等诊断与评论回应主题状态。
- 官方回复展示前去掉开头 `@...`，换成 `@观众（昵称已隐去）` 形式，并统计去掉开头 `@` 后不同正文的种数（判断是否全员同一句模板）。
- 评论正文里出现的已知评论者完整昵称统一替换为 `某观众`；手机号用正则全局替换为 `手机号已隐去`。口播里念出的观众昵称/同事姓名由模型在 `maskNames` 显式声明后替换。
- 私信证据只使用会话数和消息条数状态（`msg_cnt`），不读取也不展示客户私信聊天正文。线索列表只统计来源路径和时间，客户姓名、电话、`wechat_id` 不写入页面。
- 评论主题 `commentTopics` 的 `idxs` 使用 `comments_index.txt` 中的 `[#数字]`，各主题互斥；未分配的评论由脚本自动并入“其他零散评论”，保证条数总和等于观众评论总数。

## 10. 60 秒旁证与因果纪律

- 单个分钟指标起伏不能证明某句话术有效或无效。只有至少两个独立且方向一致的信号、在约 60 秒观察窗内相继出现，并检查了前 5 分钟基线和投流进人等替代解释，才允许写“可能相关”。
- 不满足上述条件时，只写“时间上前后相继 / 并存，原因待验证”，并说明投流结构、自然与付费占比等混杂因素。大屏的付费/自然流量占比与按观看次数计算的来源分布可以辅助说明是否依赖投流进人。
- 大屏“最高在线 / 平均在线”与趋势曲线逐分钟在线均值口径可能略有差异，页面并列时如实注明统计口径不同，不强行拉平。
