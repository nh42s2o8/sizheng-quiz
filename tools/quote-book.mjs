// 用教材 OCR 给某门课补引文与页码：工具本身只产出候选，人工抽查后再 --apply 写入
// 用法：node tools/quote-book.mjs <course> <ocrJson> [--apply] [--minStem=0.45]
import fs from "node:fs";
import vm from "node:vm";
import { chapterRangesFromOcr, sentencesFromPages, buildIndex, loadBank, matchQuestions, norm } from "./match-quotes.mjs";

const ROOT = "D:/思政刷题";
const course = process.argv[2];
const ocrFile = process.argv[3];
const apply = process.argv.includes("--apply");
const minStem = parseFloat((process.argv.find((a) => a.startsWith("--minStem=")) || "--minStem=0.45").split("=")[1]);
if (!course || !ocrFile) { console.error("usage: node tools/quote-book.mjs <course> <ocrJson> [--apply]"); process.exit(1); }

const ctx = { window: {} }; vm.createContext(ctx);
vm.runInContext(fs.readFileSync(ROOT + "/assets/courses.js", "utf8"), ctx);
const cfg = ctx.window.SZ_COURSES.find((c) => c.id === course);
if (!cfg) { console.error("no course", course); process.exit(1); }
const titles = cfg.chapters.map((c) => (c.i === 0 && /导论/.test(c.short) ? c.full : c.short + " " + c.full));
const byFull = new Map(cfg.chapters.map((c) => [c.full, c]));

const { ranges, offset, starts } = chapterRangesFromOcr(ocrFile, titles);
console.log("offset", offset, "chapters found", starts.length, "/", titles.length);
console.log(JSON.stringify(starts));

const { pagesFromOcr } = await import("./match-quotes.mjs");
const { pages } = pagesFromOcr(ocrFile);
const sents = sentencesFromPages(pages);
const index = buildIndex(sents);
console.log("sentences", sents.length, "pages", pages.size);

const bank = loadBank(ROOT + "/assets/bank/" + course + ".js", course);
const titleOf = (q) => (cfg.chapters[q.chapter] ? titles[q.chapter] : "");
const ranges2 = new Map();
cfg.chapters.forEach((c, i) => {
  const r = ranges.get(titles[i]);
  if (r) ranges2.set(i, r);
});
console.log("ranges by chapter index", JSON.stringify([...ranges2]));
const res = matchQuestions(bank, sents, index, {
  minAns: 1.0,
  minStem,
  pageRange: ranges2.size ? ((q) => ranges2.get(q.chapter) || [99999, 99999]) : null,
});
const bmap = new Map(bank.map((q) => [q.id, q]));
const fresh = res.filter((m) => !bmap.get(m.id).quote);
console.log("matched", res.length, "new(no quote yet)", fresh.length, "/", bank.length);
const out = fresh.map((m) => ({ course, id: m.id, chapterName: bmap.get(m.id).chapterName, stem: bmap.get(m.id).stem, quote: m.quote, page: m.page }));
fs.writeFileSync(ROOT + "/text/quotes-" + course + ".json", JSON.stringify(out, null, 1), "utf8");
console.log("wrote text/quotes-" + course + ".json");
for (const r of out.slice(0, 8)) console.log("\n#" + r.id + " p" + r.page + " " + r.stem.slice(0, 30) + "\n   " + r.quote.slice(0, 80));

if (apply && out.length) {
  const pf = ROOT + "/text/patches.json";
  const patches = JSON.parse(fs.readFileSync(pf, "utf8"));
  const has = new Set(patches.filter((p) => p.course === course && p.note === "补引文与页码").map((p) => p.id));
  let n = 0;
  for (const r of out) {
    if (has.has(r.id)) continue;
    patches.push({ course, id: r.id, note: "补引文与页码", set: { quote: r.quote, page: r.page } });
    n++;
  }
  fs.writeFileSync(pf, JSON.stringify(patches, null, 1), "utf8");
  console.log("patches added", n, "total", patches.length);
}
