// 给题库找「教材原文 + 页码」：把教材正文切成句子建 4-gram 倒排索引，按题干与正确选项检索最匹配的句子。
// 教材来源：
//   - 文本：形如 text/v2023/chN.txt 的纯文本（含【p.N】页码标记），用于马原
//   - OCR：tools/ocr-book.py 产出的 JSON（含每行 x/y 与 PDF 页码），用于扫描版毛概/习概
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

const ROOT = "D:/思政刷题";

const CJK = /[\u3400-\u9fff]/;
export function cleanText(s) {
  // 去掉 OCR 在汉字之间插入的空格，保留英文单词之间的空格
  return s.replace(/\s+/g, (m, i, str) => {
    const a = str[i - 1] || "", b = str[i + m.length] || "";
    return CJK.test(a) && CJK.test(b) ? "" : " ";
  }).replace(/[ \t]+/g, " ").trim();
}

export function norm(s) {
  return cleanText(s)
    .replace(/[（(]\s*[)）]/g, "")
    .replace(/[\s，。、；：！？“”‘’（）《》〈〉…—·,.;:!?"'()<>\[\]{}]/g, "")
    .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xFEE0))
    .replace(/[Ａ-Ｚａ-ｚ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xFEE0))
    .toLowerCase();
}

export function grams(s, n = 4) {
  const out = new Set();
  for (let i = 0; i + n <= s.length; i++) out.add(s.slice(i, i + n));
  return out;
}

export function sentencesFromPages(pages) {
  const list = [];
  for (const [page, raw] of pages) {
    const text = cleanText(raw);
    const parts = text.split(/(?<=[。！？；])|\n/);
    let buf = "";
    for (const p of parts) {
      const t = p.trim();
      if (!t) continue;
      // 太短的片段并到上一句，避免 OCR 断行把句子切碎
      if (t.length < 12) { buf += t; continue; }
      const s = (buf + t).trim();
      buf = "";
      if (s.length < 10) continue;
      const head = s.slice(0, 60);
      if (/^(目录|第一章|第二章|第三章|第四章|第五章|第六章|第七章|第八章|第九章|第十章|导论|学习要点|本章小结|思考题)/.test(head) && s.length < 40) continue;
      list.push({ page, text: s });
    }
    if (buf.trim().length >= 10) list.push({ page, text: buf.trim() });
  }
  return list;
}

export function buildIndex(sentences) {
  const index = new Map();
  sentences.forEach((s, i) => {
    const g = grams(norm(s.text));
    for (const k of g) {
      if (!index.has(k)) index.set(k, []);
      index.get(k).push(i);
    }
  });
  return index;
}

// 从 OCR 行恢复每页文本，并估算印刷页码
export function pagesFromOcr(file) {
  const data = JSON.parse(fs.readFileSync(file, "utf8"));
  const byPage = new Map();
  for (const l of data.lines) {
    if (!byPage.has(l.p)) byPage.set(l.p, []);
    byPage.get(l.p).push(l);
  }
  const raw = new Map();
  const offsets = new Map();
  for (const [p, lines] of byPage) {
    lines.sort((a, b) => (a.y - b.y) || (a.x - b.x));
    raw.set(p, lines.map((l) => l.t).join("\n"));
    const maxY = Math.max(...lines.map((l) => l.y));
    for (const l of lines) {
      if (!/^\d{1,3}$/.test(l.t.trim())) continue;
      const n = parseInt(l.t.trim(), 10);
      if (n < 1 || n > 600) continue;
      if (l.y < maxY * 0.06 || l.y > maxY * 0.9) {
        const off = n - p;
        offsets.set(off, (offsets.get(off) || 0) + 1);
      }
    }
  }
  let offset = 0, best = -1;
  for (const [k, v] of offsets) if (v > best) { best = v; offset = k; }
  const pages = new Map();
  for (const [p, text] of raw) pages.set(p + offset, text);
  return { pages, offset, offsetVotes: best, total: byPage.size };
}


// 从教材 OCR 中定位各章起始页，返回 Map<章名, [起页, 止页]>（印刷页码）
// 同一章名可能在页眉反复出现，取最小页作为章首；止页为下一章起始页 - 1。
export function chapterRangesFromOcr(ocrFile, titles) {
  const { pages, offset } = pagesFromOcr(ocrFile);
  const canon = (x) => x.replace(/[^\u4e00-\u9fff]/g, "");
  const starts = new Map();
  const plist = [...pages.keys()].sort((a, b) => a - b);
  for (const pg of plist) {
    for (const t0 of String(pages.get(pg) || "").split("\n")) {
      const t = t0.trim();
      if (!t || t.length > 32) continue;
      if (!/(第[一二三四五六七八九十]+章|导论)/.test(t)) continue;
      const c = canon(t);
      if (c.length < 4) continue;
      for (const full of titles) {
        const f = canon(full);
        if (!f) continue;
        const num = (x) => { const m = x.match(/^(第[一二三四五六七八九十]+章)/); return m ? m[1] : ""; };
        const hit = num(c) && num(c) === num(f) ? true : (Math.abs(f.length - c.length) <= 2 && (f.includes(c) || c.includes(f)));
        if (!hit) continue;
        const printed = pg - offset;
        if (!starts.has(full) || printed < starts.get(full)) starts.set(full, printed);
      }
    }
  }
  const ordered = titles.filter((t) => starts.has(t)).map((t) => [t, starts.get(t)]).sort((a, b) => a[1] - b[1]);
  const ranges = new Map();
  for (let i = 0; i < ordered.length; i++) {
    const [t, st] = ordered[i];
    const en = i + 1 < ordered.length ? ordered[i + 1][1] - 1 : Math.max(...pages.keys()) - offset;
    ranges.set(t, [st, en]);
  }
  return { ranges, offset, starts: ordered };
}

