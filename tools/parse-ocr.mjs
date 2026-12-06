import fs from "node:fs";

const NOISE = /夸克扫描王|极速扫描|公众号|大工共享群|DUT.?至简|留学界|Star-Aquarius|扫码|微信号/i;
const SECTION_RE = /^(?:\d{1,2}\s*[、.．]?\s*)?(单选题|多选题|判断题|简答题|论述题|辨析题)\s*(?:\d+\s*题)?$/;
const QSTART = /^(\d{1,3})\s*[.．、]\s*/;
const OPT_RE = /(?:^|[^A-Za-z0-9])([A-Fa-f])\s*[.．。、,，:：]\s*/g;

const strip = (s) => s.replace(/\s+/g, " ").trim();

function rowsOf(lines) {
  const rows = [];
  for (const l of lines.slice().sort((a, b) => a.y - b.y || a.x - b.x)) {
    const last = rows[rows.length - 1];
    if (last && Math.abs(l.y - last.y) <= 26) { last.parts.push(l); last.y = Math.min(last.y, l.y); }
    else rows.push({ y: l.y, parts: [l] });
  }
  return rows.map((r) => {
    r.parts.sort((a, b) => a.x - b.x);
    let s = "";
    for (const p of r.parts) {
      const t = p.t.trim();
      if (!t) continue;
      if (!s) { s = t; continue; }
      const space = /[A-Za-z0-9)$]$/.test(s) && /^[A-Za-z0-9(（$]/.test(t);
      s += (space ? " " : "") + t;
    }
    return strip(s);
  }).filter((t) => t && !NOISE.test(t));
}

function splitBlock(blockText) {
  const s = blockText;
  const marks = [];
  OPT_RE.lastIndex = 0;
  let m;
  while ((m = OPT_RE.exec(s))) {
    // 正则用 (?:^|[^A-Za-z0-9]) 吞掉字母前的一个字符：紧排时它就是上一选项的末字，
    // 所以上一段要切到字母本身的位置，而不是切到这个字符前面。
    const letterPos = m.index + m[0].indexOf(m[1]);
    marks.push({ letter: m[1].toUpperCase(), letterPos, bodyStart: OPT_RE.lastIndex });
  }
  const seq = [];
  let want = "A";
  for (const mk of marks) {
    if (mk.letter === want) { seq.push(mk); want = String.fromCharCode(want.charCodeAt(0) + 1); }
  }
  if (seq.length < 2) return { stem: s, options: [] };
  const stem = s.slice(0, seq[0].letterPos);
  const options = seq.map((mk, i) => ({
    text: strip(s.slice(mk.bodyStart, i + 1 < seq.length ? seq[i + 1].letterPos : s.length)).replace(/^[.．、:：\s]+/, ""),
  }));
  return { stem, options };
}

const fixChars = (s) => s.replace(/[\uFF10-\uFF19\uFF21-\uFF3A\uFF41-\uFF5A]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xFEE0));
const HEADER_RE = /核心题库与解析|中国近现代史纲要核心|毛泽东思想.*核心题库/;
const ANS_RE = /^答案\s*[:：.]?\s*(.*)$/;
const ANS_INLINE_RE = /^(.*?)\s*答案\s*[:：.]?\s*([A-Fa-f]{1,6}|正确|错误|对|错|√|×)\s*(.*)$/;

// 章标题识别：先比「第X章」序号，再比去掉标点后的包含关系（长度差 <= 2）
export function matchTitle(text, titles) {
  if (!titles || !titles.length) return "";
  const canon = (x) => x.replace(/[^\u4e00-\u9fff]/g, "");
  const t = canon(text);
  if (t.length < 2) return "";
  const num = (x) => {
    const m = canon(x).match(/^(第[一二三四五六七八九十]+章)/);
    return m ? m[1] : "";
  };
  const tn = num(text);
  if (tn) for (const full of titles) if (num(full) === tn) return full;
  for (const full of titles) {
    const f = canon(full);
    if (!f) continue;
    if (f === t) return full;
    if (Math.abs(f.length - t.length) <= 2 && (f.includes(t) || t.includes(f))) return full;
  }
  return "";
}

