import fs from "node:fs";
import { parse, parseScan, stats, matchTitle } from "./parse-ocr.mjs";

const OUT = "D:/思政刷题/assets/bank";
const isCJK = (s) => /[\u3000-\u9fff]/.test(s);
function joinCn(parts) {
  return parts.reduce((acc, p) => {
    if (!acc) return p;
    if (!p) return acc;
    return acc + (isCJK(acc.slice(-1)) && isCJK(p[0]) ? "" : " ") + p;
  }, "");
}
function tidy(s) {
  return (s || "").replace(/(?<=[\u4e00-\u9fff])\s+(?=[\u4e00-\u9fff])/g, "")
    .replace(/\s+([，。；：？！、）】」』])/g, "$1")
    .replace(/([（【「『])\s+/g, "$1")
    .replace(/\s{2,}/g, " ")
    .replace(/([，。；：？！])\s*(?=[\u4e00-\u9fff])/g, "$1")
    .trim();
}
const CN = ["一","二","三","四","五","六","七","八","九","十"];
function cnNum(n) {
  const d = "零一二三四五六七八九";
  if (n <= 10) return n === 10 ? "十" : d[n];
  if (n < 20) return "十" + d[n % 10];
  return "二十" + (n % 20 ? d[n % 20] : "");
}

// ---- 清洗 ----
function fixQuotes(s) {
  var a = (s.match(/《/g) || []).length, b = (s.match(/》/g) || []).length;
  if (a > b) s = s + "》".repeat(a - b);
  else if (b > a) s = s.replace(/》/g, "");
  var c = (s.match(/“/g) || []).length, d = (s.match(/”/g) || []).length;
  if (c > d) s = s + "”".repeat(c - d);
  return s;
}
function cleanStem(s) {
  s = tidy(s || "");
  s = s.replace(/[（(]\s*[〇○oO0]?\s*[)）]/g, "（）");
  s = s.replace(/[〇○oO0]$/, "（）");
  s = s.replace(/[（(]\s*$/,"（）").replace(/\s*[)）]$/, "）");
  return fixQuotes(s).trim();
}
function cleanOpt(s) {
  s = tidy(s || "");
  s = s.replace(/^[A-Za-z]\s*(?=[\u4e00-\u9fa5])/, "");
  s = s.replace(/^[.．、，:：]\s*/, "");
  return fixQuotes(s).trim();
}
function goodQ(q) {
  if (!q.stem || q.stem.length < 6) return false;
  if (q.type === "judge") return q.options.length === 2 && q.answer.length === 1;
  if (!q.options || q.options.length < 4) return false;
  if (q.options.some((o) => !o || o.length < 2)) return false;
  var set = new Set(q.options);
  if (set.size !== q.options.length) return false;
  if (!q.answer || !q.answer.length || q.answer.some((a) => a >= q.options.length)) return false;
  return true;
}
const stemKey = (s) => s.replace(/[^\u4e00-\u9fff]/g, "").slice(0, 18);


// ---- 近现代史：教材十章（OCR 合并两轮）+ 原有四套机考卷 ----
const tShi = JSON.parse(fs.readFileSync("D:/思政刷题/tools/titles.json", "utf8")).shigang;
const a = parseScan("D:/思政刷题/_ocrM_shigang.json", { titles: tShi });
const b = parseScan("D:/思政刷题/_ocr5_shigang.json", { titles: tShi });
const norm = (s) => s.replace(/[^\u4e00-\u9fff]/g, "");
const score = (x) => (x.type === "judge" ? 1 : x.options.length * 10) + x.stem.length / 100;
const best = new Map();
for (const q of [...a, ...b]) {
  const k = q.page + "|" + norm(q.stem).slice(0, 12);
  const prev = best.get(k);
  if (!prev || score(q) > score(prev)) best.set(k, q);
}
const textbook = [...best.values()].sort((x, y) => x.page - y.page || (x.no || 0) - (y.no || 0));
console.log("近现代史 教材章", textbook.length, JSON.stringify(stats(textbook).byType));

const old = fs.readFileSync("D:/思政刷题/_old_shigang.js", "utf8");
const oldArr = JSON.parse(old.slice(old.indexOf("= [") + 2, old.lastIndexOf("]") + 1));