export function pagesFromTextFiles(files) {
  const pages = new Map();
  for (const f of files) {
    const src = fs.readFileSync(f, "utf8");
    const chunks = src.split(/【p\.(\d+)】/);
    // chunks: [pre, page, text, page, text, ...]
    for (let i = 1; i < chunks.length; i += 2) {
      const p = parseInt(chunks[i], 10);
      const t = chunks[i + 1] || "";
      pages.set(p, (pages.get(p) || "") + "\n" + t);
    }
  }
  return pages;
}

export function loadBank(file, key) {
  const ctx = { window: {} };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(file, "utf8"), ctx);
  return ctx.window.SZ_BANK[key];
}

// 给每题找最匹配的教材句子
// 判据：至少一个正确选项在句中逐字出现（4-gram 全覆盖）；题干关键词命中用于排序与兜底门槛，
// 长选项（>=10 字）可放宽题干门槛。宁可漏配，不配错句。
const HEAD_RE = /^(（[一二三四五六七八九十]+）|[一二三四五六七八九十]+、|\d+[.．、]|第[一二三四五六七八九十百]+[章节]|【)/;

// 清理 OCR 引文首尾的串栏残片与标点
export function cleanQuote(t) {
  let x = String(t || "").trim();
  x = x.replace(/^[^\u4e00-\u9fff“「《]+/, "");
  x = x.replace(/^——[^：]{0,40}：/, "");
  x = x.replace(/^[“「]?(\d{1,3})[)）]\s*/, "");
  x = x.replace(/^[”」]\s*/, "");
  x = x.replace(/^[①-⑳]\s*/, "");
  const sec = x.replace(/^第[一二三四五六七八九十]+节[^，。；：！？]{2,18}/, "");
  if (sec.length >= 20 && sec !== x) x = sec;
  x = x.replace(/\s+/g, "");
  if (x.length > 200) x = x.slice(0, 200);
  return x;
}

export function matchQuestions(questions, sentences, index, opts = {}) {
  const minStem = opts.minStem ?? 0.2;
  const minAns = opts.minAns ?? 0.999;
  const pageRange = opts.pageRange || null;
  const minLen = opts.minLen ?? 12;
  const maxLen = opts.maxLen ?? 200;
  const out = [];
  for (const q of questions) {
    if (q.type === "judge" && q.answer[0] === 1) continue;
    const ansOptions = q.answer.map((i) => q.options[i] || "").filter((t) => norm(t).length >= 6);
    const stemG = grams(norm(q.stem));
    const ansG = ansOptions.map((t) => grams(norm(t))).filter((g) => g.size >= 4);
    if (!ansG.length) continue;
    const longAns = Math.max(0, ...ansOptions.map((t) => norm(t).length)) >= 10;

    const hits = new Map();
    for (const g of ansG) for (const k of g) for (const i of (index.get(k) || [])) hits.set(i, (hits.get(i) || 0) + 1);
    const pool = [...hits].filter(([, h]) => h >= 3).map(([i]) => i);
    if (!pool.length) continue;

    let bestI = -1, bestStem = -1;
    const range = pageRange ? pageRange(q) : null;
    for (const i of pool) {
      const sent = sentences[i];
      if (!sent) continue;
      if (range && (sent.page < range[0] || sent.page > range[1])) continue;
      const T = sent.text.trim();
      if (T.length < minLen || T.length > maxLen) continue;
      if (HEAD_RE.test(T)) continue;
      if (/[？?]\s*$/.test(T) || /[:：]\s*$/.test(T)) continue;
      if (/^(为什么|怎样|如何|什么是)/.test(T)) continue;
      const ns = norm(T);
      if (/第[一二三四五六七八九十]+章/.test(ns) || /第.章/.test(T)) continue;
      const sg = grams(ns);
      let ansCov = 0;
      for (const g of ansG) {
        let hit = 0;
        for (const k of g) if (sg.has(k)) hit++;
        ansCov = Math.max(ansCov, hit / g.size);
      }
      if (ansCov < minAns) continue;
      if (opts.ansSubstr !== false) {
        const has = ansOptions.some((t) => { const n = norm(t); return n.length >= 8 && ns.includes(n); });
        if (!has) continue;
      }
      let stemHit = 0;
      for (const k of stemG) if (sg.has(k)) stemHit++;
      const stemCov = stemG.size ? stemHit / stemG.size : 0;
      if (stemCov < minStem && !longAns) continue;
      if (stemCov > bestStem + 1e-9) { bestStem = stemCov; bestI = i; }
    }
    if (bestI < 0) continue;
    out.push({ id: q.id, quote: cleanQuote(sentences[bestI].text), page: sentences[bestI].page, score: +bestStem.toFixed(3) });
  }
  return out;
}
