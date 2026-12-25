"""Fit local, advisory prediction heads on a frozen int8 multilingual encoder."""
import json, re, unicodedata
from collections import Counter
import numpy as np
import onnxruntime as ort
import torch
from torch import nn
from tokenizers import Tokenizer
from examples import ROOT, examples

torch.manual_seed(41)
torch.set_num_threads(2)
cues = json.loads((ROOT.parents[1]/"ml/cues.json").read_text(encoding="utf-8"))
encoder = ROOT / "encoder"
tokenizer = Tokenizer.from_file(str(encoder / "tokenizer.json"))
opts = ort.SessionOptions()
opts.intra_op_num_threads = 3
session = ort.InferenceSession(str(encoder / "model_quantized.onnx"),opts,providers=["CPUExecutionProvider"])
rows = []
seen = set()
for split, text, intent, state, slots, source in examples():
    text = " ".join(unicodedata.normalize("NFC", text).split())
    key = text.casefold()
    if not text or key in seen:
        continue
    seen.add(key)
    enc = tokenizer.encode(text)
    if len(enc.ids)>64:
        continue
    labels = ["O"]*len(enc.ids)
    for field, value in slots.items():
        if field=="direction":
            continue
        match = re.search(r"(?<!\w)" + re.escape(value) + r"(?!\w)", text, re.I)
        if not match:
            continue
        first = True
        for j,(a,b) in enumerate(enc.offsets):
            if a<match.end() and b>match.start():
                labels[j] = ("B-" if first else "I-")+field
                first=False
    features = [float(bool(re.search(pattern, text, re.I))) for pattern in cues]
    rows.append((split,enc.ids,intent,state,labels,source,features))
print(Counter((r[0],r[5]) for r in rows),flush=True)
# Length-sorted batches reduce padding. Pool only real tokens.
rows.sort(key=lambda r:len(r[1]))
vectors, tokens = [], []
for start in range(0,len(rows),24):
    batch = rows[start:start+24]
    width = len(batch[-1][1])
    ids = np.array([r[1]+[1]*(width-len(r[1])) for r in batch],dtype=np.int64)
    mask = (ids!=1).astype(np.int64)
    hidden = session.run(None,dict(input_ids=ids, attention_mask=mask,token_type_ids=np.zeros_like(ids)))[0]
    for x, r in zip(hidden,batch):
        actual=x[:len(r[1])]
        pooled = actual.mean(0)
        vectors.append(np.concatenate([pooled / max(np.linalg.norm(pooled),1e-8),
                                       np.asarray(r[6],np.float32)*0.45]))
        tokens.extend(actual[1:-1])
    if start%600==0: print("encoded",start+len(batch),flush=True)

def fit(x, labels, split, source, name):
    classes = sorted(set(labels))
    y = torch.tensor([classes.index(s) for s in labels])
    x = nn.functional.normalize(torch.from_numpy(np.asarray(x)),dim=1)
    train,dev,test = (torch.tensor([s==part for s in split]) for part in ("train","validation","test"))
    xt,yt = x[train],y[train]
    weight = (torch.bincount(yt,minlength=len(classes)).float()+1).rsqrt()
    model = nn.Linear(x.shape[1],len(classes))
    opt = torch.optim.AdamW(model.parameters(),lr=.055)
    best, best_loss = None, float("inf")
    for epoch in range(70):
        opt.zero_grad()
        loss = nn.functional.cross_entropy(model(xt),yt,weight=weight)
        loss.backward()
        opt.step()
        with torch.no_grad():
            dev_loss = nn.functional.cross_entropy(model(x[dev]),y[dev]).item()
            if dev_loss<best_loss:
                best_loss=dev_loss
                best={k:v.detach().clone() for k,v in model.state_dict().items()}
    model.load_state_dict(best)
    logits=model(x).detach()
    temp=min([.6,.8,1.,1.2,1.5,2.,3.],key=lambda t:nn.functional.cross_entropy(logits[dev]/t,y[dev]).item())
    pred = logits.argmax(1)
    report = {}
    for group in ("all","en","cs","jiwa"):
        use = test if group=="all" else test & torch.tensor([s==group for s in source])
        real, guess = y[use],pred[use]
        f1 = []
        for i,label in enumerate(classes):
            if label=="O" or not (real==i).any(): continue
            f1.append(float(2*((real==i)&(guess==i)).sum()/((real==i).sum()+(guess==i).sum())))
        report[group]=dict(n=len(real),accuracy=round(float((real==guess).float().mean()),4),macro_f1=round(sum(f1)/len(f1),4) if f1 else None)
    print(name,report,flush=True)
    return {"classes":classes, "weight":(best["weight"]/temp).tolist(),"bias":(best["bias"]/temp).tolist()},report

split,_,intent,state,bio,source,_ = zip(*rows)
heads, metrics = {"cues":cues},{}
for name,target in [("intent",intent),("state",state)]:
    heads[name],metrics[name]=fit(vectors,target,split,source,name)
heads["slots"],metrics["slots"]=fit(tokens,[l for r in bio for l in r[1:-1]],
    [s for s,r in zip(split,bio) for _ in r[1:-1]],
    [s for s,r in zip(source,bio) for _ in r[1:-1]],"slots")
out=ROOT/"heads.json"
out.with_suffix(".tmp").write_text(json.dumps(heads,separators=(",",":")),encoding="utf-8")
out.with_suffix(".tmp").replace(out)
metrics["examples"]=dict(Counter(split))
(ROOT/"metrics.json").write_text(json.dumps(metrics,indent=2),encoding="utf-8")
print("Token check:",tokenizer.encode("Riya ko email bhejo").ids)
