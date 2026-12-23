# Turns the two PP-OCRv6 networks (ONNX) into Tilly's own small file: a list of simple steps plus 8-bit weights.
# Channels-last, so 1x1 convolutions and linear layers are the same step and the reshapes around attention vanish.
import sys, struct, json, numpy as np, onnx, onnxruntime as ort
from onnx import numpy_helper
CONV,PW,MLP,DW,ADD,MAXP,AVGP,SE,CONVT,LN,ATT,SOFTMAX=range(1,13)
NONE,RELU,GELU,SWISH,SIGMOID=range(5)
SMALL=int(__import__('os').environ.get('SMALL',4096))
def opt(src):
    o=ort.SessionOptions(); o.graph_optimization_level=ort.GraphOptimizationLevel.ORT_ENABLE_BASIC; o.optimized_model_filepath='/tmp/opt.onnx'; o.log_severity_level=3
    ort.InferenceSession(src,o,providers=['CPUExecutionProvider']); return onnx.load('/tmp/opt.onnx')
class Net:
    def __init__(s,src,gray,pad):
        m=opt(src); g=m.graph; s.ini={i.name:numpy_helper.to_array(i) for i in g.initializer}; s.nodes=list(g.node); s.by={o:n for n in s.nodes for o in n.output}; s.use={}
        for n in s.nodes:
            for i in n.input: s.use.setdefault(i,[]).append(n)
        s.out=g.output[0].name; s.T={}; s.names=[]; s.ops=[]; s.blob=bytearray(); s.gray=gray; s.pad=pad; s.done=set(); s.tid('x'); s.alias={}
    def tid(s,n):
        if n not in s.T: s.T[n]=len(s.names); s.names.append(n)
        return s.T[n]
    def at(s,n): return {a.name:onnx.helper.get_attribute_value(a) for a in n.attribute}
    def only(s,t,op=None):
        u=s.use.get(t,[]); return u[0] if len(u)==1 and (op is None or u[0].op_type==op) else None
    def put(s,b):
        while len(s.blob)%4: s.blob.append(0)
        o=len(s.blob); s.blob+=b; return o
    def weights(s,W,B):
        # W: [in, out] float; one scale per output, 8-bit values, then scales and biases as float32
        # small layers keep 16-bit values: they cost little and matter most
        W=W.astype(np.float32); big=W.size>=SMALL; top=127 if big else 32767; sc=np.abs(W).max(0)/top; sc[sc==0]=1; Q=np.clip(np.round(W/sc),-top,top).astype(np.int8 if big else '<i2')
        B=np.zeros(W.shape[1],np.float32) if B is None else B.astype(np.float32).reshape(-1); assert B.size==W.shape[1]
        o=s.put(struct.pack('<i',1 if big else 2)); s.put(sc.astype('<f4').tobytes()); s.put(B.astype('<f4').tobytes()); s.put(Q.tobytes()); return o
    # an activation right after a tensor, folded into the step that makes it: returns (code, new output name)
    def act(s,t):
        u=s.use.get(t,[])
        if len(u)==1 and u[0].op_type=='Relu': s.done.add(id(u[0])); return RELU,u[0].output[0]
        if len(u)==1 and u[0].op_type=='Sigmoid': s.done.add(id(u[0])); return SIGMOID,u[0].output[0]
        if len(u)==2:
            k={n.op_type:n for n in u}
            if 'Div' in k and 'Mul' in k:   # x * (1 + erf(x / sqrt2)) * 0.5
                d=k['Div']; e=s.only(d.output[0],'Erf'); a=s.only(e.output[0],'Add'); m=k['Mul']; assert a.output[0] in m.input; h=s.only(m.output[0],'Mul'); assert abs(float(s.ini[h.input[1]].reshape(-1)[0])-.5)<1e-6
                for x in (d,e,a,m,h): s.done.add(id(x))
                return GELU,h.output[0]
            if 'Sigmoid' in k and 'Mul' in k and k['Sigmoid'].output[0] in k['Mul'].input: s.done.add(id(k['Sigmoid'])); s.done.add(id(k['Mul'])); return SWISH,k['Mul'].output[0]
        return NONE,t
    def res(s,t):
        while t in s.alias: t=s.alias[t]
        return t
    def op(s,ty,out,ins,p=(),f=(),w=(),label=''):
        s.ops.append(dict(ty=ty,out=out,ins=[s.res(i) for i in ins],p=list(p),f=list(f),w=list(w),label=label)); s.tid(out)
    def run(s):
        for n in s.nodes:
            if id(n) in s.done: continue
            a=s.at(n); I=[s.res(i) for i in n.input]; t=n.op_type; o=n.output[0]
            if t=='Conv': s.conv(n,a,I)
            elif t=='MatMul': s.linear(n,I)
            elif t in('ReduceMean','GlobalAveragePool') and a.get('axes',[2,3])==[2,3]: s.se(n,I)
            elif t=='ReduceMean': s.ln(n,I)
            elif t=='Add':
                b=I[1]; sh=0; r=s.by.get(b)
                if r is not None and r.op_type=='Resize': pass
                s.op(ADD,o,[I[0],s.up.get(b,(b,0))[0]],[s.up.get(b,(b,0))[1]])
            elif t=='Resize':
                k=int(s.ini[n.input[2]][-1]); s.up[o]=(I[0],{2:1,4:2,8:3}[k])
            elif t=='Concat':
                if a.get('axis')==1: s.cat[o]=[s.up.get(i,(i,0)) for i in I]
            elif t=='MaxPool': s.op(MAXP,o,[I[0]])
            elif t=='AveragePool': s.op(AVGP,o,[I[0]],a['kernel_shape'])
            elif t=='ConvTranspose': s.convt(n,I)
            elif t=='Reshape' and s.ini.get(n.input[1]) is not None and s.ini[n.input[1]].size==5: s.att(n,I)
            elif t in('Reshape','Transpose','Squeeze','Unsqueeze'): s.alias[o]=I[0]
            elif t in('Shape','Slice'): pass
            elif t=='Softmax': s.op(SOFTMAX,o,[I[0]])
            else: raise SystemExit(f'unhandled {t} {n.name} {list(n.input)}')
        s.fuse()
    up={}; cat={}
    def conv(s,n,a,I):
        W=s.ini[n.input[1]]; B=s.ini[n.input[2]] if len(n.input)>2 else None; co,ci,kh,kw=W.shape; g=a.get('group',1); st=a.get('strides',[1,1]); pads=a.get('pads',[0,0,0,0])
        if a.get('auto_pad') in(b'SAME_UPPER','SAME_UPPER'): pads=[(kh-1)//2,(kw-1)//2,kh//2,kw//2]
        act,o=s.act(n.output[0])
        if g==1 and kh==kw==1:
            s.op(PW,o,[I[0]],[ci,co,act],w=[s.weights(W[:,:,0,0].T,B)],label=n.output[0]); return
        if g>1:
            assert g==co and ci==1; X=W[:,0].reshape(co,kh*kw).T     # [k, c]
            s.op(DW,o,[I[0]],[co,kh,kw,st[0],st[1],pads[0],pads[1],act],w=[s.weights(X,B)]); return
        ins=s.cat.get(n.input[0]) or [(I[0],0)]; X=W.transpose(2,3,1,0)   # [kh,kw,ci,co]
        pv=0.
        if I[0]=='x':
            mean,std=s.gray; k=np.array([1/(255*q) for q in std],np.float32); sh=np.array([q/r for q,r in zip(mean,std)],np.float32)
            B=(B if B is not None else np.zeros(co,np.float32))-np.einsum('abio,i->o',X,sh); X=np.einsum('abio,i->abo',X,k)[:,:,None,:]; ci=1; pv=s.pad
        s.op(CONV,o,[i for i,_ in ins],[ci,co,kh,kw,st[0],st[1],pads[0],pads[1],act]+[q for _,q in ins],f=[pv],w=[s.weights(X.reshape(-1,co),B)])
    def linear(s,n,I):
        if n.input[1] not in s.ini: return              # inside attention
        W=s.ini[n.input[1]]; ad=s.only(n.output[0],'Add'); s.done.add(id(ad)); act,o=s.act(ad.output[0]); s.op(PW,o,[I[0]],[W.shape[0],W.shape[1],act],w=[s.weights(W,s.ini[[i for i in ad.input if i in s.ini][0]])],label=ad.output[0])
    def se(s,n,I):
        c1=s.only(n.output[0],'Conv'); r=s.only(c1.output[0],'Relu'); c2=s.only(r.output[0],'Conv'); h=s.only(c2.output[0],'HardSigmoid'); m=s.only(h.output[0],'Mul'); A=s.at(h); mode=0; o=m.output[0]
        for x in (c1,r,c2,h,m): s.done.add(id(x))
        u=s.only(o,'Add')
        if u is not None and I[0] in u.input: mode=1; o=u.output[0]; s.done.add(id(u))
        W1=s.ini[c1.input[1]][:,:,0,0].T; W2=s.ini[c2.input[1]][:,:,0,0].T
        s.op(SE,o,[I[0]],[W1.shape[0],W1.shape[1],mode],[A['alpha'],A['beta']],[s.weights(W1,s.ini[c1.input[2]]),s.weights(W2,s.ini[c2.input[2]])])
    def ln(s,n,I):
        sub=[q for q in s.use[n.output[0]] if q.op_type=='Sub'][0]; pw=[q for q in s.use[sub.output[0]] if q.op_type=='Pow'][0]; m2=s.only(pw.output[0],'ReduceMean'); ad=s.only(m2.output[0],'Add'); sq=s.only(ad.output[0],'Sqrt'); dv=s.only(sq.output[0],'Div'); mu=s.only(dv.output[0],'Mul'); ab=s.only(mu.output[0],'Add')
        for x in (sub,pw,m2,ad,sq,dv,mu,ab): s.done.add(id(x))
        eps=float(s.ini[[i for i in ad.input if i in s.ini][0]].reshape(-1)[0]); sc=s.ini[[i for i in mu.input if i in s.ini][0]].reshape(-1); bi=s.ini[[i for i in ab.input if i in s.ini][0]].reshape(-1)
        w=s.put(sc.astype('<f4').tobytes()); s.put(bi.astype('<f4').tobytes()); s.op(LN,ab.output[0],[I[0]],[len(sc)],[eps],[w])
    def att(s,n,I):
        # everything from the q/k/v reshape to the reshape before the output projection
        heads=int(s.ini[n.input[1]][3]); dim=int(s.ini[n.input[1]][4]); seen=[]; todo=[n.output[0]]; end=None
        while todo:
            t=todo.pop()
            for u in s.use.get(t,[]):
                if id(u) in s.done: continue
                if u.op_type=='MatMul' and u.input[1] in s.ini: end=t; continue
                s.done.add(id(u)); seen.append(u); todo+=list(u.output)
        k=[float(s.ini[i].reshape(-1)[0]) for u in seen if u.op_type=='Mul' for i in u.input if i in s.ini][0]
        s.op(ATT,end,[I[0]],[heads,dim],[k])
    def convt(s,n,I):
        W=s.ini[n.input[1]]; ci,co,kh,kw=W.shape; ad=s.only(n.output[0],'Add'); s.done.add(id(ad)); B=s.ini[[i for i in ad.input if i in s.ini][0]].reshape(-1); act,o=s.act(ad.output[0]); X=W.transpose(0,2,3,1).reshape(ci,-1); BB=np.tile(np.broadcast_to(B,(co,)),4)
        s.op(CONVT,o,[I[0]],[ci,co,act],w=[s.weights(X,BB)])
    # 1x1 -> activation -> 1x1 (-> + shortcut) becomes one step, so the wide middle never leaves the cache
    def fuse(s):
        use={}
        for q in s.ops:
            for i in q['ins']: use.setdefault(i,[]).append(q)
        out=[]; skip=set()
        for q in s.ops:
            if id(q) in skip: continue
            if q['ty']==PW and q['p'][2]!=NONE and len(use.get(q['out'],[]))==1 and use[q['out']][0]['ty']==PW and use[q['out']][0]['p'][2]==NONE:
                r=use[q['out']][0]; o=r['out']; ins=list(q['ins']); skip.add(id(r)); u=use.get(o,[])
                if len(u)==1 and u[0]['ty']==ADD and u[0]['p'][0]==0:
                    other=[i for i in u[0]['ins'] if i!=o]
                    made=[x['out'] for x in out]
                    if len(other)==1 and (other[0] in made or other[0]=='x'): ins.append(other[0]); o=u[0]['out']; skip.add(id(u[0]))
                out.append(dict(ty=MLP,out=o,ins=ins,p=[q['p'][0],q['p'][1],r['p'][1],q['p'][2]],f=[],w=[q['w'][0],r['w'][0]],label=''))
            else: out.append(q)
        s.ops=out
    def save(s,path,charset=None):
        s.names=['x']; s.T={'x':0}
        for q in s.ops: s.tid(q['out'])
        rec=b''
        for q in s.ops:
            i=[s.T[x] for x in q['ins']]+[-1]*4; p=q['p']+[0]*13; f=q['f']+[0.]*2; w=q['w']+[0]*2
            rec+=struct.pack('<6i13i2f2i',q['ty'],s.T[q['out']],*i[:4],*p[:13],*f[:2],*w[:2])
        chars=''.join(charset or []).encode()
        body=struct.pack('<4s5i',b'TLY1',len(s.ops),len(s.names),s.T[s.out],len(s.blob),len(chars))+rec
        while len(body)%16: body+=b'\0'
        data=body+bytes(s.blob); data+=b'\0'*(-len(data)%4)+chars; open(path,'wb').write(data)
        from collections import Counter
        nm=dict(zip(range(1,13),'CONV PW MLP DW ADD MAXP AVGP SE CONVT LN ATT SOFTMAX'.split())); print(path,len(data),'bytes',len(s.ops),'steps',dict(Counter(nm[q['ty']] for q in s.ops)))
if __name__=='__main__':
    # python3 export.py <folder with det-tiny.onnx and rec-small.onnx> <folder for find.bin and read.bin>
    M,OUT=sys.argv[1]+'/',sys.argv[2]+'/'
    IM=((.485,.456,.406),(.229,.224,.225)); HF=((.5,)*3,(.5,)*3)
    for src,dst,g,pad in ((M+'det-tiny.onnx','find.bin',IM,114.75),(M+'rec-small.onnx','read.bin',HF,127.5)):
        n=Net(src,g,pad); n.up={}; n.cat={}; n.run(); keys=json.load(open(src.replace('.onnx','.keys.json')))[1:] if 'rec' in src else None; n.save(OUT+dst,keys)
