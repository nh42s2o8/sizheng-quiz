
import fs from "node:fs";
import path from "node:path";

export function nodesOf(text){
  const out=[];
  for(const line of text.split(/\r?\n/)){
    const m=line.match(/^([A-Za-z]+)\|(\d+)x(\d+)\|(-?\d+),(-?\d+)\|(.*)$/);
    if(!m) continue;
    out.push({type:m[1],w:+m[2],h:+m[3],x:+m[4],y:+m[5],name:m[6].replace(/\r/g,"")});
  }
  return out;
}

export function parseBlock(lines, chapter){
  const all=nodesOf(lines.join("\n"));
  const tabIdx=all.findIndex(n=>n.name==="阅读");
  if(tabIdx<0) return null;
  const rest=all.slice(tabIdx+1);
  const ti=rest.findIndex(n=>["单选","多选","判断"].includes(n.name));
  if(ti<0) return null;
  const type=rest[ti].name;

  const parseIdx=rest.findIndex(n=>n.name==="解析");
  const limit=parseIdx>0?parseIdx:rest.length;

  const oi=rest.findIndex((n,k)=>k>ti && k<limit && /^[A-F]$/.test(n.name) && n.x<1460);
  let stem="";
  if(oi>0){
    const parts=rest.slice(ti+1,oi).filter(n=>n.x<1500 && n.w>120 && !/^[A-F]$/.test(n.name));
    stem=parts.map(p=>p.name).join("").replace(/\s+/g," ").trim();
  } else {
    const n=rest[ti+1];
    if(n) stem=n.name.replace(/\s+/g," ").trim();
  }

  const opts=[], marks=[];
  if(type!=="判断"){
    for(let k=(oi>0?oi:limit);k<limit;k++){
      const n=rest[k];
      if(/^[A-F]$/.test(n.name) && n.x<1460){
        for(let j=k+1;j<Math.min(k+4,limit);j++){
          const t=rest[j];
          if(t.name==="."||t.name==="") continue;
          if(t.name==="✓"){ marks.push(opts.length-1); continue; }
          if(t.name.length>=1 && !/^[A-F]$/.test(t.name)){ opts.push(t.name.replace(/\s+/g," ").trim()); }
          break;
        }
      } else if(n.name==="✓" && opts.length){ marks.push(opts.length-1); }
    }
  } else {
    opts.push("正确","错误");
  }

  let ans=null;
  const aIdx=rest.findIndex(n=>n.name==="正确答案");
  if(aIdx>=0){
    for(let k=aIdx+1;k<Math.min(aIdx+4,rest.length);k++){
      const nm=rest[k].name;
      if(nm && !/^正确答案$/.test(nm) && !/^你的答案/.test(nm) && nm!=="."){ ans=nm.trim(); break; }
    }
  }

  const expParts=[];
  if(aIdx>=0){
    for(let k=aIdx+2;k<rest.length;k++){
      const n=rest[k];
      if(n.type==="Button") break;
      if(/^(反馈|答题卡|加入复习|上一题|下一题|完成)$/.test(n.name)) break;
      if(/^你的答案/.test(n.name)) continue;
      if(n.w>=200 && n.name.length>=8 && /[\u4e00-\u9fa5]/.test(n.name) && !/^全站正确率/.test(n.name)) expParts.push(n.name.trim());
    }
  }

  let answer=[];
  if(type==="判断"){
    if(ans==="正确"||ans==="√"||ans==="对") answer=[0];
    else if(ans==="错误"||ans==="×"||ans==="错") answer=[1];
  } else if(ans){
    answer=[...new Set(ans.replace(/[^A-F]/g,"").split("").map(c=>c.charCodeAt(0)-65))].sort((a,b)=>a-b);
  }
  let explanation=expParts.join("\n").trim();
  let page=0;
  const pm=explanation.match(/教材第?\s*(\d+)\s*页/);
  if(pm) page=+pm[1];
  const qtype = type==="单选"?"single":type==="多选"?"multi":"judge";
  return {chapter, type:qtype, stem, options:opts, answer, explanation, page, marks};
}

export function parseFile(file, chapter){
  const text=fs.readFileSync(file,"utf8");
  const blocks=text.split(/^## /m).slice(1);
  const qs=[];
  for(const b of blocks){
    const q=parseBlock(b.split(/\r?\n/), chapter);
    if(q&&q.stem&&q.answer.length) qs.push(q);
  }
  return qs;
}

if(process.argv[1] && process.argv[1].endsWith("parse-xigai-mp.mjs")){
  const dir=process.argv[2]||"D:/马原复习/_xigai";
  const files=fs.readdirSync(dir).filter(f=>f.endsWith(".txt")&&!f.startsWith("_"));
  const all=[];
  for(const f of files){
    const qs=parseFile(path.join(dir,f), f.replace(".txt",""));
    console.log(f, qs.length, "单"+qs.filter(q=>q.type==="single").length, "多"+qs.filter(q=>q.type==="multi").length, "判"+qs.filter(q=>q.type==="judge").length);
    all.push(...qs);
  }
  console.log("TOTAL", all.length);
  const bad=all.filter(q=>!q.options.length||q.answer.length===0||q.answer.some(a=>a>=q.options.length)||q.options.some(o=>!o));
  console.log("BAD", bad.length);
  for(const b of bad.slice(0,8)) console.log(JSON.stringify(b).slice(0,260));
  fs.writeFileSync(path.join(dir,"parsed.json"), JSON.stringify(all,null,1));
}
