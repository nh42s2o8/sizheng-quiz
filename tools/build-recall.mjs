// 由 D:/马原复习/马原回忆题题库.json 生成 assets/bank/recall.js
// 题库来源：kdocs「DUT至简｜马原共享题库」Sheet1「2026 题目」考后回忆
// 全部题目都标注为「2026 回忆」；原表未核实的题再标「题干/答案待核」。
import fs from "node:fs";

const SRC = "D:/马原复习/马原回忆题题库.json";
const OUT = "D:/思政刷题/assets/bank/recall.js";

const raw = JSON.parse(fs.readFileSync(SRC, "utf8"));

// 个别解析与答案不一致，这里按答案改写（recall2026-09 是答案 ADE，正文误写「前三项」）
const FIX = {
  "recall2026-09": "马克思主义的直接理论来源是德国古典哲学、英国古典政治经济学和英法空想社会主义（对应 A、D、E）。欧洲三大工人运动提供的是阶级基础，细胞学说、能量守恒与转化定律、生物进化论属于自然科学前提。"
};

const out = raw.map(function (q) {
  var pages = (q.textbookRef && q.textbookRef.pages) || [];
  var item = {
    id: q.id,
    type: q.type,
    chapter: q.chapter,
    chapterName: q.chapterName,
    section: q.section || "",
    stem: q.stem,
    options: q.options,
    answer: q.answer,
    explanation: FIX[q.id] || q.explanation || "",
    quote: "",
    page: pages[0] || 0,
    pageNote: pages.length > 1 ? pages.join(" / ") : "",
    difficulty: q.type === "judge" ? 1 : 2,
    source: "recall2026",
    tag: "2026 回忆",
    tagWarn: q.sourceStatus === "原题待核" ? "题干为改写·答案已核" : ""
  };
  return item;
});

var head =
  "/* 马原 2026 考后回忆题（75 题）：题目来自共享表格的考后回忆整理，不是真题。\n" +
  "   全部题目带「2026 回忆」标签；整理时补写题干的题再带「题干为改写·答案已核」标签。\n" +
  "   page 为教材（2023 年版）参考页码，仅供回查。 */\n" +
  "window.SZ_BANK = window.SZ_BANK || {};\n" +
  "window.SZ_BANK[\"recall\"] = ";

fs.writeFileSync(OUT, head + JSON.stringify(out, null, 0) + ";\n", "utf8");
console.log("wrote", OUT, out.length, "questions,", fs.statSync(OUT).size, "bytes");
console.log("warn:", out.filter(function (q) { return q.tagWarn; }).length, "pages:", out.filter(function (q) { return q.page; }).length);
