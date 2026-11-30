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
  - rigs it with a scripted humanoid rig (joints by body proportion, weights by position) and bakes two stride poses
    as shape keys, the walk cycle the app plays (see walk_keys);
  - exports it with its morph targets and writes build.json.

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
    walk_keys(ob, p["height"])
    return ob

# ---- Walk cycle as two shape keys (Khaneil, 2026-11-30: "improve npc walking abilities") ----
# A scripted humanoid rig: joints placed by standard body proportions of the figure's own height, every vertex weighted
# to a leg (upper and lower), an arm, or the body by where it sits, then posed and stored as a shape key (glTF morph
# target). Two keys, each a full stride: "stride_l" (left leg forward, right leg back with the knee bent, arms swinging
# the other way) and "stride_r" (the mirror); "sit", seated at a desk with the hands forward on it; and the
# Interaction Engine's action poses (phase 4): "relax" (seated, leaning back), "browse" (reaching up to a shelf) and
# "coffee" (holding a cup). The app blends standing -> stride_l -> standing -> stride_r on each
# figure's own phase, which plays on the instanced mesh it already draws: no extra draw, no rigging service.
WALK = PLAN["walk"]

def smooth(e0, e1, x):
    t = max(0.0, min(1.0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t)

def walk_keys(ob, H):
    from mathutils import Matrix, Vector
    me = ob.data; J = WALK["joints"]
    hip_z, knee_z, sh_z, el_z = J["hip"] * H, J["knee"] * H, J["shoulder"] * H, J["elbow"] * H
    hip_x, sh_x, arm_x0, arm_x1 = J["hipX"] * H, J["shoulderX"] * H, J["armInner"] * H, J["armOuter"] * H
    base = [v.co.copy() for v in me.vertices]
    def weights(c):
        side = 1 if c.x > 0 else -1
        leg = smooth(hip_z + .03 * H, hip_z - .04 * H, c.z)
        low = smooth(knee_z + .03 * H, knee_z - .03 * H, c.z)
        arm = smooth(arm_x0, arm_x1, abs(c.x)) * smooth(.36 * H, .42 * H, c.z) * smooth(sh_z + .03 * H, sh_z - .02 * H, c.z)
        fore = smooth(el_z + .02 * H, el_z - .03 * H, c.z)
        # Between the legs, near the crotch, both sides share the swing so the trousers don't tear.
        split = smooth(0, .03 * H, abs(c.x))
        return side, leg * split, low, arm, fore
    rot = lambda a: Matrix.Rotation(math.radians(a), 3, "X")
    def pose(fwd_side):
        out = []
        for c in base:
            side, leg, low, arm, fore = weights(c)
            q = c.copy()
            if leg > 0:
                ahead = side == fwd_side
                th = WALK["thigh"] if ahead else -WALK["thighBack"]
                hip = Vector((side * hip_x, 0, hip_z)); q = hip + rot(th * leg) @ (q - hip)
                if not ahead and low > 0:                   # the back leg's knee bends, its foot lifts behind
                    knee = hip + rot(th * leg) @ (Vector((c.x, 0, knee_z)) - hip)
                    q = knee + rot(-WALK["knee"] * low * leg) @ (q - knee)
            if arm > 0:
                a = (WALK["arm"] if side != fwd_side else -WALK["arm"]) * arm   # arms swing against the legs
                sh = Vector((side * sh_x, 0, sh_z)); q = sh + rot(a) @ (q - sh)
                if fore > 0 and side != fwd_side:
                    el = sh + rot(a) @ (Vector((c.x, 0, el_z)) - sh); q = el + rot(WALK["elbow"] * fore * arm) @ (q - el)
            out.append(q)
        return out
    def seated():
        """Sitting at a desk: pelvis down to seat height, thighs forward and level, shins hanging, upper arms forward
        and forearms reaching to the desk top. The origin stays on the floor between where the feet now rest."""
        S = WALK["sit"]; drop = hip_z - S["seat"] * H
        out = []
        for c in base:
            side, leg, low, arm, fore = weights(c)
            q = c.copy()
            if leg > 0:
                hip = Vector((side * hip_x, 0, hip_z))
                q = hip + rot(90 * leg) @ (q - hip)                       # thigh level, knee forward
                if low > 0:
                    knee = hip + rot(90 * leg) @ (Vector((c.x, 0, knee_z)) - hip)
                    q = knee + rot(-90 * low * leg) @ (q - knee)        # shin hangs straight down
            if arm > 0:
                sh = Vector((side * sh_x, 0, sh_z)); q = sh + rot(S["arm"] * arm) @ (q - sh)
                if fore > 0:
                    el = sh + rot(S["arm"] * arm) @ (Vector((c.x, 0, el_z)) - sh); q = el + rot(S["forearm"] * fore * arm) @ (q - el)
            q.z -= drop                                                  # the whole figure sits down by the same amount
            out.append(q)
        return out
    ob.shape_key_add(name="Basis", from_mix=False)
    for name, side in (("stride_l", 1), ("stride_r", -1)):
        k = ob.shape_key_add(name=name, from_mix=False)
        for i, q in enumerate(pose(side)): k.data[i].co = q
    k = ob.shape_key_add(name="sit", from_mix=False)
    sat = seated()
    for i, q in enumerate(sat): k.data[i].co = q
    # Phase 4 poses (Interaction Engine actions), each a whole pose, not a change on top of another:
    P = WALK["poses"]
    def relax():
        """Seated and leaning back (Relax): the upper body tips back about the hips, the arms rest lower."""
        S = WALK["sit"]; drop = hip_z - S["seat"] * H; pivot = Vector((0, 0, hip_z - drop))
        out = []
        for c, q in zip(base, sat):
            side, leg, low, arm, fore = weights(c)
            q = q.copy()
            if c.z > hip_z - .02 * H:                                   # torso, head and arms lean back
                up = smooth(hip_z - .02 * H, hip_z + .06 * H, c.z)
                q = pivot + rot(-P["relaxLean"] * up) @ (q - pivot)
            out.append(q)
        return out
    def reach(right_up, fore_up, name):
        """Standing, the right arm raised (browse: up to a shelf; coffee: forearm up holding a cup)."""
        out = []
        for c in base:
            side, leg, low, arm, fore = weights(c)
            q = c.copy()
            if arm > 0 and side > 0:
                sh = Vector((side * sh_x, 0, sh_z)); q = sh + rot(right_up * arm) @ (q - sh)
                if fore > 0:
                    el = sh + rot(right_up * arm) @ (Vector((c.x, 0, el_z)) - sh); q = el + rot(fore_up * fore * arm) @ (q - el)
            out.append(q)
        return out
    for name, pts in (("relax", relax()), ("browse", reach(P["browseArm"], P["browseForearm"], "browse")), ("coffee", reach(P["coffeeArm"], P["coffeeForearm"], "coffee"))):
        k = ob.shape_key_add(name=name, from_mix=False)
        for i, q in enumerate(pts): k.data[i].co = q

def export_people(built):
    """Export with the morph targets (positions only) and without quantization: quantize_glb.py doesn't carry morph
    targets, and these models are small. build.json in the same form as the other sets."""
    os.makedirs(OUT, exist_ok=True); report = {}
    for name, ob in built.items():
        path = os.path.join(OUT, f"{name}.glb")
        bpy.ops.object.select_all(action="DESELECT"); ob.select_set(True); bpy.context.view_layer.objects.active = ob
        bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", use_selection=True, export_apply=False, export_yup=True,
                                  export_cameras=False, export_lights=False, export_animations=False, export_texcoords=False,
                                  export_normals=True, export_vertex_color="ACTIVE", export_image_format="NONE", export_materials="EXPORT",
                                  export_morph=True, export_morph_normal=False)
        tris = sum(len(pg.vertices) - 2 for pg in ob.data.polygons)
        report[name] = {"triangles": tris, "bytes": os.path.getsize(path), "materials": [m.name for m in ob.data.materials],
                        "morphTargets": [k.name for k in ob.data.shape_keys.key_blocks[1:]]}
        print(f"NPC {name} triangles={tris} bytes={os.path.getsize(path)}")
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(HERE, "cc-people.blend"))
    import hashlib
    inputs = ["plan.json", "build_cc_people.py", "SOURCES.json", "../realism-kit/kit.py"]
    sha = lambda f: hashlib.sha256(open(os.path.join(HERE, f), "rb").read().replace(b"\r\n", b"\n")).hexdigest()
    json.dump({"inputs": {f: sha(f) for f in inputs}, "assets": report}, open(os.path.join(HERE, "build.json"), "w"), indent=1, sort_keys=True)

if __name__ == "__main__":
    kit.reset()
    built = {p["id"]: person(p) for p in PLAN["people"]}
    for img in list(bpy.data.images): bpy.data.images.remove(img)
    export_people(built)
