# Cuts the reader's last layer down to the characters US receipts use.
# python3 trim.py <unpacked model package> <output .onnx>
import sys, json, numpy as np, onnx
from onnx import numpy_helper, helper, TensorProto
def charset():
    s = list("0123456789") + [chr(c) for c in range(65,91)] + [chr(c) for c in range(97,123)] + list("!\"#$%&'()*+,-./:;<=>?@[\\]^_`{|}~") + list("€£¥¢°®©™éèêëáàâäãåíìîïóòôöõúùûüñçÉÈÁÀÓÖÜÑÇß·•–—‘’“”")
    return s
def trim(pack, out):
    b=pack+'/bundle/rec/'; m=onnx.load(b+'inference.onnx'); chars=json.load(open(b+'dictionary.json'))['characters']
    keys=['']+chars; pos={}
    for i,k in enumerate(keys): pos.setdefault(k,i)
    # full-width digits and look-alikes are left out on purpose: the softmax then has to choose among real receipt characters
    want=[0]+[pos[c] for c in charset() if c in pos]+[pos[' ']]
    g=m.graph; last=[n for n in g.node if n.op_type=='MatMul'][-1]; wname=last.input[1]
    ini={i.name:i for i in g.initializer}; W=numpy_helper.to_array(ini[wname])
    addn=[n for n in g.node if n.op_type=='Add' and last.output[0] in n.input][0]; bname=[x for x in addn.input if x!=last.output[0]][0]; B=numpy_helper.to_array(ini[bname])
    print('W',W.shape,'B',B.shape,'keys',len(keys),'kept',len(want),'missing',[c for c in charset() if c not in pos])
    W2=W[:,want]; B2=B[...,want]
    ini[wname].CopyFrom(numpy_helper.from_array(W2,wname)); ini[bname].CopyFrom(numpy_helper.from_array(B2,bname))
    d=g.output[0].type.tensor_type.shape.dim[-1]; d.ClearField('dim_param'); d.dim_value=len(want)
    del g.value_info[:]
    onnx.save(m,out); json.dump([keys[i] for i in want],open(out.replace('.onnx','.keys.json'),'w'),ensure_ascii=False)
if __name__=='__main__': trim(sys.argv[1],sys.argv[2])