// 通用解析（行聚类版，适合干净的扫描件，如毛概习题.pdf）
export function parse(file, opts = {}) {
  const data = JSON.parse(fs.readFileSync(file, "utf8"));
  const byPage = new Map();
  for (const l of data.lines) {
    const t = fixChars(l.t).trim();
    if (!t || NOISE.test(t) || HEADER_RE.test(t)) continue;
    if (!byPage.has(l.p)) byPage.set(l.p, []);
    byPage.get(l.p).push({ ...l, t });
  }
  const pages = [...byPage.keys()].sort((a, b) => a - b);
  const out = [];
  let chapter = "", section = "", cur = null;

  const finish = () => {
    if (!cur) return;
    const c = cur;
    cur = null;
    let text = strip(c.stem.join(" "));
    if (!text || text.length < 4) { if (process.env.DBG) console.log("DROP stem", c.page, c.no, JSON.stringify(text)); return; }
    const split = splitBlock(text);
    let stemText = split.options.length >= 2 ? split.stem : text;
    stemText = strip(stemText).replace(/[（(]\s*[〇○oO0]?\s*[)）]\s*$/, "（）");
    const letters = (c.ans.match(/[A-Fa-f]/g) || []).join("").toUpperCase();
    const judged = !letters && /正确|错误|对|错|√|×/.test(c.ans);
    const entry = { chapter: c.chapter, no: c.no, type: judged ? "judge" : letters.length >= 2 ? "multi" : "single", stem: stemText, options: [], answer: [], explanation: strip((c.explanation || []).join(" ")), page: c.page, section: c.section || "" };
    if (judged) {
      entry.options = ["正确", "错误"];
      entry.answer = [/正确|对|√/.test(c.ans) ? 0 : 1];
    } else {
      if (split.options.length < 3) { if (process.env.DBG) console.log("DROP opts", c.page, c.no, JSON.stringify(split.options.map((o) => o.text))); return; }
      entry.options = split.options.map((o) => o.text);
      entry.answer = letters.split("").map((ch) => ch.charCodeAt(0) - 65).filter((n) => n >= 0 && n < entry.options.length);
      if (!entry.answer.length) { if (process.env.DBG) console.log("DROP ans", c.page, c.no, JSON.stringify(c.ans)); return; }
      entry.type = entry.answer.length > 1 ? "multi" : "single";
    }
    out.push(entry);
  };

  for (const p of pages) {
    const rows = rowsOf(byPage.get(p));
    for (const row of rows) {
      const head = matchTitle(row, opts.titles || []);
      if (head) { if (cur) finish(); chapter = head; section = ""; continue; }
      const sm = row.match(SECTION_RE);
      if (sm) { if (cur) finish(); section = /单选/.test(sm[1]) ? "single" : /多选/.test(sm[1]) ? "multi" : /判断/.test(sm[1]) ? "judge" : ""; continue; }
      const qm = row.match(QSTART);
      if (qm && row.length > qm[0].length + 2 && !/^\d+\s*题$/.test(row)) {
        if (cur) finish();
        cur = { page: p, no: Number(qm[1]), chapter, section, stem: [row.slice(qm[0].length).trim()], ans: "", explanation: [] };
        continue;
      }
      if (!cur) continue;
      const am = row.match(ANS_RE);
      if (am) { cur.ans = am[1]; finish(); continue; }
      const inl = row.match(ANS_INLINE_RE);
      if (inl) {
        if (inl[1]) cur.stem.push(inl[1]);
        cur.ans = inl[2];
        if (inl[3]) {
          if (/^解析/.test(inl[3])) cur.explanation.push(inl[3].replace(/^解析[:：]?\s*/, ""));
          else cur.stem.push(inl[3]);
        }
        finish();
        continue;
      }
      if (/^解析/.test(row)) { cur.explaining = true; cur.explanation.push(row.replace(/^解析[:：]?\s*/, "")); continue; }
      if (cur.explaining) { cur.explanation.push(row); continue; }
      cur.stem.push(row);
    }
  }
  if (cur) finish();
  return out;
}

