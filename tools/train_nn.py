# Rede maior p/ site: 784 -> 256 -> 96 -> 19 classes, dados sinteticos proprios.
import os,random,struct,math,sys
import numpy as np
sys.path.insert(0,os.path.expanduser('~/workspace/pesos-e-tokens/treino'))
# reaproveita render/preprocess/dataset do treino Android sem executar o treino dele
src=open(os.path.expanduser('~/workspace/pesos-e-tokens/treino/treinar_digitos.py')).read().split('def train(')[0]
exec(src)
classes=list("0123456789AEHILOTUX"); C=len(classes)
print('classes',C,classes,'fontes',len(FONTS),flush=True)
# dataset em paralelo (4 processos)
from multiprocessing import Pool
def _chunk(args):
    cls,n,seed=args; rng=random.Random(seed)
    return [(render(cls,rng),cls) for _ in range(n)]
def dataset_par(classes,n_per,seed):
    jobs=[]
    for ci,ch in enumerate(classes):
        per=n_per//4
        for k in range(4): jobs.append((ch,per if k<3 else n_per-3*per,seed+ci*100+k))
    with Pool(4) as pool: parts=pool.map(_chunk,jobs)
    X=[];y=[]
    for part in parts:
        for img,ch in part: X.append(img); y.append(classes.index(ch))
    X=np.array(X,np.float32); y=np.array(y)
    idx=np.random.RandomState(seed).permutation(len(y)); return X[idx],y[idx]
X,y=dataset_par(classes,3000,2027); Xt,yt=dataset_par(classes,450,777)
print('treino',X.shape,'teste',Xt.shape,flush=True)
rng=np.random.RandomState(11)
dims=[784,256,96,C]
W=[(rng.randn(dims[i],dims[i+1])*math.sqrt(2/dims[i])).astype(np.float32) for i in range(3)]
b=[np.zeros(dims[i+1],np.float32) for i in range(3)]
params=W+b; m=[np.zeros_like(p) for p in params]; v=[np.zeros_like(p) for p in params]
step=0; bs=128
def forward(Xa,W,b):
    h1=np.maximum(Xa@W[0]+b[0],0); h2=np.maximum(h1@W[1]+b[1],0)
    return h1,h2,h2@W[2]+b[2]
for ep in range(16):
    idx=np.random.permutation(len(y)); lr=0.003*(0.6**(ep//6))
    for i in range(0,len(y),bs):
        step+=1; sel=idx[i:i+bs]; xb,yb=X[sel],y[sel]; n=len(sel)
        z1=xb@W[0]+b[0]; h1=np.maximum(z1,0); z2=h1@W[1]+b[1]; h2=np.maximum(z2,0)
        logits=h2@W[2]+b[2]; logits-=logits.max(1,keepdims=True)
        p=np.exp(logits); p/=p.sum(1,keepdims=True)
        dl=p; dl[np.arange(n),yb]-=1; dl/=n
        gW2=h2.T@dl; gb2=dl.sum(0)
        dh2=(dl@W[2].T)*(z2>0); gW1=h1.T@dh2; gb1=dh2.sum(0)
        dh1=(dh2@W[1].T)*(z1>0); gW0=xb.T@dh1; gb0=dh1.sum(0)
        grads=[gW0,gW1,gW2,gb0,gb1,gb2]
        for j in range(6):
            m[j]=0.9*m[j]+0.1*grads[j]; v[j]=0.999*v[j]+0.001*grads[j]**2
            params[j]-=lr*(m[j]/(1-0.9**step))/(np.sqrt(v[j]/(1-0.999**step))+1e-8)
        W,b=params[:3],params[3:]
    _,_,lt=forward(Xt,W,b); acc=(np.argmax(lt,1)==yt).mean()
    print('epoca',ep+1,'teste',round(float(acc),4),flush=True)
def quant(M):
    s=np.abs(M).max()/127.0; return np.clip(np.round(M/s),-127,127).astype(np.int8),float(s)
qs=[quant(w) for w in W]
Wd=[q.astype(np.float32)*s for q,s in qs]
_,_,lt=forward(Xt,Wd,b); accq=(np.argmax(lt,1)==yt).mean()
print('teste quantizado',float(accq),len(yt))
out=os.path.expanduser('~/workspace/pesos-e-tokens-web/model/nn.bin')
with open(out,'wb') as f:
    f.write(b'PTNN'); f.write(struct.pack('<4i',784,256,96,C))
    f.write(''.join(classes).encode().ljust(32,b'\0'))
    f.write(struct.pack('<3f',*[s for q,s in qs]))
    for q,s in qs: f.write(q.tobytes())
    for bb in b: f.write(bb.astype('<f4').tobytes())
print(out,os.path.getsize(out))
