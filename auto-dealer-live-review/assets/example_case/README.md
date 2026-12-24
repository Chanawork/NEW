# 虚构离线示例（全品牌通用模板自检用）

本目录所有品牌、门店、城市、车型、参数、观众昵称、评论、线索和指标均为**纯虚构合成数据**，不含任何真实门店或客户信息，只用于在没有懂车云店登录态的电脑上离线自检模板、评分计算和报告构建。

## 快速运行（复制到临时目录再跑，避免污染包内示例）

```bash
SKILL_DIR="/path/to/auto-dealer-live-review"
TMP_CASE="$PWD/example_run"
mkdir -p "$TMP_CASE"
cp "$SKILL_DIR/assets/example_case/"{detail.json,transcript.txt,content.json} "$TMP_CASE/"

node "$SKILL_DIR/scripts/prepare_data.js" --dir="$TMP_CASE"
node "$SKILL_DIR/scripts/build_report.js" --dir="$TMP_CASE" --out="$TMP_CASE/虚构示例_直播话术复盘.html"
node "$SKILL_DIR/scripts/qa_report.js" --html="$TMP_CASE/虚构示例_直播话术复盘.html" --dir="$TMP_CASE"
```

预期结果：综合分 70，四维分别为产品 91、互动 92、留资 91、异议 96；构建出单文件自包含 HTML，自动化 QA 全部通过。