const OPTLINE = /^([A-Fa-f])(?:\s*[.．。、,，:：]\s*|\s*)(\S.*)$/;
const QNUM = /^(\d{1,3})\s*[.．、?？]\s*(.*)$/;

export function parseScan(file, opts = {}) {
  const data = JSON.parse(fs.readFileSync(file, "utf8"));
  const byPage = new Map();
  for (const l of data.lines) {
    const t = fixChars(l.t).trim();
    if (!t || NOISE.test(t) || HEADER_RE.test(t)) continue;
    if (!byPage.has(l.p)) byPage.set(l.p, []);
    byPage.get(l.p).push({ ...l, t });
  }
  const pages = [...byPage.keys()].sort((a, b) => a - b);
  const PAGE_W = new Map();
  for (const [p, ls] of byPage) PAGE_W.set(p, Math.max(...ls.map((l) => l.x)) + 220);
  const out = [];
  let chapter = "", section = "";

  const finish = (blk) => {
    if (!blk) return;
    const stemText = strip(blk.stem.join(" ")).replace(/[()（）\s]+$/g, "").replace(/^[.．、:：\s]+/, "");
    const letters = (blk.ans.match(/[A-Fa-f]/g) || []).join("").toUpperCase();
    const judged = !letters && /正确|错误|对|错|√|×/.test(blk.ans);
    if (!stemText || stemText.length < 4) { if (process.env.DBG) console.log("DROP stem", blk.page, blk.no, JSON.stringify(stemText)); return; }
    let type = judged ? "judge" : letters.length >= 2 ? "multi" : "single";
    const entry = { chapter: blk.chapter, no: blk.no, type, stem: stemText, options: [], answer: [], explanation: "", page: blk.page };
    if (judged) {
      entry.options = ["正确", "错误"];
      entry.answer = [/正确|对|√/.test(blk.ans) ? 0 : 1];
    } else {
      const seq = [...blk.opts.keys()].sort();
      const optList = [];
      for (let k = 0; k < seq.length; k++) {
        if (seq[k] !== String.fromCharCode(65 + k)) break;
        optList.push(strip(blk.opts.get(seq[k]).parts.join(" ")));
      }
      if (optList.length < 3) { if (process.env.DBG) console.log("DROP opts", blk.page, blk.no, "keys=" + [...blk.opts.keys()].join(""), JSON.stringify([...blk.opts.values()].map((o) => o.parts.join(" ")).join(";").slice(0, 70))); return; }
      entry.options = optList;
      entry.answer = letters.split("").map((c) => c.charCodeAt(0) - 65).filter((n) => n >= 0 && n < optList.length);
      if (!entry.answer.length) { if (process.env.DBG) console.log("DROP ans", blk.page, blk.no, JSON.stringify(blk.ans)); return; }
      entry.type = entry.answer.length > 1 ? "multi" : "single";
    }
    out.push(entry);
  };

  for (const p of pages) {
    const lines = byPage.get(p);
    // 章节/题型标题：左栏，按 y 顺序
    for (const l of lines.filter((l) => l.x < 720).sort((a, b) => a.y - b.y)) {
      const s = l.t.match(/^(单选题|多选题|判断题|简答题|论述题|辨析题)/);
      if (s) section = /单选/.test(s[1]) ? "single" : /多选/.test(s[1]) ? "multi" : /判断/.test(s[1]) ? "judge" : "";
      if (!opts.titles && /^(第[一二三四五六七八九十]+章|导论)/.test(l.t) && l.t.length <= 12) chapter = l.t;
    }
    if (section) {
      // 本页所有题目按页面题型归属；页内若出现新的题型标题，按出现顺序切换
    }
    let cur = null;
    const secAt = [];
    for (const l of lines) {
      const s = l.t.match(/^(单选题|多选题|判断题)/);
      if (s && l.x < 720) secAt.push({ y: l.y, t: /单选/.test(s[1]) ? "single" : /多选/.test(s[1]) ? "multi" : "judge" });
    }
    secAt.sort((a, b) => a.y - b.y);
    const pageSec = () => section;
    let secIdx = 0;
    let curSec = section;

    for (const l of lines.slice().sort((a, b) => a.y - b.y || a.x - b.x)) {
      while (secIdx < secAt.length && l.y >= secAt[secIdx].y) { curSec = secAt[secIdx].t; secIdx++; }
      const tHead = matchTitle(l.t, opts.titles || []);
      if (tHead) { chapter = tHead; if (cur) { finish(cur); cur = null; } continue; }
      const qm = l.t.match(QNUM);
      if (qm && qm[2] && qm[2].trim().length >= 2 && l.x < 900) {
        if (cur && (!cur.no || Number(qm[1]) > cur.no || cur.ans)) { finish(cur); cur = null; }
        if (!cur) cur = { page: p, no: Number(qm[1]), chapter, stem: [qm[2]], opts: new Map(), ans: "", sec: curSec };
        continue;
      }
      if (!cur) continue;
      const am = l.t.match(ANS_RE);
      if (am) {
        cur.ans += " " + am[1];
        if (!/[A-Fa-f]/.test(cur.ans) && !/正确|错误|对|错|√|×/.test(cur.ans)) {
          const near = lines.filter((x) => x !== l && Math.abs(x.y - l.y) <= 45 && x.x > l.x + 30 && /^[A-Fa-f]{1,6}$/.test(x.t));
          if (near.length) cur.ans += " " + near.map((x) => x.t).join("");
        }
        finish(cur); cur = null;
        continue;
      }
      const om = l.t.match(OPTLINE);
      if (om) {
        const L = om[1].toUpperCase();
        if (!cur.opts.has(L)) cur.opts.set(L, { x: l.x, parts: [om[2]] });
        continue;
      }
      // 用四栏固定 x 槽位补漏：无字母的续行先看能否补上缺的选项槽
      const pageW = PAGE_W.get(p) || 2550;
      const slotX = [0.132, 0.332, 0.522, 0.717].map((r) => r * pageW);
      let slot = -1, sd = 1e9;
      slotX.forEach((sx, i) => { const d = Math.abs(sx - l.x); if (d < sd) { sd = d; slot = i; } });
      if (sd < 200) {
        const L = String.fromCharCode(65 + slot);
        if (!cur.opts.has(L) && !/^[A-Fa-f]/.test(l.t)) { cur.opts.set(L, { x: l.x, parts: [l.t] }); continue; }
      }
      if (cur.opts.size) {
        let best = null, bd = 1e9;
        for (const [, o] of cur.opts) { const d = Math.abs(o.x - l.x); if (d < bd) { bd = d; best = o; } }
        if (best && bd < 320) { best.parts.push(l.t); continue; }
      }
      cur.stem.push(l.t);
    }
    finish(cur);
  }
  return out;
}

export const stats = (qs) => {
  const byType = qs.reduce((a, q) => (a[q.type] = (a[q.type] || 0) + 1, a), {});
  const byCh = qs.reduce((a, q) => (a[q.chapter] = (a[q.chapter] || 0) + 1, a), {});
  return { total: qs.length, byType, byCh };
};

const SCAN = process.env.SCAN === "1";
if (process.argv[1] && process.argv[1].endsWith("parse-ocr.mjs")) {
  for (const f of process.argv.slice(2)) {
    const titles = process.env.TITLES ? JSON.parse(fs.readFileSync(process.env.TITLES, "utf8")) : [];
    const qs = SCAN ? parseScan(f, { titles }) : parse(f, { titles });
    console.log("==", f, JSON.stringify(stats(qs)));
    const idx = process.argv.includes("--samples") ? [0, 5, Math.floor(qs.length / 2), qs.length - 1] : [];
    for (const i of idx) if (qs[i]) console.log(JSON.stringify(qs[i], null, 1));
  }
}