const shiChaptersAll = tShi.map((t, i) => ({ i, short: "第" + cnNum(i + 1) + "章", full: t }));
const usedShi = new Set(textbook.map((q) => tShi.indexOf(q.chapter)));
const shiChapters = [];
const shiMap = new Map();
for (const c of shiChaptersAll) if (usedShi.has(c.i)) { shiMap.set(c.i, shiChapters.length); shiChapters.push({ i: shiChapters.length, short: c.short, full: c.full }); }
const COMP = shiChapters.length;
shiChapters.push({ i: COMP, short: "综合卷", full: "四套机考卷（大工近代史四套机考题）" });

const shigang = [];
const shiKeys = new Set();
let dropped = 0;
for (const q of textbook) {
  const ci0 = Math.max(0, tShi.findIndex((t) => t === q.chapter));
  const ci = shiMap.get(ci0);
  const item = {
    type: q.type,
    chapter: ci,
    chapterName: shiChapters[ci].short,
    section: "",
    stem: cleanStem(q.stem),
    options: q.options.map(cleanOpt),
    answer: q.answer,
    explanation: tidy(q.explanation || ""),
    quote: "",
    page: q.page,
    difficulty: 2,
    source: "scan",
  };
  if (!goodQ(item)) { dropped++; continue; }
  const k = stemKey(item.stem);
  if (shiKeys.has(k)) { dropped++; continue; }
  shiKeys.add(k);
  shigang.push(item);
}
let compDrop = 0;
for (const q of oldArr) {
  const item = { ...q, chapter: COMP, chapterName: "综合卷", source: q.source || "pdf",
    stem: cleanStem(q.stem), options: (q.options || []).map(cleanOpt) };
  if (!goodQ(item)) { dropped++; continue; }
  const k = stemKey(item.stem);
  if (shiKeys.has(k)) { compDrop++; continue; }
  shiKeys.add(k);
  shigang.push(item);
}
shigang.forEach((q, i) => { q.id = "sg" + (i + 1); });
console.log("近现代史 丢弃", dropped, "综合卷与教材重复去除", compDrop);
console.log("近现代史 总", shigang.length, "章节数", shiChapters.length);

// ---- 毛概：OCR 解析 ----
const tMao = JSON.parse(fs.readFileSync("D:/思政刷题/tools/titles.json", "utf8")).maogai;
const maoRaw = parse("D:/思政刷题/_ocr2_maogai.json", { titles: tMao });
console.log("毛概", maoRaw.length, JSON.stringify(stats(maoRaw).byType));
const maoUsed = new Set(maoRaw.map((q) => tMao.indexOf(q.chapter)));
const maoChapters = [];
const maoMap = new Map();
for (let i = 0; i < tMao.length; i++) if (maoUsed.has(i)) { maoMap.set(i, maoChapters.length); maoChapters.push({ i: maoChapters.length, short: i === 0 ? "导论" : "第" + cnNum(i) + "章", full: tMao[i] }); }
const maogai = [];
const maoKeys = new Set();
let maoDrop = 0;
for (const q of maoRaw) {
  const ci = maoMap.get(Math.max(0, tMao.indexOf(q.chapter)));
  const item = {
    type: q.type,
    chapter: ci,
    chapterName: maoChapters[ci].short,
    section: "",
    stem: cleanStem(q.stem),
    options: q.options.map(cleanOpt),
    answer: q.answer,
    explanation: tidy(q.explanation || ""),
    quote: "",
    page: q.page,
    difficulty: 2,
    source: "scan",
  };
  if (!goodQ(item)) { maoDrop++; continue; }
  const k = stemKey(item.stem);
  if (maoKeys.has(k)) { maoDrop++; continue; }
  maoKeys.add(k);
  maogai.push(item);
}
maogai.forEach((q, i) => { q.id = "mg" + (i + 1); });
console.log("毛概 丢弃", maoDrop, "保留", maogai.length);

fs.writeFileSync(OUT + "/shigang.js",
  'window.SZ_BANK = window.SZ_BANK || {};\nwindow.SZ_BANK["shigang"] = ' + JSON.stringify(shigang) + ";\n");
fs.writeFileSync(OUT + "/maogai.js",
  'window.SZ_BANK = window.SZ_BANK || {};\nwindow.SZ_BANK["maogai"] = ' + JSON.stringify(maogai) + ";\n");
fs.writeFileSync("D:/思政刷题/_chapters.json", JSON.stringify({ shigang: shiChapters, maogai: maoChapters }, null, 1));
console.log("WROTE banks");
