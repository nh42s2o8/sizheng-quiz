import fs from "node:fs";
const raw = JSON.parse(fs.readFileSync("D:/思政刷题/_sixiu_raw.json", "utf8"));
const CH = [
  "绪论 珍惜大学生活 开拓新的境界",
  "第一章 追求远大理想 坚定崇高信念",
  "第二章 弘扬中国精神 共筑精神家园",
  "第三章 领悟人生真谛 创造人生价值",
  "第四章 注重道德传承 加强道德实践",
  "第五章 遵守道德规范 锤炼高尚品格",
  "第六章 学习宪法法律建设法治体系",
  "第七章 树立法治观念尊重法律权威",
  "第八章 行使法律权利 履行法律义务"
];
const idxOf = (name) => CH.findIndex((c) => c.startsWith(name));
const norm = (s) => s.replace(/[（(]\s*[)）]/g, "").replace(/[\s、，。．.；：？！“”"‘’'（）()《》-]/g, "");

const out = [];
const seen = new Set();
let drop = 0, fixed = 0, dup = 0;
for (const q of raw) {
  const ci = idxOf(q.chapter);
  if (ci < 0) { drop++; continue; }
  const stem = q.stem.replace(/\s+/g, " ").trim();
  const opts = q.options.map((o) => o.text.replace(/\s+/g, " ").trim());
  if (stem.length < 4 || opts.length < 2 || opts.some((o) => !o)) { drop++; continue; }
  let ans = [...new Set(q.answer)].sort((a, b) => a - b).filter((i) => i < opts.length);
  if (!ans.length) { drop++; continue; }
  let type = q.type;
  if (ans.length > 1 && type === "single") { type = "multi"; fixed++; }
  if (ans.length === 1 && type === "multi") { type = "single"; fixed++; }
  const key = norm(stem) + "|" + opts.join("/") + "|" + ans.join("");
  if (seen.has(key)) { dup++; continue; }
  seen.add(key);
  out.push({ type, ci, stem, opts, ans });
}
out.sort((a, b) => a.ci - b.ci || (a.type === "multi" ? 1 : 0) - (b.type === "multi" ? 1 : 0));
const bank = out.map((q, i) => ({
  id: "sx" + (i + 1),
  type: q.type,
  chapter: q.ci,
  chapterName: CH[q.ci],
  section: "",
  stem: q.stem,
  options: q.opts,
  answer: q.ans,
  explanation: "",
  quote: "",
  page: 0,
  difficulty: 2,
  source: "pdf"
}));
fs.writeFileSync("D:/思政刷题/assets/bank/sixiu.js", "window.SZ_BANK = window.SZ_BANK || {};\nwindow.SZ_BANK[\"sixiu\"] = " + JSON.stringify(bank) + ";\n");
const byCh = {}, byType = {};
for (const q of bank) { byCh[q.chapterName] = (byCh[q.chapterName] || 0) + 1; byType[q.type] = (byType[q.type] || 0) + 1; }
console.log("total", bank.length, "drop", drop, "dup", dup, "typeFixed", fixed);
console.log(JSON.stringify(byCh, null, 0));
console.log(JSON.stringify(byType));
console.log("size", fs.statSync("D:/思政刷题/assets/bank/sixiu.js").size);
