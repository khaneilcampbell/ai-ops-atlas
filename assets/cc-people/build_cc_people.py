"""Command Center NPCs: six generic base people for the roaming figures (Khaneil, 2026-11-30).

The raw meshes are Higgsfield sam_3_3d outputs (textured GLBs, about 6k triangles, 1 m tall), lifted from z_image
photos of fictional people (SOURCES.json lists every job). They are not in the repository (about 1.4 MB each); keep
them in --src (default ~/Documents/Atlas/Command Center/npc-sources/person<N>.glb). This script makes the shipped
models from them, in public/models/cc-people/:

  - joins and cleans each mesh, scales it to its plan.json height, puts its origin on the floor between its feet and
    turns it to face -z (the pipeline's convention);
  - decimates it to plan.json "triangles";
  - samples its texture into vertex colours at every corner (the app's CSP blocks a GLB's embedded images), then drops
    the texture: one material slot, "npc";
  - exports and quantizes it with the shared kit, and writes build.json.

Run: /Applications/Blender.app/Contents/MacOS/Blender --background --python assets/cc-people/build_cc_people.py [-- --src <dir>]
"""
import json, math, os, sys
import bpy
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
sys.path.insert(0, os.path.join(ROOT, "assets", "realism-kit"))
import kit
from kit import opt

OUT = os.path.abspath(opt("--out", os.path.join(ROOT, "public", "models", "cc-people")))
SRC = os.path.expanduser(opt("--src", "~/Documents/Atlas/Command Center/npc-sources"))
PLAN = json.load(open(os.path.join(HERE, "plan.json")))

def npc_material():
    m = bpy.data.materials.get("npc")
    if m: return m
    m = bpy.data.materials.new("npc"); m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]; b.inputs["Roughness"].default_value = 0.75
    return m

def sample(img):
    w, h = img.size; px = img.pixels[:]
    def at(u, v):
        x = min(w - 1, max(0, int((u % 1.0) * w))); y = min(h - 1, max(0, int((v % 1.0) * h)))
        i = (y * w + x) * 4
        return px[i], px[i + 1], px[i + 2]
    return at

def person(p):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=os.path.join(SRC, f"person{p['source']}.glb"))
    new = [o for o in bpy.data.objects if o not in before]
    meshes = [o for o in new if o.type == "MESH"]
    for o in new:
        if o.type != "MESH": bpy.data.objects.remove(o)
    bpy.ops.object.select_all(action="DESELECT")
    for o in meshes: o.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    bpy.ops.object.parent_clear(type="CLEAR_KEEP_TRANSFORM")
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    if len(meshes) > 1: bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active; ob.name = p["id"]; me = ob.data; me.name = p["id"]
    # Height, feet on the floor at the origin, and the face toward -z in the app (+y here; sam_3_3d faces -y).
    zs = [v.co.z for v in me.vertices]; s = p["height"] / (max(zs) - min(zs))
    xs = [v.co.x for v in me.vertices]; ys = [v.co.y for v in me.vertices]
    cx, cy, z0 = (min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2, min(zs)
    for v in me.vertices:
        x, y, z = (v.co.x - cx) * s, (v.co.y - cy) * s, (v.co.z - z0) * s
        v.co.x, v.co.y, v.co.z = -x, -y, z
    # Decimate, keeping the UVs so the colours can be sampled after.
    tris = sum(len(f.vertices) - 2 for f in me.polygons)
    mod = ob.modifiers.new("decimate", "DECIMATE"); mod.ratio = min(1.0, PLAN["triangles"] / tris)
    bpy.ops.object.modifier_apply(modifier=mod.name)
    # Texture -> corner colours, then one plain material.
    img = next((n.image for m in me.materials if m and m.use_nodes for n in m.node_tree.nodes if n.type == "TEX_IMAGE" and n.image), None)
    col = me.color_attributes.new("Col", "BYTE_COLOR", "CORNER"); me.color_attributes.active_color = col
    uv = me.uv_layers.active
    if img and uv:
        at = sample(img)
        for li, loop in enumerate(me.loops):
            r, g, b = at(*uv.data[li].uv); col.data[li].color_srgb = (r, g, b, 1)   # the texture is sRGB
    else:
        for c in col.data: c.color = (0.6, 0.6, 0.6, 1)
    me.materials.clear(); me.materials.append(npc_material())
    for f in me.polygons: f.use_smooth = True
    return ob

if __name__ == "__main__":
    kit.reset()
    built = {p["id"]: person(p) for p in PLAN["people"]}
    for img in list(bpy.data.images): bpy.data.images.remove(img)
    kit.export_all(built, HERE, OUT, "cc-people.blend", ["plan.json", "build_cc_people.py", "SOURCES.json", "../realism-kit/kit.py", "../realism-kit/quantize_glb.py"], "NPC")
