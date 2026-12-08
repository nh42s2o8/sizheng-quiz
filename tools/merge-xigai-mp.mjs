
import fs from "node:fs";

const BANK = "D:/思政刷题/assets/bank/xigai.js";
const PARSED = "D:/马原复习/_xigai/parsed.json";

const CH = ["导论","第一章 新时代坚持和发展中国特色社会主义","第二章 以中国式现代化全面推进中华民族伟大复兴","第三章 坚持党的全面领导","第四章 坚持以人民为中心","第五章 全面深化改革开放","第六章 推动高质量发展","第七章 社会主义现代化建设的教育、科技、人才战略","第八章 发展全过程人民民主","第九章 全面依法治国","第十章 建设社会主义文化强国","第十一章 以保障和改善民生为重点加强社会建设","第十二章 建设社会主义生态文明","第十三章 维护和塑造国家安全","第十四章 建设巩固国防和强大人民军队","第十五章 坚持“一国两制”和推进祖国完全统一","第十六章 中国特色大国外交和推动构建人类命运共同体","第十七章 全面从严治党"];

function loadBank(){
  const t=fs.readFileSync(BANK,"utf8");
  const i=t.indexOf("= [")+2;
  const j=t.lastIndexOf("]");
  return JSON.parse(t.slice(i,j+1));
}
function norm(s){
  return (s||"").replace(/[\s\u3000]/g,"").replace(/[（）()【】\[\]「」“”"'’‘，,。.；;：:？?！!、·—\-]/g,"");
}
function grams(s,n=3){
  const out=new Set();
  for(let i=0;i+n<=s.length;i++) out.add(s.slice(i,i+n));
  return out;
}
function contain(a,b){ // fraction of a's grams present in b
  if(!a.size) return 0;
  let c=0; for(const g of a) if(b.has(g)) c++;
  return c/a.size;
}
function similar(x,y){
  const a=norm(x), b=norm(y);
  if(!a||!b) return false;
  if(a===b) return true;
  if(Math.abs(a.length-b.length)>Math.max(a.length,b.length)*0.5) return false;
  const ga=grams(a), gb=grams(b);
  return contain(ga,gb)>=0.85 && contain(gb,ga)>=0.85;
}

const parsed=JSON.parse(fs.readFileSync(PARSED,"utf8"));
const bank=loadBank();
console.log("existing", bank.length, "parsed", parsed.length);

const dupExisting=[], fresh=[];
for(const q of parsed){
  const hit=bank.find(b=>similar(q.stem,b.stem));
  if(hit) dupExisting.push({q, id:hit.id});
  else fresh.push(q);
}
console.log("dup with existing", dupExisting.length, "fresh", fresh.length);

const uniq=[], dupMp=[];
for(const q of fresh){
  const hit=uniq.find(b=>similar(q.stem,b.stem));
  if(hit) dupMp.push(q); else uniq.push(q);
}
console.log("dup within mp", dupMp.length, "final new", uniq.length);

const byCh={};
for(const q of uniq) byCh[q.chapter]=(byCh[q.chapter]||0)+1;
console.log(JSON.stringify(byCh));

fs.writeFileSync("D:/马原复习/_xigai/merge-stats.json", JSON.stringify({dupExisting:dupExisting.map(d=>({id:d.id,stem:d.q.stem})), dupMp:dupMp.map(q=>q.stem), uniq},null,1));
