"""Quantize a GLB's vertex data in place (KHR_mesh_quantization), with no decoder needed at run time.

Positions become 16-bit integers normalised to the mesh's bounds (the node carries the bounds as its translation and
scale), normals 8-bit, UVs 16-bit, colours 8-bit and indices 16-bit where they fit. three.js's GLTFLoader reads all of
these natively; nothing here needs WebAssembly, workers or blob: URLs, so it stays inside the app's Content Security
Policy (Draco and Meshopt both need a WebAssembly or worker decoder). Typical saving: about half the file and GPU memory.

  python assets/strategy-center/quantize_glb.py file.glb [...]
"""
import json, struct, sys
import numpy as np

FLOAT, BYTE, UBYTE, SHORT, USHORT, UINT = 5126, 5120, 5121, 5122, 5123, 5125
NP = {FLOAT: np.float32, BYTE: np.int8, UBYTE: np.uint8, SHORT: np.int16, USHORT: np.uint16, UINT: np.uint32}
NCOMP = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}
EXT = "KHR_mesh_quantization"

def read_glb(path):
    data = open(path, "rb").read()
    magic, ver, length = struct.unpack_from("<III", data, 0)
    assert magic == 0x46546C67 and ver == 2, "not a glTF 2 binary"
    off, doc, binc = 12, None, b""
    while off < length:
        clen, ctype = struct.unpack_from("<II", data, off); chunk = data[off + 8: off + 8 + clen]
        if ctype == 0x4E4F534A: doc = json.loads(chunk)
        elif ctype == 0x004E4942: binc = chunk
        off += 8 + clen
    return doc, binc

def accessor_array(doc, binc, i):
    a = doc["accessors"][i]; bv = doc["bufferViews"][a["bufferView"]]
    dt = np.dtype(NP[a["componentType"]]); n = NCOMP[a["type"]]
    start = bv.get("byteOffset", 0) + a.get("byteOffset", 0); stride = bv.get("byteStride", dt.itemsize * n)
    raw = np.frombuffer(binc, dtype=np.uint8, count=stride * (a["count"] - 1) + dt.itemsize * n, offset=start)
    out = np.lib.stride_tricks.as_strided(raw, shape=(a["count"], dt.itemsize * n), strides=(stride, 1)).copy()
    arr = out.view(dt).reshape(a["count"], n).astype(np.float64)
    if a.get("normalized"):
        arr = np.maximum(arr / np.iinfo(dt).max, -1.0) if dt.kind in "iu" else arr
    return arr

def quantize(path):
    doc, binc = read_glb(path)
    if EXT in doc.get("extensionsUsed", []): return
    chunks, views, accessors = [], [], []
    def add(arr, ctype, atype, normalized=False, target=34962, with_minmax=False):
        n = NCOMP[atype]; dt = np.dtype(NP[ctype]); elem = dt.itemsize * n
        stride = (elem + 3) // 4 * 4 if target == 34962 else elem
        rows = np.zeros((len(arr), stride), np.uint8); rows[:, :elem] = arr.astype(dt).reshape(len(arr), n).view(np.uint8).reshape(len(arr), elem)
        blob = rows.tobytes(); off = sum(len(c) for c in chunks)
        chunks.append(blob + b"\0" * (-len(blob) % 4))
        v = {"buffer": 0, "byteOffset": off, "byteLength": len(blob), "target": target}
        if target == 34962 and stride != elem or (target == 34962 and n > 1): v["byteStride"] = stride
        views.append(v)
        acc = {"bufferView": len(views) - 1, "componentType": ctype, "count": len(arr), "type": atype}
        if normalized: acc["normalized"] = True
        if with_minmax:
            q = arr.astype(dt).reshape(len(arr), n); acc["min"] = q.min(0).tolist(); acc["max"] = q.max(0).tolist()
        accessors.append(acc); return len(accessors) - 1
    for mi, mesh in enumerate(doc["meshes"]):
        pos = [accessor_array(doc, binc, p["attributes"]["POSITION"]) for p in mesh["primitives"]]
        lo = np.min([p.min(0) for p in pos], 0); hi = np.max([p.max(0) for p in pos], 0)
        centre, half = (lo + hi) / 2, np.maximum((hi - lo) / 2, 1e-6)
        k = float(half.max())   # one scale for all axes keeps normals right without renormalising
        for node in doc["nodes"]:
            if node.get("mesh") == mi:
                assert not any(x in node for x in ("matrix", "rotation", "scale")) and not node.get("translation"), "mesh node must have no transform"
                node["translation"] = centre.tolist(); node["scale"] = [k, k, k]
        for prim, p in zip(mesh["primitives"], pos):
            at = prim["attributes"]; new = {}
            new["POSITION"] = add(np.round((p - centre) / k * 32767), SHORT, "VEC3", True, with_minmax=True)
            if "NORMAL" in at:
                nrm = accessor_array(doc, binc, at["NORMAL"]); new["NORMAL"] = add(np.round(np.clip(nrm, -1, 1) * 127), BYTE, "VEC3", True)
            for key in [x for x in at if x.startswith("TEXCOORD_")]:
                uv = accessor_array(doc, binc, at[key]); assert uv.min() >= 0 and uv.max() <= 1, f"{key} outside 0..1"
                new[key] = add(np.round(uv * 65535), USHORT, "VEC2", True)
            for key in [x for x in at if x.startswith("COLOR_")]:
                c = accessor_array(doc, binc, at[key])
                if c.shape[1] == 3: c = np.hstack([c, np.ones((len(c), 1))])
                new[key] = add(np.round(np.clip(c, 0, 1) * 255), UBYTE, "VEC4", True)
            prim["attributes"] = new
            if "indices" in prim:
                ix = accessor_array(doc, binc, prim["indices"]).ravel()
                prim["indices"] = add(ix, USHORT if ix.max() < 65535 else UINT, "SCALAR", target=34963)
    body = b"".join(chunks)
    doc["accessors"], doc["bufferViews"], doc["buffers"] = accessors, views, [{"byteLength": len(body)}]
    doc.setdefault("extensionsUsed", []).append(EXT); doc.setdefault("extensionsRequired", []).append(EXT)
    js = json.dumps(doc, separators=(",", ":")).encode(); js += b" " * (-len(js) % 4)
    out = struct.pack("<III", 0x46546C67, 2, 12 + 8 + len(js) + 8 + len(body)) + struct.pack("<II", len(js), 0x4E4F534A) + js + struct.pack("<II", len(body), 0x004E4942) + body
    open(path, "wb").write(out)

if __name__ == "__main__":
    for f in sys.argv[1:]: quantize(f)
