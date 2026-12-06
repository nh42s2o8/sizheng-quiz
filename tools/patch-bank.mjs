import fs from "node:fs";
import vm from "node:vm";
import path from "node:path";

const ROOT = "D:/思政刷题";
const BANKS = { mayuan: "assets/bank/mayuan.js", maogai: "assets/bank/maogai.js", sixiu: "assets/bank/sixiu.js", xigai: "assets/bank/xigai.js" };

function load(file, key) {
  const src = fs.readFileSync(path.join(ROOT, file), "utf8");
  const ctx = { window: {} };
  vm.createContext(ctx);
  vm.runInContext(src, ctx);
  return ctx.window.SZ_BANK[key];
}

const patchesFile = path.join(ROOT, "text/patches.json");
const patches = JSON.parse(fs.readFileSync(patchesFile, "utf8"));
const byCourse = new Map();
for (const p of patches) {
  if (!byCourse.has(p.course)) byCourse.set(p.course, []);
  byCourse.get(p.course).push(p);
}

// 交接补写的解析单独存放（course + id + explanation），避免 patches.json 过重；后应用，覆盖旧解析
const handoffFile = path.join(ROOT, "text/explanations-handoff.json");
const handoff = fs.existsSync(handoffFile) ? JSON.parse(fs.readFileSync(handoffFile, "utf8")) : [];
for (const h of handoff) {
  if (!byCourse.has(h.course)) byCourse.set(h.course, []);
  byCourse.get(h.course).push({ course: h.course, id: h.id, note: "补写解析", set: { explanation: h.explanation } });
}

let fail = 0;
for (const [course, list] of byCourse) {
  const arr = load(BANKS[course], course);
  const index = new Map(arr.map(q => [q.id, q]));
  let applied = 0, changed = 0;
  for (const p of list) {
    const q = index.get(p.id);
    if (!q) { console.log("MISSING", course, p.id); fail++; continue; }
    const before = JSON.stringify(q);
    if (p.ops) {
      for (const op of p.ops) {
        const cur = q[op.field];
        const val = Array.isArray(cur) && op.index !== undefined ? cur[op.index] : cur;
        if (typeof val !== "string") { console.log("OP-NOT-STRING", course, p.id, op.field); fail++; continue; }
        // 幂等判定：扩展型替换（to 含 from）看 to 是否已存在；删除/改写型看 from 是否还在
        const expansion = op.to.includes(op.from);
        if (expansion ? val.includes(op.to) : !val.includes(op.from)) continue;
        const n = val.split(op.from).length - 1;
        if (n !== 1) { console.log("OP-COUNT", course, p.id, op.field, n, JSON.stringify(op.from).slice(0,60)); fail++; continue; }
        const next = val.replace(op.from, op.to);
        if (Array.isArray(cur) && op.index !== undefined) cur[op.index] = next; else q[op.field] = next;
      }
    }
    if (p.quoteFix) {
      q.options = q.options.map(o => (o.includes("”") && !o.includes("“")) ? "“" + o : o);
      if (p.quoteFix === "stem" && q.stem.includes("”") && !q.stem.includes("“")) q.stem = "“" + q.stem;
    }
    if (p.set) Object.assign(q, p.set);
    if (JSON.stringify(q) !== before) changed++;
    applied++;
  }
  const errors = [];
  for (const q of arr) {
    if (!q.stem || !q.options || q.options.some(o => !o)) errors.push([q.id, "empty"]);
    if (q.answer.some(i => i < 0 || i >= q.options.length)) errors.push([q.id, "index"]);
    if (new Set(q.options).size !== q.options.length) errors.push([q.id, "dup-opt"]);
    if (q.type === "single" && q.answer.length !== 1) errors.push([q.id, "single-answer"]);
    if (q.type === "multi" && q.answer.length < 2) errors.push([q.id, "multi-answer"]);
  }
  const out = 'window.SZ_BANK = window.SZ_BANK || {};\nwindow.SZ_BANK["' + course + '"] = ' + JSON.stringify(arr) + ';\n';
  fs.writeFileSync(path.join(ROOT, BANKS[course]), out);
  console.log(course, "entries", arr.length, "patched", applied, "changed", changed, "errors", errors.length ? JSON.stringify(errors.slice(0, 8)) : "none");
}
if (fail) { console.log("FAILURES", fail); process.exit(1); }
console.log("DONE");
