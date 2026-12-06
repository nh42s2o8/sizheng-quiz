# 思政刷题

思政课的机考题库刷题页：**马原 / 毛概 / 思修 / 习概**。纯静态网页，双击 `index.html` 或丢到任何静态托管上就能用，不需要联网、不需要后端。

- 在线地址：https://nh42s2o8.github.io/sizheng-quiz/ （旧地址 https://nh42s2o8.github.io/mayuan_quiz_dut/ 会自动跳转过来）
- 代码仓库：https://github.com/nh42s2o8/sizheng-quiz
- 题库规模：马原 1472 题、毛概 181 题、思修 750 题、习概 287 题

## 功能

- **课程选择**：进入先选课，各门课的做题进度、错题本、背题标记完全独立，互不影响。
- **练习**：单选 / 多选 / 判断混合抽题，可选章节、题型、题量（10 / 20 / 30 / 50 / 全部），也可只看没做过的题。
- **抽题带权重**：没做过的题优先出现，做错的题次之，连续答对的题出现概率大幅降低。
- **多选题防误提交**：多选只勾一项时按钮禁用并提示「请再选一项」，不会把多选题当成单选题判错。
- **即时判定 + 解析**：提交后立刻显示对错、正确答案与解析；有教材原文的题还会附带引文和页码。
- **错题本**：答错自动收录，可重练；答对后可自动移出（设置里可关）。
- **背题模式**：只翻题看答案与解析，不判分、不写错题本，可标记「背会」，支持跳题号、直接显示答案。
- **统计**：总正确率、各章正确率、各题型正确率、背题进度。
- **跨设备同步**：导出/导入进度 JSON，或生成一段「同步码」发到另一台设备粘贴恢复；同步码带课程标识，只在同一门课之间生效。
- **夜间模式**、桌面与手机自适应、键盘快捷键（1–4 / A–D 选择，Enter 提交 / 下一题，← → 前后翻题）。
- **水印**：页面上铺「(NH₄)₂S₂O₈ · 完全免费」底纹，防止被截图打包倒卖。

## 目录结构

```
index.html            入口（只有骨架，样式脚本都在 assets/）
assets/
  courses.js          课程清单：id、名称、题库路径、章节、题数
  app.js              全部逻辑（课程路由 + 练习/背题/错题本/统计 + 同步）
  style.css           样式（含深色主题、水印、课程卡片）
  bank/
    mayuan.js         马原 1472 题
    xigai.js          习概 287 题
    maogai.js         毛概 181 题
    sixiu.js          思修 750 题（绪论 + 八章，单选 417 / 多选 333）
tools/
  parse-banks.mjs     PDF → 题目 JSON 的解析器（文字版）
  parse-ocr.mjs       扫描件 OCR 结果 → 题目 JSON 的解析器
  ocr-pdf.py          PDF 逐页渲染 + RapidOCR 提字（含倾斜/旋转页纠正）
  build-ocr-banks.mjs 合并两轮 OCR 结果、清洗去重后生成题库
  build-banks.mjs     生成 assets/bank/*.js 并做完整性校验
  serve.mjs           本地预览服务器（node tools/serve.mjs，端口 8760）
  cdp.mjs             无头浏览器自动化测试辅助
  patch-bank.mjs      把 text/patches.json 与 text/explanations-handoff.json 幂等合并进题库
```

## 加一门课 / 换题库

1. 把题库整理成数组：每题 `{ id, type: "single"|"multi"|"judge", chapter, stem, options, answer, explanation }`，判断题 `options` 用 `["正确","错误"]`、`answer` 用 `[0]` / `[1]`。
2. 存成 `assets/bank/<id>.js`，内容是 `window.SZ_BANK = window.SZ_BANK || {}; window.SZ_BANK["<id>"] = [ ... ];`
3. 在 `assets/courses.js` 里加一条：`{ id, name, short, book, count, bank, note, chapters }`。

## 题库来源

- 马原：《马克思主义基本原理（2023年版）》教材、《大连理工马哲全程导学》与校本题库整理。
- 毛概：《毛泽东思想和中国特色社会主义理论体系概论》核心题库与解析（DUT至简/大工共享群，扫描件 OCR）。
- 习概：《习近平新时代中国特色社会主义思想概论》2023 题库。
- 思修：教研室《机考题库（2023年修订）带答案》文字版 PDF 解析（绪论 + 八章，750 题，仅单选与多选）。

四门课的解析现已全量覆盖（毛概、思修、习概原来缺的 1157 道按正确答案补写，存放在 `text/explanations-handoff.json`，由 `tools/patch-bank.mjs` 合并进题库）。

扫描件识别难免有错字，遇到读不通的题干/选项可以直接提 issue，或对照原书使用。

题库来自公开课件与教材整理，仅供复习使用；发现错题可以直接提 issue。
