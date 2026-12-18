"""RAG-001 Phase 1: exact (brute-force) semantic ranking of the eval corpus with all-MiniLM-L6-v2.

Writes server/memory/ragEval/semantic-rankings.json: for every query, every corpus item ordered by
cosine similarity, plus model pins, chunk sizes and timings. No permission filtering here: the
TypeScript eval applies the same visibility as production before taking the top 5, which for exact
search is identical to filtering first. Runs on CPU, no network:

  python -I ops/rag/embed-bench.py <dir holding model.onnx and tokenizer.json>

Model: sentence-transformers/all-MiniLM-L6-v2 (Apache-2.0), fp32 ONNX export by Xenova, revision
751bff37182d3f1213fa05d7196b954e230abad9, model.onnx sha256 below. Needs onnxruntime, tokenizers, numpy.
"""
import hashlib, json, os, sys, time
import numpy as np
import onnxruntime as ort
from tokenizers import Tokenizer

MODEL_SHA256 = "759c3cd2b7fe7e93933ad23c4c9181b7396442a2ed746ec7c1d46192c469c46e"
TOKENIZER_SHA256 = "da0e79933b9ed51798a3ae27893d3c5fa4a201126cef75586296df9b4d2c62a0"
MAX_TOKENS = 256

d = sys.argv[1]
root = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..")
for name, want in (("model.onnx", MODEL_SHA256), ("tokenizer.json", TOKENIZER_SHA256)):
    got = hashlib.sha256(open(os.path.join(d, name), "rb").read()).hexdigest()
    if got != want:
        sys.exit(f"{name} sha256 {got} is not the pinned {want}")

corpus = json.load(open(os.path.join(root, "server/memory/ragEval/corpus.json")))["items"]
queries = json.load(open(os.path.join(root, "server/memory/ragEval/queries.json")))["queries"]

ort.set_default_logger_severity(3)
opts = ort.SessionOptions()
opts.intra_op_num_threads = 1  # what one capped worker slot would use
t0 = time.perf_counter()
sess = ort.InferenceSession(os.path.join(d, "model.onnx"), opts, providers=["CPUExecutionProvider"])
tok = Tokenizer.from_file(os.path.join(d, "tokenizer.json"))
tok.no_padding()
tok.no_truncation()
cold_ms = (time.perf_counter() - t0) * 1000
names = [i.name for i in sess.get_inputs()]


def embed(texts):
    enc = []
    for t in texts:
        e = tok.encode(t)
        enc.append((e.ids[:MAX_TOKENS], len(e.ids)))
    width = max(len(ids) for ids, _ in enc)
    ids = np.zeros((len(enc), width), dtype=np.int64)
    mask = np.zeros_like(ids)
    for r, (x, _) in enumerate(enc):
        ids[r, : len(x)] = x
        mask[r, : len(x)] = 1
    feeds = {"input_ids": ids, "attention_mask": mask}
    if "token_type_ids" in names:
        feeds["token_type_ids"] = np.zeros_like(ids)
    out = sess.run(None, feeds)[0]
    v = (out * mask[..., None]).sum(1) / mask.sum(1, keepdims=True)
    return v / np.linalg.norm(v, axis=1, keepdims=True), [n for _, n in enc]


texts = [f"{i['title']}\n{i['content']}" for i in corpus]
t0 = time.perf_counter()
docs = []
lengths = []
for s in range(0, len(texts), 16):  # bounded batches
    v, n = embed(texts[s : s + 16])
    docs.append(v)
    lengths += n
docs = np.vstack(docs)
index_ms = (time.perf_counter() - t0) * 1000

rankings, q_ms = {}, []
for q in queries:
    t0 = time.perf_counter()
    v, _ = embed([q["q"]])
    sims = docs @ v[0]
    q_ms.append((time.perf_counter() - t0) * 1000)
    order = np.argsort(-sims, kind="stable")
    rankings[q["id"]] = [[corpus[i]["id"], round(float(sims[i]), 4)] for i in order]

q_ms.sort()
out = {
    "model": "sentence-transformers/all-MiniLM-L6-v2",
    "export": "Xenova/all-MiniLM-L6-v2@751bff37182d3f1213fa05d7196b954e230abad9 onnx/model.onnx (fp32)",
    "modelSha256": MODEL_SHA256,
    "dimensions": int(docs.shape[1]),
    "maxTokens": MAX_TOKENS,
    "corpusSha256": hashlib.sha256(json.dumps([[i["id"], i["title"], i["content"]] for i in corpus], separators=(",", ":")).encode()).hexdigest(),
    "chunkTokens": {"max": max(lengths), "mean": round(sum(lengths) / len(lengths), 1), "overLimit": sum(1 for n in lengths if n > MAX_TOKENS)},
    "timing": {"note": "1 CPU thread on the build container (x86), not the Oracle A1 VM", "coldStartMs": round(cold_ms), "indexMs": round(index_ms), "items": len(corpus), "queryP50Ms": round(q_ms[len(q_ms) // 2], 1), "queryP95Ms": round(q_ms[int(len(q_ms) * 0.95) - 1], 1)},
    "rankings": rankings,
}
json.dump(out, open(os.path.join(root, "server/memory/ragEval/semantic-rankings.json"), "w"), separators=(",", ":"))
print(json.dumps({k: out[k] for k in ("dimensions", "chunkTokens", "timing", "corpusSha256")}))
