'use strict';
/* Pesos e Tokens (site) — tudo no navegador, sem servidor. */
const TIERS=['leve','media','grande','maxima'];
const TIER_LABEL={leve:'Leve',media:'Média',grande:'Grande',maxima:'Máxima'};

/* ---------- lógica pura (testável) ---------- */
function chooseTier(p){
  // p: {mobile, memoryGB, cores, effectiveType, downlink, saveData, screenW}
  const reasons=[];
  let score=0;
  if(p.memoryGB!=null){ if(p.memoryGB>=8){score+=3;reasons.push('memória alta ('+p.memoryGB+' GB ou mais)');}
    else if(p.memoryGB>=4){score+=2;reasons.push('memória boa ('+p.memoryGB+' GB)');}
    else if(p.memoryGB>=2){score+=1;reasons.push('memória média ('+p.memoryGB+' GB)');}
    else reasons.push('pouca memória ('+p.memoryGB+' GB)'); }
  else { score+=p.mobile?1:2; reasons.push(p.mobile?'celular sem informar memória':'computador sem informar memória'); }
  if(p.cores!=null){ if(p.cores>=8){score+=2;reasons.push(p.cores+' núcleos');}
    else if(p.cores>=6){score+=1;reasons.push(p.cores+' núcleos');}
    else if(p.cores<=2){score-=1;reasons.push('só '+p.cores+' núcleos');} }
  const conn=p.effectiveType||'';
  if(p.saveData){score-=2;reasons.push('economia de dados ligada');}
  else if(conn==='slow-2g'||conn==='2g'){score-=2;reasons.push('conexão muito lenta ('+conn+')');}
  else if(conn==='3g'){score-=1;reasons.push('conexão 3G');}
  else if(conn==='4g'){score+=1;reasons.push('conexão rápida (4G)');}
  if(p.mobile&&p.screenW&&p.screenW<360){score-=1;reasons.push('tela pequena');}
  let tier= score>=6?'maxima':score>=4?'grande':score>=2?'media':'leve';
  return {tier,score,reasons};
}
function resolveTier(prefs,profile){
  // prefs: {manual:'auto'|tier, powerful:boolean}
  // Desmarcado: automatico seguro (deteccao escolhe, manual ignorado).
  // Marcado: apenas LIBERA a escolha manual; nao forca maxima e nao rebaixa preventivamente.
  if(!prefs.powerful){
    const c=chooseTier(profile);
    return {tier:c.tier,forced:false,manualUnlocked:false,reasons:c.reasons,score:c.score};
  }
  if(prefs.manual&&prefs.manual!=='auto')
    return {tier:prefs.manual,forced:false,manualUnlocked:true,reasons:['camada escolhida manualmente por você (sem rebaixamento automático)']};
  const c=chooseTier(profile);
  return {tier:c.tier,forced:false,manualUnlocked:true,reasons:c.reasons.concat(['escolha manual liberada']),score:c.score};
}
const TOKEN_RE=/[a-zà-öø-ÿ]+(?:[-'][a-zà-öø-ÿ]+)*|\d+(?:[.,]\d+)?|[.!?…]+|[,;:()«»"“”\-—]/g;
function tokenize(text){ return (text.toLowerCase().match(TOKEN_RE)||[]); }
function detokenize(tokens){
  let out='';
  for(const t of tokens){
    if(!out) out=t;
    else if(/^[,.!?…;:%)»”]$/.test(t)) out+=t;
    else if(/^[(\[«“]$/.test(out.slice(-1))) out+=t;
    else out+=' '+t;
  }
  out=out.replace(/(^\s*[a-zà-öø-ÿ])|([.!?…]\s+[a-zà-öø-ÿ])/g,m=>m.toUpperCase());
  return out;
}
if(typeof module!=='undefined'&&module.exports){module.exports={chooseTier,resolveTier,tokenize,detokenize,TIERS};}

/* ---------- navegador ---------- */
if(typeof document!=='undefined'){
const $=id=>document.getElementById(id);
const store={get(k,d){try{const v=localStorage.getItem(k);return v==null?d:JSON.parse(v);}catch(e){return d;}},
             set(k,v){try{localStorage.setItem(k,JSON.stringify(v));}catch(e){}}};
let manifest=null, model=null, nn=null;
const shardCache=new Map(); let loadedBytes=0, tierTotalBytes=1;

function profile(){
  const c=navigator.connection||{};
  return {mobile:/Android|iPhone|iPad|Mobile/i.test(navigator.userAgent)||('ontouchstart' in window&&screen.width<820),
    memoryGB:navigator.deviceMemory||null,cores:navigator.hardwareConcurrency||null,
    effectiveType:c.effectiveType||null,downlink:c.downlink||null,saveData:!!c.saveData,
    screenW:screen.width};
}
function fmtMB(b){return (b/1048576).toFixed(1).replace('.',',')+' MB';}
function setProgress(){
  const pct=Math.min(100,Math.round(100*loadedBytes/tierTotalBytes));
  $('loadBar').style.width=pct+'%';
  $('loadInfo').textContent='Baixado nesta visita: '+fmtMB(loadedBytes)+' de '+fmtMB(tierTotalBytes)+' da camada (pedaços sob demanda; o resto só baixa se for usado).';
}
async function fetchBuf(url){
  // Cópia de publicação: os pedaços binários do modelo vão como texto base64
  // (arquivo .bin.b64) e são decodificados aqui, no navegador do visitante.
  const realUrl=url.endsWith('.bin')?url+'.b64':url;
  let r=await fetch(realUrl); let text='';
  if(r.ok){ text=await r.text(); }
  else{ // pedaço grande dividido em .part0, .part1, ... para caber no envio ao GitHub
    for(let i=0;;i++){ const pr=await fetch(realUrl+'.part'+i); if(!pr.ok){ if(i===0) throw new Error('Não consegui baixar '+realUrl+' ('+r.status+')'); break; } text+=await pr.text(); }
  }
  loadedBytes+=text.length; setProgress();
  const clean=text.replace(/\s+/g,'');
  const bin=atob(clean); const bytes=new Uint8Array(bin.length);
  for(let i=0;i<bin.length;i++) bytes[i]=bin.charCodeAt(i);
  return bytes.buffer;
}
function parseShard(buf){
  const dv=new DataView(buf);
  if(String.fromCharCode(...new Uint8Array(buf,0,4))!=='PTM1') throw new Error('Pedaço do modelo inválido');
  const order=dv.getUint8(4), entries=dv.getUint32(8,true), trans=dv.getUint32(12,true);
  let off=16;
  const keys=new Float64Array(entries);
  for(let i=0;i<entries;i++) keys[i]=Number(dv.getBigUint64(off+i*8,true));
  off+=entries*8; off+=(-entries*8)%8===0?0:0;
  const starts=new Uint32Array(buf.slice(off,off+entries*4)); off+=entries*4;
  const cnts=new Uint8Array(buf.slice(off,off+entries)); off+=entries;
  if((entries*4+entries)%2) off+=1;
  const tokens=new Uint16Array(buf.slice(off,off+trans*2)); off+=trans*2;
  const weights=new Uint8Array(buf.slice(off,off+trans));
  return {order,keys,starts,cnts,tokens,weights};
}
async function loadShard(tier,order,shard){
  const key=tier+'/'+order+'/'+shard;
  if(shardCache.has(key)) return shardCache.get(key);
  const buf=await fetchBuf('model/'+tier+'/o'+order+'-'+shard+'.bin');
  const parsed=parseShard(buf); shardCache.set(key,parsed); return parsed;
}
function lookup(shard,contextKey){
  let lo=0,hi=shard.keys.length-1;
  while(lo<=hi){const mid=(lo+hi)>>1,v=shard.keys[mid];
    if(v===contextKey){const s=shard.starts[mid],n=shard.cnts[mid],out=[];
      for(let i=0;i<n;i++) out.push([shard.tokens[s+i],Math.pow(2,shard.weights[s+i]/16)]);
      return out;}
    if(v<contextKey) lo=mid+1; else hi=mid-1;}
  return null;
}
async function loadModel(tier){
  if(!manifest) manifest=await (await fetch('model/manifest.json')).json();
  const info=manifest.tiers[tier]; tierTotalBytes=info.totalBytes; loadedBytes=0; setProgress();
  const vocab=await (await fetch('model/'+tier+'/vocab.json')).json();
  loadedBytes+=JSON.stringify(vocab).length; setProgress();
  const uni=new Uint8Array(await fetchBuf('model/'+tier+'/unigram.bin'));
  const bigram=await loadShard(tier,2,0);
  const idmap=new Map(); vocab.forEach((t,i)=>idmap.set(t,i));
  model={tier,vocab,idmap,uni,bigram,info};
  return model;
}
async function candidates(ids){
  // tenta 4-grama, 3-grama, 2-grama, unigrama (backoff)
  const orders=model.info.orders;
  const tries=[];
  if(orders['4']&&ids.length>=3) tries.push([4,ids.slice(-3)]);
  if(orders['3']&&ids.length>=2) tries.push([3,ids.slice(-2)]);
  tries.push([2,ids.slice(-1)]);
  for(const [order,ctx] of tries){
    let shard;
    if(order===2) shard=model.bigram;
    else shard=await loadShard(model.tier,order,ctx[0]%orders[String(order)].shards);
    let key=0; for(const id of ctx) key=key*65536+id;
    const found=lookup(shard,key);
    if(found&&found.length) return {order,list:found};
  }
  const list=[]; for(let i=2;i<model.vocab.length;i++) if(model.uni[i]>0) list.push([i,Math.pow(2,model.uni[i]/12)]);
  list.sort((a,b)=>b[1]-a[1]); return {order:1,list:list.slice(0,200)};
}
function pick(list,temperature,recent){
  const scored=list.map(([id,w])=>{
    let s=Math.log(w+1e-9)/temperature;
    if(recent.includes(id)) s-=1.2; // anti-repetição
    return [id,s];
  });
  const max=Math.max(...scored.map(x=>x[1]));
  let sum=0; const probs=scored.map(([id,s])=>{const p=Math.exp(s-max);sum+=p;return[id,p];});
  let r=Math.random()*sum;
  for(const [id,p] of probs){r-=p; if(r<=0) return {id,probs:probs.map(([i,q])=>[i,q/sum])};}
  const last=probs[probs.length-1];
  return {id:last[0],probs:probs.map(([i,q])=>[i,q/sum])};
}
const genState={A:{running:false},B:{running:false}};
async function generate(which){
  if(!model){alert('O modelo ainda está carregando. Espera um pouquinho.');return;}
  const st=genState[which]; if(st.running) return;
  st.running=true; $('gen'+which).disabled=true; $('stop'+which).disabled=false;
  const total=Math.max(1,parseInt($('tokCount').value||'30',10))*Math.max(1,parseInt($('tokRepeat').value||'1',10));
  const temperature=Math.max(0.05,parseInt($('temp').value,10)/100);
  const ta=$('story'+which);
  let text=ta.value.trim();
  let ids=tokenize(text).map(t=>model.idmap.has(t)?model.idmap.get(t):1);
  if(!ids.length) ids=[model.idmap.get('era')||2];
  const recent=[];
  try{
    for(let n=0;n<total&&st.running;n++){
      const {order,list}=await candidates(ids);
      const {id,probs}=pick(list,temperature,recent.slice(-8));
      ids.push(id); recent.push(id);
      const tok=model.vocab[id];
      text=detokenize(tokenize(text).concat([tok]));
      ta.value=text; ta.scrollTop=ta.scrollHeight;
      const top=probs.slice().sort((a,b)=>b[1]-a[1]).slice(0,4)
        .map(([i,p])=>model.vocab[i]+' '+(p*100).toFixed(0)+'%').join(' · ');
      $('cand'+which).textContent='Token '+(n+1)+' de '+total+' (olhando '+order+' palavras de contexto). Candidatos: '+top;
      await new Promise(r=>setTimeout(r,30));
    }
  }catch(e){ showModelError(e); }
  st.running=false; $('gen'+which).disabled=false; $('stop'+which).disabled=true;
}
function showModelError(e){
  const powerful=$('powerfulChk').checked;
  $('modelError').hidden=false;
  $('modelError').textContent='Deu erro ao carregar/usar o modelo: '+(e&&e.message?e.message:e)+
    (powerful?' A opção de modelo poderoso está marcada; ela pode travar aparelhos fracos.':'');
  $('backAutoBtn').hidden=!powerful;
}
async function applyTier(){
  const prefs={manual:$('tierSel').value,powerful:$('powerfulChk').checked}; // so em memoria: ao reabrir, volta ao automatico
  const res=resolveTier(prefs,profile());
  $('powerfulWarn').hidden=!prefs.powerful;
  $('tierSel').disabled=!prefs.powerful;
  $('modelError').hidden=true; $('backAutoBtn').hidden=true;
  try{
    if(!manifest) manifest=await (await fetch('model/manifest.json')).json();
    const info=manifest.tiers[res.tier];
    $('tierInfo').innerHTML='Camada escolhida: <strong>'+TIER_LABEL[res.tier]+'</strong> ('+fmtMB(info.totalBytes)+
      ' no total, em pedaços; dicionário de '+info.vocab.toLocaleString('pt-BR')+' tokens). Motivo: '+res.reasons.join('; ')+'.';
    await loadModel(res.tier);
    $('loadInfo').textContent='Modelo pronto ('+TIER_LABEL[res.tier]+'). Pedaços maiores baixam sob demanda ao gerar e ficam no cache.';
    renderDict('');
  }catch(e){
    // queda automática para camada menor (sem loop), exceto se forçado pelo botão poderoso
    if(prefs.powerful){ showModelError(e); return; } // escolha manual respeitada: sem rebaixar sozinho
    const idx=TIERS.indexOf(res.tier);
    if(idx>0){
      $('tierInfo').textContent='A camada '+TIER_LABEL[res.tier]+' falhou; caindo para '+TIER_LABEL[TIERS[idx-1]]+' automaticamente.';
      try{ await loadModel(TIERS[idx-1]); renderDict(''); return; }catch(e2){ showModelError(e2); return; }
    }
    showModelError(e);
  }
}
/* ---------- rede neural ---------- */
async function loadNN(){
  if(nn) return nn;
  const buf=await fetchBuf('model/nn.bin'); const dv=new DataView(buf);
  const dims=[dv.getUint32(4,true),dv.getUint32(8,true),dv.getUint32(12,true),dv.getUint32(16,true)];
  const classes=new TextDecoder().decode(new Uint8Array(buf,20,32)).replace(/\0.*$/,'').split('');
  const scales=[dv.getFloat32(52,true),dv.getFloat32(56,true),dv.getFloat32(60,true)];
  let off=64; const W=[];
  for(let l=0;l<3;l++){const n=dims[l]*dims[l+1];
    const q=new Int8Array(buf.slice(off,off+n)); off+=n;
    const w=new Float32Array(n); for(let i=0;i<n;i++) w[i]=q[i]*scales[l]; W.push(w);}
  const b=[];
  for(let l=0;l<3;l++){b.push(new Float32Array(buf.slice(off,off+dims[l+1]*4)));off+=dims[l+1]*4;}
  nn={dims,classes,W,b,origW:W.map(w=>Float32Array.from(w)),origB:b.map(x=>Float32Array.from(x))};
  const sel=$('teachLabel'); sel.innerHTML='';
  classes.forEach(c=>{const o=document.createElement('option');o.value=c;o.textContent=c;sel.appendChild(o);});
  drawWeights(); return nn;
}
function forward(x){
  const {dims,W,b}=nn; let a=x; const acts=[x];
  for(let l=0;l<3;l++){
    const out=new Float32Array(dims[l+1]);
    for(let j=0;j<dims[l+1];j++){let s=b[l][j];
      for(let i=0;i<dims[l];i++) s+=a[i]*W[l][i*dims[l+1]+j];
      out[j]=l<2?Math.max(0,s):s;}
    acts.push(out); a=out;
  }
  const max=Math.max(...a); let sum=0;
  const p=Array.from(a,v=>{const e=Math.exp(v-max);sum+=e;return e;}).map(v=>v/sum);
  return {acts,probs:p};
}
function canvasInput(){
  const c=$('drawCanvas'),ctx=c.getContext('2d');
  const img=ctx.getImageData(0,0,c.width,c.height).data;
  let x0=1e9,x1=-1,y0=1e9,y1=-1;
  const gray=new Float32Array(c.width*c.height);
  for(let y=0;y<c.height;y++)for(let x=0;x<c.width;x++){
    const v=img[(y*c.width+x)*4+3]/255; gray[y*c.width+x]=v;
    if(v>0.25){x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y);}}
  const out=new Float32Array(784);
  if(x1<0) return out;
  const w=x1-x0+1,h=y1-y0+1,scale=20/Math.max(w,h);
  const nw=Math.max(1,Math.round(w*scale)),nh=Math.max(1,Math.round(h*scale));
  const ox=Math.floor((28-nw)/2),oy=Math.floor((28-nh)/2);
  for(let y=0;y<nh;y++)for(let x=0;x<nw;x++){
    const sx=x0+Math.floor(x/scale),sy=y0+Math.floor(y/scale);
    out[(oy+y)*28+ox+x]=gray[sy*c.width+sx];
  }
  let tot=0,cx=0,cy=0;
  for(let y=0;y<28;y++)for(let x=0;x<28;x++){const v=out[y*28+x];tot+=v;cx+=v*x;cy+=v*y;}
  if(tot>0){
    const sx=Math.round(13.5-cx/tot),sy=Math.round(13.5-cy/tot);
    const shifted=new Float32Array(784);
    for(let y=0;y<28;y++)for(let x=0;x<28;x++){
      const nx=x+sx,ny=y+sy;
      if(nx>=0&&nx<28&&ny>=0&&ny<28) shifted[ny*28+nx]=out[y*28+x];}
    return shifted;
  }
  return out;
}
async function predict(){
  await loadNN();
  const {probs}=forward(canvasInput());
  const order=probs.map((p,i)=>[p,i]).sort((a,b)=>b[0]-a[0]);
  $('guessChar').textContent=nn.classes[order[0][1]];
  $('guessConf').textContent='('+(order[0][0]*100).toFixed(0)+'% de confiança)';
  $('bars').innerHTML=order.map(([p,i])=>
    '<div class="barRow"><span>'+nn.classes[i]+'</span><div class="barTrack"><div class="barFill" style="width:'+(p*100).toFixed(1)+'%"></div></div><span>'+(p*100).toFixed(1)+'%</span></div>').join('');
}
function drawWeights(){
  if(!nn) return;
  const c=$('weightsCanvas'),ctx=c.getContext('2d');
  const cols=16,rows=8,cellW=c.width/cols,cellH=c.height/rows;
  let max=0; for(let i=0;i<784*128;i++) max=Math.max(max,Math.abs(nn.W[0][i]));
  for(let n=0;n<128;n++){
    const ox=(n%cols)*cellW,oy=Math.floor(n/cols)*cellH;
    for(let y=0;y<28;y++)for(let x=0;x<28;x++){
      const v=nn.W[0][(y*28+x)*nn.dims[1]+n]/max;
      ctx.fillStyle=v>0?'rgba(124,77,255,'+Math.min(1,v)+')':'rgba(255,179,0,'+Math.min(1,-v)+')';
      ctx.fillRect(ox+x*cellW/28,oy+y*cellH/28,cellW/28+0.5,cellH/28+0.5);
    }
  }
}
function setupDraw(){
  const c=$('drawCanvas'),ctx=c.getContext('2d');
  ctx.lineWidth=18;ctx.lineCap='round';ctx.lineJoin='round';ctx.strokeStyle='#221c35';
  let drawing=false,last=null;
  const pos=e=>{const r=c.getBoundingClientRect();
    return [(e.clientX-r.left)*c.width/r.width,(e.clientY-r.top)*c.height/r.height];};
  c.addEventListener('pointerdown',e=>{drawing=true;last=pos(e);c.setPointerCapture(e.pointerId);});
  c.addEventListener('pointermove',e=>{if(!drawing)return;const p=pos(e);
    ctx.beginPath();ctx.moveTo(last[0],last[1]);ctx.lineTo(p[0],p[1]);ctx.stroke();last=p;});
  const end=()=>{if(drawing){drawing=false;predict().catch(showModelError);}};
  c.addEventListener('pointerup',end);c.addEventListener('pointercancel',end);
  $('clearDraw').onclick=()=>{ctx.clearRect(0,0,c.width,c.height);$('guessChar').textContent='?';$('bars').innerHTML='';};
  $('randomWeights').onclick=async()=>{await loadNN();
    for(let l=0;l<3;l++){const s=Math.sqrt(2/nn.dims[l]);
      for(let i=0;i<nn.W[l].length;i++) nn.W[l][i]=(Math.random()*2-1)*s;}
    drawWeights();predict().catch(showModelError);};
  $('restoreWeights').onclick=async()=>{await loadNN();
    nn.W=nn.origW.map(w=>Float32Array.from(w));nn.b=nn.origB.map(x=>Float32Array.from(x));
    drawWeights();predict().catch(showModelError);};
  $('teachBtn').onclick=async()=>{
    await loadNN();
    const label=nn.classes.indexOf($('teachLabel').value);
    const x=canvasInput(); const lr=0.05; let loss=0;
    for(let epoch=0;epoch<30;epoch++){
      const {acts,probs}=forward(x);
      loss=-Math.log(Math.max(1e-9,probs[label]));
      let delta=Float32Array.from(probs); delta[label]-=1;
      for(let l=2;l>=0;l--){
        const prev=acts[l],nextDelta=new Float32Array(nn.dims[l]);
        for(let i=0;i<nn.dims[l];i++){
          let s=0;
          for(let j=0;j<nn.dims[l+1];j++){
            const idx=i*nn.dims[l+1]+j; s+=nn.W[l][idx]*delta[j];
            nn.W[l][idx]-=lr*prev[i]*delta[j];
          }
          nextDelta[i]=l>0&&prev[i]<=0?0:s;
        }
        for(let j=0;j<nn.dims[l+1];j++) nn.b[l][j]-=lr*delta[j];
        delta=nextDelta;
      }
    }
    $('teachInfo').textContent='Treinei com seu desenho de “'+$('teachLabel').value+'”. Perda final: '+loss.toFixed(3)+'. Vale enquanto a página estiver aberta.';
    drawWeights();predict().catch(showModelError);
  };
}
/* ---------- dicionário, aulas, preferências ---------- */
function renderDict(q){
  const ul=$('dictResults'); if(!model){ul.innerHTML='<li>Carregando o modelo…</li>';return;}
  q=(q||'').toLowerCase().trim();
  const hits=[];
  for(let i=2;i<model.vocab.length&&hits.length<60;i++)
    if(!q||model.vocab[i].includes(q)) hits.push([model.vocab[i],i]);
  ul.innerHTML=hits.map(([t,i])=>'<li><strong>'+t+'</strong> <span class="small">token nº '+i+' de '+model.vocab.length.toLocaleString('pt-BR')+'</span></li>').join('')
    ||'<li>Nada encontrado nesta camada. Tente uma camada maior.</li>';
}
const LESSONS=[
 ['O que é um token?','Token é um pedacinho de texto: uma palavra, um pedaço de palavra ou um sinal de pontuação. Modelos de linguagem leem e escrevem token por token. Neste site, cada palavra do dicionário é um token.'],
 ['Como o modelo completa a história?','Ele olha os últimos tokens, procura no que aprendeu quais tokens costumam vir depois, transforma isso em probabilidades e sorteia um. Depois repete: acrescenta o token escolhido e prevê o próximo. É assim, pedacinho por pedacinho, que a história cresce.'],
 ['O que são pesos?','Pesos são os números que a rede neural ajusta no treino. Na aba Desenhar, cada neurônio tem 784 pesos, um para cada pixel. Peso aleatório = palpite aleatório; peso treinado = padrão aprendido.'],
 ['O que é a perda (loss)?','É uma nota de erro: quanto menor a probabilidade que o modelo deu à resposta certa, maior a perda. Treinar é ajustar os pesos para a perda cair — você vê isso ao ensinar seu desenho.'],
 ['Descida do gradiente','É o jeito de ajustar cada peso um pouquinho na direção que diminui a perda, repetindo muitas vezes. Passos pequenos e constantes chegam longe.'],
 ['Temperatura','Controla o sorteio do próximo token: temperatura baixa escolhe quase sempre o mais provável (texto seguro e repetitivo); alta espalha as chances (texto criativo e maluco).'],
 ['Atenção','Nos modelos grandes de verdade, a atenção decide quais tokens anteriores importam mais para prever o próximo. Nosso modelinho olha só os últimos 3 tokens — por isso ele perde o fio da história.'],
 ['Camadas do modelo neste site','Leve, Média, Grande e Máxima são o mesmo tipo de modelo com dicionário e memória de contextos maiores. O site detecta seu aparelho e escolhe a maior camada que não deve travar; você pode trocar manualmente ou forçar a máxima por sua conta e risco.'],
 ['Limite honesto','Este modelo estatístico aprendeu padrões de palavras em textos em português. Ele não entende o mundo, não sabe fatos e pode escrever frases sem sentido. Modelos como o Muse têm bilhões de pesos e atenção; aqui são milhões de contextos contados, rodando no seu navegador.'],
];
function renderLessons(){
  $('lessons').innerHTML=LESSONS.map(([t,b])=>'<div class="lesson"><h3>'+t+'</h3><p>'+b+'</p></div>').join('');
}
function applyFont(){
  const map={system:'system-ui,sans-serif',serif:'Georgia,"Times New Roman",serif',mono:'ui-monospace,Consolas,monospace',
    round:'"Comic Sans MS","Chalkboard SE",system-ui,sans-serif',cursive:'"Segoe Script","Bradley Hand",cursive'};
  document.documentElement.style.setProperty('--story-font',map[$('fontSel').value]||map.system);
  document.documentElement.style.setProperty('--story-size',$('fontSize').value+'px');
  store.set('pt-font',{f:$('fontSel').value,s:$('fontSize').value});
}
function init(){
  $('tierSel').value='auto';
  $('powerfulChk').checked=false; // nunca persiste: toda visita comeca no automatico seguro
  if(store.get('pt-dark',false)) document.body.classList.add('dark');
  const font=store.get('pt-font',null);
  if(font){$('fontSel').value=font.f;$('fontSize').value=font.s;}
  applyFont(); renderLessons(); setupDraw();
  const saved=store.get('pt-stories',null);
  if(saved){$('storyA').value=saved.a;$('storyB').value=saved.b;}
  document.querySelectorAll('.tab').forEach(btn=>btn.onclick=()=>{
    document.querySelectorAll('.tab').forEach(x=>x.classList.toggle('active',x===btn));
    ['draw','stories','dict','lessons'].forEach(t=>$('tab-'+t).hidden=t!==btn.dataset.tab);
    if(btn.dataset.tab==='draw') loadNN().then(drawWeights).catch(showModelError);
  });
  $('themeBtn').onclick=()=>{document.body.classList.toggle('dark');
    store.set('pt-dark',document.body.classList.contains('dark'));};
  $('fontSel').onchange=applyFont; $('fontSize').oninput=applyFont;
  $('tierSel').onchange=applyTier;
  $('powerfulChk').onchange=applyTier;
  $('backAutoBtn').onclick=()=>{$('powerfulChk').checked=false;$('tierSel').value='auto';applyTier();};
  $('temp').oninput=()=>$('tempVal').textContent=(parseInt($('temp').value,10)/100).toFixed(2).replace('.',',');
  $('genA').onclick=()=>generate('A'); $('genB').onclick=()=>generate('B');
  $('stopA').onclick=()=>genState.A.running=false; $('stopB').onclick=()=>genState.B.running=false;
  $('copyA').onclick=()=>navigator.clipboard&&navigator.clipboard.writeText($('storyA').value);
  $('copyB').onclick=()=>navigator.clipboard&&navigator.clipboard.writeText($('storyB').value);
  $('dictSearch').oninput=e=>renderDict(e.target.value);
  $('saveStories').onclick=()=>{store.set('pt-stories',{a:$('storyA').value,b:$('storyB').value});
    $('saveInfo').textContent='Histórias salvas neste navegador.';};
  $('shareStories').onclick=async()=>{
    const text='História A\n'+$('storyA').value+'\n\nHistória B\n'+$('storyB').value;
    if(navigator.share) await navigator.share({title:'Pesos e Tokens',text});
    else if(navigator.clipboard){await navigator.clipboard.writeText(text);$('saveInfo').textContent='Copiado para compartilhar.';}
  };
  $('downloadStories').onclick=()=>{
    const blob=new Blob(['História A\n'+$('storyA').value+'\n\nHistória B\n'+$('storyB').value],{type:'text/plain'});
    const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='historias-pesos-e-tokens.txt';a.click();
    URL.revokeObjectURL(a.href);
  };
  applyTier();
  loadNN().then(()=>predict()).catch(()=>{});
}
document.addEventListener('DOMContentLoaded',init);
}
