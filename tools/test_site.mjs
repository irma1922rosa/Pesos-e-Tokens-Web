// Testes locais: logica de camadas, botao poderoso, geracao exata, historias independentes.
import fs from 'fs'; import path from 'path'; import {createRequire} from 'module';
const require=createRequire(import.meta.url);
const {chooseTier,resolveTier,tokenize,detokenize}=require('../app.js');
const ROOT=path.resolve(path.dirname(new URL(import.meta.url).pathname),'..');
let pass=0,fail=0;
const ok=(name,cond)=>{console.log((cond?'PASS':'FAIL'),name);cond?pass++:fail++;};
// perfis
ok('celular fraco -> leve',chooseTier({mobile:true,memoryGB:1,cores:4,effectiveType:'3g',screenW:360}).tier==='leve');
ok('celular medio -> grande',chooseTier({mobile:true,memoryGB:4,cores:8,effectiveType:'4g',screenW:412}).tier==='grande');
ok('celular forte -> maxima',chooseTier({mobile:true,memoryGB:8,cores:8,effectiveType:'4g',screenW:412}).tier==='maxima');
ok('PC forte -> maxima',chooseTier({mobile:false,memoryGB:8,cores:16,effectiveType:'4g',screenW:1920}).tier==='maxima');
ok('economia de dados rebaixa',chooseTier({mobile:true,memoryGB:8,cores:8,effectiveType:'4g',saveData:true,screenW:412}).tier!=='maxima');
// botao poderoso (comportamento corrigido)
const fraco={mobile:true,memoryGB:1,cores:4,effectiveType:'3g',screenW:360};
ok('desmarcado ignora manual maxima',resolveTier({manual:'maxima',powerful:false},fraco).tier==='leve');
ok('marcado libera manual maxima',resolveTier({manual:'maxima',powerful:true},fraco).tier==='maxima');
ok('marcado nao forca maxima (auto continua leve)',resolveTier({manual:'auto',powerful:true},fraco).tier==='leve');
ok('marcado respeita manual leve',resolveTier({manual:'leve',powerful:true},{mobile:false,memoryGB:8,cores:16,effectiveType:'4g',screenW:1920}).tier==='leve');
const appSrc=fs.readFileSync(path.join(ROOT,'app.js'),'utf8');
ok('preferencia do botao nao persiste',!appSrc.includes("store.set('pt-prefs'")&&appSrc.includes("$('powerfulChk').checked=false"));
ok('texto exato do botao',fs.readFileSync(path.join(ROOT,'index.html'),'utf8').includes('Using a powerful model even at the risk of it crashing'));
// modelo: parse de pedacos + geracao
function parseShard(buf){
  const dv=new DataView(buf.buffer,buf.byteOffset,buf.byteLength);
  const order=dv.getUint8(4),entries=dv.getUint32(8,true),trans=dv.getUint32(12,true);
  let off=16; const keys=new Float64Array(entries);
  for(let i=0;i<entries;i++) keys[i]=Number(dv.getBigUint64(off+i*8,true));
  off+=entries*8;
  const starts=new Uint32Array(buf.buffer.slice(buf.byteOffset+off,buf.byteOffset+off+entries*4));off+=entries*4;
  const cnts=new Uint8Array(buf.buffer.slice(buf.byteOffset+off,buf.byteOffset+off+entries));off+=entries;
  if((entries*4+entries)%2)off+=1;
  const tokens=new Uint16Array(buf.buffer.slice(buf.byteOffset+off,buf.byteOffset+off+trans*2));off+=trans*2;
  const weights=new Uint8Array(buf.buffer.slice(buf.byteOffset+off,buf.byteOffset+off+trans));
  return {order,keys,starts,cnts,tokens,weights};
}
function lookup(shard,key){
  let lo=0,hi=shard.keys.length-1;
  while(lo<=hi){const mid=(lo+hi)>>1,v=shard.keys[mid];
    if(v===key){const s=shard.starts[mid],n=shard.cnts[mid],out=[];
      for(let i=0;i<n;i++)out.push([shard.tokens[s+i],Math.pow(2,shard.weights[s+i]/16)]);return out;}
    if(v<key)lo=mid+1;else hi=mid-1;}
  return null;
}
const manifest=JSON.parse(fs.readFileSync(path.join(ROOT,'model/manifest.json'),'utf8'));
for(const tier of ['leve','media','grande','maxima']){
  const info=manifest.tiers[tier];
  ok(tier+' maior arquivo < 25 MiB',info.largestFile<25*1048576);
  console.log(tier,'vocab',info.vocab,'total MB',(info.totalBytes/1048576).toFixed(2),
    Object.entries(info.orders).map(([o,v])=>'ordem'+o+': '+v.contexts+' contextos/'+v.transitions+' transicoes').join(' | '));
}
function loadTier(tier){
  const vocab=JSON.parse(fs.readFileSync(path.join(ROOT,'model',tier,'vocab.json'),'utf8'));
  const idmap=new Map(vocab.map((t,i)=>[t,i]));
  const shards={};
  const get=(order,ctx)=>{
    const n=manifest.tiers[tier].orders[String(order)].shards;
    const sh=ctx[0]%n, key=order+'/'+sh;
    if(!shards[key]) shards[key]=parseShard(Buffer.from(fs.readFileSync(path.join(ROOT,'model',tier,`o${order}-${sh}.bin.b64`),'utf8'),'base64'));
    let k=0; for(const id of ctx)k=k*65536+id;
    return lookup(shards[key],k);
  };
  return {vocab,idmap,get,info:manifest.tiers[tier]};
}
function generate(model,start,count){
  let ids=tokenize(start).map(t=>model.idmap.get(t)??1); const out=[];
  for(let n=0;n<count;n++){
    let list=null;
    if(model.info.orders['4']&&ids.length>=3)list=model.get(4,ids.slice(-3));
    if(!list&&ids.length>=2)list=model.get(3,ids.slice(-2));
    if(!list)list=model.get(2,ids.slice(-1));
    if(!list||!list.length)list=[[model.idmap.get('e')||2,1]];
    // escolhe o mais provavel (deterministico p/ teste)
    const id=list.slice().sort((a,b)=>b[1]-a[1])[0][0];
    ids.push(id);out.push(model.vocab[id]);
  }
  return out;
}
for(const tier of ['leve','maxima']){
  const m=loadTier(tier);
  const a=generate(m,'era uma vez um menino que morava numa casa',30);
  const b=generate(m,'naquela manhã a cidade acordou com um barulho',30);
  ok(tier+' gera exatamente 30 tokens',a.length===30&&b.length===30);
  ok(tier+' historias independentes',a.join(' ')!==b.join(' '));
  console.log(tier,'A:',detokenize(tokenize('era uma vez um menino que morava numa casa').concat(a)));
  console.log(tier,'B:',detokenize(tokenize('naquela manhã a cidade acordou com um barulho').concat(b)));
  const rep=generate(m,'o gato dormia no telhado da casa',90);
  ok(tier+' 30x3=90 tokens',rep.length===90);
}
// arquivos do site
let files=0,largest=0,total=0;
(function walk(d){for(const e of fs.readdirSync(d,{withFileTypes:true})){
  if(e.name==='.scratch'||e.name==='.git')continue;
  const p=path.join(d,e.name);
  if(e.isDirectory())walk(p);else{files++;const s=fs.statSync(p).size;total+=s;largest=Math.max(largest,s);}}})(ROOT);
console.log('arquivos',files,'total MB',(total/1048576).toFixed(2),'maior MB',(largest/1048576).toFixed(2));
ok('nenhum arquivo > 25 MiB',largest<25*1048576);
ok('arquivos < 20000',files<20000);
console.log(`\n${pass} passaram, ${fail} falharam`);
process.exit(fail?1:0);
