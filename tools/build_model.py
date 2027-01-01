# Constroi as camadas Leve/Media/Grande/Maxima a partir das contagens em .scratch/
# (corpus: Wikinews/Wikivoyage/Wikilivros PT CC BY-SA, livros Gutenberg dominio publico,
#  corpus proprio e Wikipedia PT do app Android). Formato binario PTM1 por pedaco:
# cabecalho, chaves de contexto u64 ordenadas, inicios u32, qtd u8, tokens u16, pesos u8.
import numpy as np, os, json, pickle, math, shutil
ROOT=os.path.expanduser('~/workspace/pesos-e-tokens-web/')
S=ROOT+'.scratch/'
vocab=pickle.load(open(S+'vocab_list.pkl','rb'))
unigram=np.load(S+'unigram.npy')
TIERS={
 'leve':  dict(vocab=16000, orders={3:(3,8,4),2:(2,10,1)}),
 'media': dict(vocab=32000, orders={4:(3,8,8),3:(2,10,4),2:(2,12,1)}),
 'grande':dict(vocab=50000, orders={4:(2,10,16),3:(2,12,8),2:(2,16,1)}),
 'maxima':dict(vocab=65536, orders={4:(2,20,32),3:(2,20,16),2:(1,24,1)}),
}
def load(order):
    return np.load(S+f'uniq{order}.npy'), np.load(S+f'counts{order}.npy')
def write_shard(path,order,contexts,starts,cnts,tokens,weights):
    with open(path,'wb') as f:
        f.write(b'PTM1'); f.write(bytes([order,0,0,0]))
        f.write(np.uint32(len(contexts)).tobytes()); f.write(np.uint32(len(tokens)).tobytes())
        f.write(contexts.astype('<u8').tobytes())
        pad=(-len(contexts)*8)%8; f.write(b'\0'*pad)
        f.write(starts.astype('<u4').tobytes())
        f.write(cnts.astype('u1').tobytes())
        pad=(-(len(starts)*4+len(cnts)))%2; f.write(b'\0'*pad)
        f.write(tokens.astype('<u2').tobytes())
        f.write(weights.astype('u1').tobytes())
    return os.path.getsize(path)
manifest={'tiers':{}}
for tier,cfg in TIERS.items():
    V=cfg['vocab']; outdir=os.path.join(ROOT,'model',tier)
    shutil.rmtree(outdir,ignore_errors=True); os.makedirs(outdir)
    with open(os.path.join(outdir,'vocab.json'),'w',encoding='utf-8') as f:
        json.dump(vocab[:V],f,ensure_ascii=False,separators=(',',':'))
    uni_w=np.clip(np.round(np.log2(unigram[:V]+1)*12),0,255).astype('u1')
    uni_w.tofile(os.path.join(outdir,'unigram.bin'))
    info={'vocab':V,'orders':{},'files':[]}
    for order,(minc,topk,nshards) in sorted(cfg['orders'].items()):
        uniq,counts=load(order)
        ctx=(uniq>>np.uint64(16)); tok=(uniq & np.uint64(0xFFFF)).astype(np.uint32)
        # ids do contexto todos < V: maior id do contexto
        maxid=np.zeros(len(uniq),dtype=np.uint32)
        tmp=ctx.copy()
        for _ in range(order-1):
            maxid=np.maximum(maxid,(tmp & np.uint64(0xFFFF)).astype(np.uint32)); tmp>>=np.uint64(16)
        mask=(counts>=minc)&(tok<V)&(maxid<V)&(tok!=1)
        ctx,tok,cnt=ctx[mask],tok[mask],counts[mask]
        del uniq,counts,maxid,tmp,mask
        # ordena por contexto e contagem desc, corta topk por contexto
        srt=np.lexsort((-cnt.astype(np.int64),ctx))
        ctx,tok,cnt=ctx[srt],tok[srt],cnt[srt]; del srt
        first=np.ones(len(ctx),bool); first[1:]=ctx[1:]!=ctx[:-1]
        starts_idx=np.flatnonzero(first)
        rank=np.arange(len(ctx))-np.repeat(starts_idx,np.diff(np.append(starts_idx,len(ctx))))
        keep=rank<topk
        ctx,tok,cnt=ctx[keep],tok[keep],cnt[keep]; del rank,keep,first,starts_idx
        contexts,starts,cnts=np.unique(ctx,return_index=True,return_counts=True)
        weights=np.clip(np.round(np.log2(cnt.astype(np.float64))*16),1,255).astype('u1')
        print(tier,'ordem',order,'contextos',len(contexts),'transicoes',len(tok),flush=True)
        info['orders'][str(order)]={'contexts':int(len(contexts)),'transitions':int(len(tok)),'shards':nshards,'minCount':minc,'topK':topk}
        # primeiro token do contexto p/ escolher o pedaco
        shift=16*(order-2)
        first_tok=((contexts>>np.uint64(shift)) & np.uint64(0xFFFF)).astype(np.uint32)
        shard_id=first_tok % nshards
        for sh in range(nshards):
            sel=np.flatnonzero(shard_id==sh)
            if len(sel)==0:
                name=f'o{order}-{sh}.bin'
                write_shard(os.path.join(outdir,name),order,np.array([],dtype=np.uint64),np.array([],dtype=np.uint32),np.array([],dtype=np.uint8),np.array([],dtype=np.uint16),np.array([],dtype=np.uint8))
                continue
            tsel=np.concatenate([np.arange(starts[i],starts[i]+cnts[i]) for i in sel]) if len(sel) else np.array([],dtype=int)
            new_starts=np.zeros(len(sel),dtype=np.uint32)
            if len(sel)>1: new_starts[1:]=np.cumsum(cnts[sel][:-1])
            name=f'o{order}-{sh}.bin'
            write_shard(os.path.join(outdir,name),order,contexts[sel],new_starts,cnts[sel].astype('u1'),tok[tsel].astype('u2'),weights[tsel])
        del ctx,tok,cnt,contexts,starts,cnts,weights,first_tok,shard_id
    files=[]
    for fn in sorted(os.listdir(outdir)):
        files.append({'name':fn,'bytes':os.path.getsize(os.path.join(outdir,fn))})
    info['files']=files; info['totalBytes']=sum(x['bytes'] for x in files)
    info['largestFile']=max(x['bytes'] for x in files)
    manifest['tiers'][tier]=info
    print(tier,'total MB',round(info['totalBytes']/1048576,2),'maior arquivo MB',round(info['largestFile']/1048576,2),flush=True)
with open(os.path.join(ROOT,'model','manifest.json'),'w',encoding='utf-8') as f:
    json.dump(manifest,f,ensure_ascii=False,indent=1)
print('manifest ok')
