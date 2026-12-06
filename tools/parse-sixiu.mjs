import fs from "node:fs";

const pages = JSON.parse(fs.readFileSync("D:/思政刷题/_new_pdf.json", "utf8"));
const NOISE = /(更多大工学习考试资料|DLUT0911|QQ：|^\s*\d{1,3}\s*$)/;
const clean = (s) => s.replace(/\s+/g, " ").trim();

const chapters = [];
const questions = [];
const answers = new Map(); // "chapter|type|no" -> letters

let chapter = null;
let type = null;
let cur = null;
let mode = "questions"; // questions | answers

// 从一行里切出「题干 + 内联选项」：找 A,B,C,D 顺序连续出现的字母位
function splitOpts(line) {
  const pos = [];
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c < "A" || c > "E") continue;
    const prev = i ? line[i - 1] : "";
    if (prev && /[A-Za-z0-9]/.test(prev)) continue;
    const nxt = line[i + 1] || "";
    if (nxt && !/[、.．,，:：\s\u3000“”"‘’'（(]/.test(nxt)) continue;
    pos.push(i);
  }
  let best = null;
  for (let s = 0; s < pos.length; s++) {
    const seq = [pos[s]];
    let expect = line.charCodeAt(pos[s]) + 1;
    for (let j = s + 1; j < pos.length; j++) {
      if (line.charCodeAt(pos[j]) === expect) { seq.push(pos[j]); expect++; }
    }
    if (!best || seq.length > best.length) best = seq;
  }
  if (!best || !best.length) return { pre: line, opts: [] };
  const opts = [];
  for (let k = 0; k < best.length; k++) {
    const p = best[k];
    const end = k + 1 < best.length ? best[k + 1] : line.length;
    const t = line.slice(p + 1, end).replace(/^[、.．,，:：\s\u3000]+/, "").replace(/^[“”"‘’'（(]+/, "");
    opts.push({ letter: line[p], text: clean(t) });
  }
  return { pre: line.slice(0, best[0]).trim(), opts };
}

const CH_RE = /^(绪论|第[一二三四五六七八九十]+章)\s*(.*)$/;
const TYPE_RE = /^[一二]、\s*(单项选择|多项选择)题/;

const DBG = process.env.DBG === "1";
function commit() {
  if (!cur) return;
  if (!cur.stem || cur.options.length < 2) { if (DBG) console.log("DROP", cur.chapter, cur.type, cur.no, (cur.stem||"").slice(0,40), "opts=" + cur.options.length); cur = null; return; }
  if (chapter) cur.chapter = chapter;
  questions.push(cur);
  cur = null;
}

for (const pg of pages) {
  const raw = pg.t.split("\n").map((s) => s.replace(/\u00a0/g, " "));
  const isAnswerPage = raw.some((l) => /^题号$/.test(l.trim())) && raw.some((l) => /^答案$/.test(l.trim()));
  if (isAnswerPage) {
    commit();
    mode = "answers";
    let nums = [];
    let ans = [];
    let pendingType = null;
    const flush = () => {
      if (nums.length && ans.length) {
        const t = ans.some((a) => a.length >= 2) ? "multi" : (pendingType || "single");
        const n = Math.min(nums.length, ans.length);
        for (let i = 0; i < n; i++) answers.set((chapter || "?") + "|" + t + "|" + nums[i], ans[i]);
      }
      nums = []; ans = [];
    };
    for (const line0 of raw) {
      const line = line0.trim();
      if (!line || /更多大工学习考试资料|DLUT0911|QQ：/.test(line)) continue;
      const mType = TYPE_RE.exec(line);
      if (mType) { flush(); pendingType = mType[1] === "单项选择" ? "single" : "multi"; continue; }
      const mCh = CH_RE.exec(line);
      if (mCh && line.length < 20) { flush(); chapter = clean(line); continue; }
      if (/^题号$/.test(line)) { flush(); continue; }
      if (/^答案$/.test(line)) { continue; }
      if (/^\d{1,3}$/.test(line)) { nums.push(parseInt(line, 10)); continue; }
      if (/^[A-E]{1,5}$/.test(line)) { ans.push(line); continue; }
    }
    flush();
    continue;
  }

  // 题目页
  const isToc = raw.some((l) => /\.{8,}/.test(l));
  let started = false;
  for (const line0 of raw) {
    const line = line0.trim();
    if (!line || NOISE.test(line)) continue;
    const mCh = CH_RE.exec(line);
    if (mCh && line.length < 30 && !/[（(]/.test(line)) {
      commit();
      chapter = clean(line);
      if (!chapters.includes(chapter)) chapters.push(chapter);
      type = null;
      continue;
    }
    const mType = TYPE_RE.exec(line);
    if (mType) { commit(); type = mType[1] === "单项选择" ? "single" : "multi"; continue; }
    const mSplit1 = /^(\d)\s+(\d{1,2})\s*[、.．]\s*(.*)$/.exec(line);
    const mSplit2 = /^(\d{1,2})\s+(\d)\s*[、.．]\s*(.*)$/.exec(line);
    const mQ = mSplit1
      ? [null, mSplit1[1] + mSplit1[2], mSplit1[3]]
      : mSplit2
        ? [null, mSplit2[1] + mSplit2[2], mSplit2[3]]
        : /^(\d{1,3})\s*[、.．]\s*(.*)$/.exec(line);
    if (mQ && type) {
      commit();
      const sp = splitOpts(mQ[2]);
      cur = { no: parseInt(mQ[1], 10), type, stem: sp.pre, options: sp.opts, chapter: null };
      continue;
    }
    if (!cur) continue;
    // 选项行（可能一行多个、也可能与题干同一行）
    const sp = splitOpts(line);
    if (sp.opts.length) {
      const nextLetter = String.fromCharCode(65 + cur.options.length);
      if (sp.opts[0].letter === nextLetter) {
        for (const o of sp.opts) cur.options.push(o);
        continue;
      }
    }
    // 续行
    if (cur.options.length) {
      const o = cur.options[cur.options.length - 1];
      o.text = clean(o.text + line);
    } else {
      cur.stem = clean(cur.stem + line);
    }
  }
}

// 归并答案
let miss = 0;
for (const q of questions) {
  const key = (q.chapter || "?") + "|" + q.type + "|" + q.no;
  let v = answers.get(key);
  if (!v) { q.missing = true; miss++; continue; }
  q.answer = v.split("").map((c) => c.charCodeAt(0) - 65);
}
console.log("answers", answers.size, JSON.stringify([...answers.keys()].slice(0,5)));
console.log("chapters", chapters.length, JSON.stringify(chapters));
console.log("questions", questions.length, "missing answer", miss);
const byCh = {};
for (const q of questions) byCh[q.chapter] = (byCh[q.chapter] || 0) + 1;
console.log(JSON.stringify(byCh));
const byType = {};
for (const q of questions) byType[q.type] = (byType[q.type] || 0) + 1;
console.log(JSON.stringify(byType));
console.log("sample", JSON.stringify(questions.slice(0, 3), null, 1).slice(0, 900));
fs.writeFileSync("D:/思政刷题/_sixiu_raw.json", JSON.stringify(questions, null, 0));

const seen = new Set(questions.map(q => q.chapter + "|" + q.type + "|" + q.no));
const expect = {"绪论":[20,12],"第一章":[50,40],"第二章":[59,41],"第三章":[40,40],"第四章":[50,40],"第五章":[50,40],"第六章":[50,40],"第七章":[50,40],"第八章":[50,40]};
for (const ch of Object.keys(expect)) {
  for (const [i, t] of [[0,"single"],[1,"multi"]]) {
    const missN = [];
    for (let n = 1; n <= expect[ch][i]; n++) if (!seen.has(ch + "|" + t + "|" + n)) missN.push(n);
    if (missN.length) console.log("MISS", ch, t, missN.join(","));
  }
}
