
import fs from "node:fs";

const BANK="D:/思政刷题/assets/bank/xigai.js";
const MERGED="D:/马原复习/_xigai/merge-stats.json";
const CH=["导论","第一章 新时代坚持和发展中国特色社会主义","第二章 以中国式现代化全面推进中华民族伟大复兴","第三章 坚持党的全面领导","第四章 坚持以人民为中心","第五章 全面深化改革开放","第六章 推动高质量发展","第七章 社会主义现代化建设的教育、科技、人才战略","第八章 发展全过程人民民主","第九章 全面依法治国","第十章 建设社会主义文化强国","第十一章 以保障和改善民生为重点加强社会建设","第十二章 建设社会主义生态文明","第十三章 维护和塑造国家安全","第十四章 建设巩固国防和强大人民军队","第十五章 坚持“一国两制”和推进祖国完全统一","第十六章 中国特色大国外交和推动构建人类命运共同体","第十七章 全面从严治党"];
const SUPP=18;

function loadBank(){
  const t=fs.readFileSync(BANK,"utf8");
  const i=t.indexOf("= [")+2, j=t.lastIndexOf("]");
  return JSON.parse(t.slice(i,j+1));
}
const old=loadBank();
const merged=JSON.parse(fs.readFileSync(MERGED,"utf8"));
const uniq=merged.uniq;

const mp=uniq.map((q,idx)=>{
  const ci=CH.findIndex(c=>c.startsWith(q.chapter));
  let exp=(q.explanation||"").trim();
  exp=exp.replace(/[（(]\s*教材第?\s*\d+\s*页\s*[）)]\s*$/,"").trim();
  return {id:"xgm"+(idx+1),type:q.type,chapter:ci<0?SUPP:ci,chapterName:ci<0?"PDF 题库补充":CH[ci],section:"",stem:q.stem.trim(),options:q.options.map(o=>o.trim()),answer:q.answer,explanation:exp||("正确答案：" + q.answer.map(a=>"ABCDEF"[a]).join("")),"quote":"",page:q.page||0,difficulty:2,source:"mp"};
});
for(const q of old){ q.chapter=SUPP; q.chapterName="PDF 题库补充"; }

const all=mp.concat(old);
console.log("mp", mp.length, "old", old.length, "total", all.length);
const byType={}; for(const q of all) byType[q.type]=(byType[q.type]||0)+1;
console.log(JSON.stringify(byType));
const byCh={}; for(const q of all) byCh[q.chapter]=(byCh[q.chapter]||0)+1;
console.log(JSON.stringify(byCh));

const head='window.SZ_BANK = window.SZ_BANK || {};\nwindow.SZ_BANK["xigai"] = ';
fs.writeFileSync(BANK, head + JSON.stringify(all) + ";\n", "utf8");
console.log("bank written", fs.statSync(BANK).size);
