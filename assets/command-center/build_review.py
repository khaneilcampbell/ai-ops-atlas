"""Atlas Command Center review scene (Khaneil, 2026-11-30: use Blender to bring the Command Center to the Strategy
Center's look).

Builds a .blend of the whole building from the app's own data and models, for reviewing it in Blender: every floor's
plate (with the atrium cut out), the furnished rooms' stone floors, the cutaway's kit architecture (walnut partitions,
outer glazing, atrium glass fronts, bronze doors), every piece of furniture, and a camera per floor. It is a review
file, never a source: nothing in it ships. The app's GLBs come from the asset scripts; edits belong there.

Inputs:
  the scene data: ATLAS_REVIEW_OUT=<json> npx vitest run src/realism/reviewScene.test.ts
  the GLBs in public/models/<dir>/ and the CC0 photo textures in assets/textures-src/<slot>/

Run:
  /Applications/Blender.app/Contents/MacOS/Blender --background --python assets/command-center/build_review.py -- \
      --scene <json> --out <file.blend>
Storeys are drawn 4.5 m apart (the cutaway stretches them for its camera); everything else is the app's metres.
"""
import json, math, os, sys
import bpy, bmesh

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
sys.path.insert(0, os.path.join(ROOT, "assets", "realism-kit"))
import kit
from kit import opt

SCENE = json.load(open(opt("--scene", os.path.expanduser("~/Documents/Atlas/Command Center/review-scene.json"))))
OUT = opt("--out", os.path.expanduser("~/Documents/Atlas/Command Center/command-center-review.blend"))
STOREY = 4.5
FLOOR_Y = {0: -STOREY, 1: 0.0, 2: STOREY, 3: 2 * STOREY}
TEX = os.path.join(ROOT, "assets", "textures-src")

def bl(x, y, z):
    """Floor metres (x, height, z), +y up, to Blender (x, -z, height)."""
    return (x, -z, y)

# ---- Materials: the kit's slots, with the CC0 photo textures where the app binds them ----
PHOTO = {"walnut": "walnut", "walnut_dark": "walnut", "stone_floor": "stone_floor", "limestone": "limestone",
         "leather": "leather", "leather_cognac": "leather", "fabric": "fabric", "acoustic": "fabric", "felt": "fabric",
         "bronze": "brushed_metal", "graphite": "brushed_metal", "chrome": "brushed_metal"}
TINT = {"walnut_dark": (0.6, 0.55, 0.5), "acoustic": (0.15, 0.17, 0.16), "felt": (0.18, 0.28, 0.22), "fabric": (0.35, 0.37, 0.38),
        "leather": (0.35, 0.33, 0.31), "graphite": (0.16, 0.17, 0.18), "bronze": (0.62, 0.47, 0.28)}

def tex_file(slot, role):
    d = os.path.join(TEX, slot)
    if not os.path.isdir(d): return None
    for f in sorted(os.listdir(d)):
        if f.endswith(f"_{role}_1k.jpg"): return os.path.join(d, f)
    return None

def review_material(name):
    m = bpy.data.materials.get("review_" + name)
    if m: return m
    col, rough, metal = kit.MATS.get(name, ("#888888", 0.6, 0.0))
    m = bpy.data.materials.new("review_" + name); m.use_nodes = True
    nt = m.node_tree; b = nt.nodes["Principled BSDF"]
    b.inputs["Roughness"].default_value = rough; b.inputs["Metallic"].default_value = metal
    base = (*[c ** 2.2 for c in kit.hex_rgb(col)], 1)
    b.inputs["Base Color"].default_value = base
    slot = PHOTO.get(name)
    if slot:
        coord = nt.nodes.new("ShaderNodeTexCoord"); mapping = nt.nodes.new("ShaderNodeMapping")
        mapping.inputs["Scale"].default_value = (0.5, 0.5, 0.5)   # one texture tile per 2 m, as the app's 32 m UV / 16 repeats
        nt.links.new(coord.outputs["Object"], mapping.inputs["Vector"])
        def img(role, colour):
            f = tex_file(slot, role)
            if not f: return None
            n = nt.nodes.new("ShaderNodeTexImage"); n.image = bpy.data.images.load(f, check_existing=True)
            n.image.colorspace_settings.name = "sRGB" if colour else "Non-Color"; n.projection = "BOX"; n.projection_blend = 0.25
            nt.links.new(mapping.outputs["Vector"], n.inputs["Vector"]); return n
        c = img("color", True)
        if c:
            if name in TINT:
                mix = nt.nodes.new("ShaderNodeMix"); mix.data_type = "RGBA"; mix.blend_type = "MULTIPLY"; mix.inputs["Factor"].default_value = 1.0
                mix.inputs["B"].default_value = (*TINT[name], 1)
                nt.links.new(c.outputs["Color"], mix.inputs["A"]); nt.links.new(mix.outputs["Result"], b.inputs["Base Color"])
            else:
                nt.links.new(c.outputs["Color"], b.inputs["Base Color"])
        r = img("roughness", False)
        if r and name not in ("bronze", "graphite", "chrome"): nt.links.new(r.outputs["Color"], b.inputs["Roughness"])
        nmap = img("normal_gl", False)
        if nmap:
            nn = nt.nodes.new("ShaderNodeNormalMap"); nn.inputs["Strength"].default_value = 0.6
            nt.links.new(nmap.outputs["Color"], nn.inputs["Color"]); nt.links.new(nn.outputs["Normal"], b.inputs["Normal"])
    if name == "glass":
        b.inputs["Base Color"].default_value = (0.75, 0.83, 0.8, 1); b.inputs["Roughness"].default_value = 0.03
        b.inputs["Transmission Weight"].default_value = 1.0; b.inputs["Alpha"].default_value = 0.35
        m.surface_render_method = "BLENDED"
    if name in ("led", "cove"):
        b.inputs["Emission Color"].default_value = (1.0, 0.86, 0.68, 1); b.inputs["Emission Strength"].default_value = 6.0
    return m

# ---- Models: each GLB imported once, joined, and shared by every placement ----
_meshes = {}
def model(dir_, name):
    key = (dir_, name)
    if key in _meshes: return _meshes[key]
    path = os.path.join(ROOT, "public", "models", dir_, f"{name}.glb")
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    new = [o for o in bpy.data.objects if o not in before and o.type == "MESH"]
    for o in [o for o in bpy.data.objects if o not in before and o.type != "MESH"]: bpy.data.objects.remove(o)
    bpy.ops.object.select_all(action="DESELECT")
    for o in new: o.select_set(True)
    bpy.context.view_layer.objects.active = new[0]
    bpy.ops.object.parent_clear(type="CLEAR_KEEP_TRANSFORM")
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    if len(new) > 1: bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active
    me = ob.data; me.name = f"{dir_}/{name}"
    for i, mat in enumerate(me.materials):
        if mat: me.materials[i] = review_material(mat.name.split(".")[0])
    bpy.data.objects.remove(ob)
    _meshes[key] = me
    return me

def collection(name, parent=None):
    c = bpy.data.collections.new(name); (parent or bpy.context.scene.collection).children.link(c); return c

def flat(name, poly, y, mat, coll, thick=0.0, holes=()):
    """A flat polygon (floor metres) at height y, facing up, with `holes` (the atrium) left open."""
    from mathutils import Vector
    from mathutils.geometry import tessellate_polygon
    loops = [poly, *holes]
    pts = [bl(x, y, z) for loop in loops for x, z in loop]
    tris = tessellate_polygon([[Vector(bl(x, y, z)) for x, z in loop] for loop in loops])
    me = bpy.data.meshes.new(name); bm = bmesh.new()
    vs = [bm.verts.new(p) for p in pts]
    for t in tris:
        try: f = bm.faces.new([vs[i] for i in t])
        except ValueError: continue
        f.normal_update()
        if f.normal.z < 0: f.normal_flip()
    if thick: bmesh.ops.solidify(bm, geom=bm.faces[:], thickness=thick)
    bm.to_mesh(me); bm.free()
    me.materials.append(mat)
    ob = bpy.data.objects.new(name, me); coll.objects.link(ob)
    return ob

def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    kit.MATS.setdefault("glass", ("#c4d4cd", 0.04, 0.0))
    scn = bpy.context.scene; scn.unit_settings.system = "METRIC"
    scn.render.engine = "BLENDER_EEVEE" if "BLENDER_EEVEE" in [e.identifier for e in bpy.types.RenderSettings.bl_rna.properties["engine"].enum_items] else "BLENDER_EEVEE_NEXT"
    world = bpy.data.worlds.new("Atlas sky"); scn.world = world; world.use_nodes = True
    world.node_tree.nodes["Background"].inputs["Color"].default_value = (0.62, 0.7, 0.72, 1)
    world.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.7
    # Warm key (about 3000 K) and a cool fill, as the brief asks.
    key = bpy.data.objects.new("Key 3000K", bpy.data.lights.new("Key 3000K", "SUN")); scn.collection.objects.link(key)
    key.data.color = (1.0, 0.76, 0.52); key.data.energy = 3.2; key.rotation_euler = (math.radians(50), 0, math.radians(35))
    fill = bpy.data.objects.new("Fill cool", bpy.data.lights.new("Fill cool", "SUN")); scn.collection.objects.link(fill)
    fill.data.color = (0.72, 0.84, 1.0); fill.data.energy = 0.9; fill.rotation_euler = (math.radians(60), 0, math.radians(-140))

    plate_mat = review_material("limestone"); room_mat = review_material("stone_floor"); other_mat = review_material("plaster")
    atrium = SCENE["atrium"]; counts = {}
    for f in SCENE["floors"]:
        y = FLOOR_Y[f["floor"]]; coll = collection(f"{f['floor']} {f['label']}")
        flat(f"{f['label']} plate", f["plate"], y - 0.25, plate_mat, coll, thick=0.25, holes=[atrium] if f["floor"] >= 1 else [])
        for i, r in enumerate(f["rooms"]): flat(f"{f['label']} room floor {i}", r, y + 0.02, room_mat, coll)
        for r in f["otherRooms"]: flat(f"{f['label']} {r['name']} (not yet restyled)", r["poly"], y + 0.01, other_mat, coll)
        if f["glass"]:
            # The building's glass line as a thin transparent wall, so the floor reads as the building.
            me = bpy.data.meshes.new(f"{f['label']} glass"); bm = bmesh.new(); g = f["glass"]
            lo = [bm.verts.new(bl(x, y, z)) for x, z in g]; hi = [bm.verts.new(bl(x, y + STOREY - 0.3, z)) for x, z in g]
            for i in range(len(g)): bm.faces.new((lo[i], lo[(i + 1) % len(g)], hi[(i + 1) % len(g)], hi[i]))
            bm.to_mesh(me); bm.free(); me.materials.append(review_material("glass"))
            ob = bpy.data.objects.new(me.name, me); coll.objects.link(ob)
        for p in f["placements"]:
            me = model(p["dir"], p["name"])
            ob = bpy.data.objects.new(f"{p['name']}", me); coll.objects.link(ob)
            ob.location = bl(p["p"][0], y + p["p"][1], p["p"][2]); ob.rotation_euler = (0, 0, p["yaw"])
            if p.get("s"): ob.scale = (p["s"][0], p["s"][2], p["s"][1])
            counts[p["name"]] = counts.get(p["name"], 0) + 1
        # The Interaction Engine's anchors (where each object is used; a small cone where people step in), in their own
        # collection so they can be hidden.
        if f.get("anchors"):
            ac = collection(f"{f['label']} · interaction anchors", coll)
            for a in f["anchors"]:
                e = bpy.data.objects.new(a["id"].split(":")[1], None); ac.objects.link(e)
                e.empty_display_type = "SPHERE"; e.empty_display_size = .12; e.location = bl(a["at"][0], y + .5, a["at"][1])
                m = bpy.data.objects.new(a["id"].split(":")[1] + " approach", None); ac.objects.link(m)
                m.empty_display_type = "CONE"; m.empty_display_size = .15; m.location = bl(a["approach"][0], y + .05, a["approach"][1])
        # A camera per floor, looking down across it from the south-east, as the cutaway does.
        cx = sum(x for x, _ in f["plate"]) / len(f["plate"]); cz = sum(z for _, z in f["plate"]) / len(f["plate"])
        cam = bpy.data.objects.new(f"Camera · {f['label']}", bpy.data.cameras.new(f"Camera · {f['label']}"))
        coll.objects.link(cam); cam.data.lens = 22
        cam.location = bl(cx - 30, y + 48, cz + 52)
        d = [cx - cam.location[0], -cz - cam.location[1], y - cam.location[2]]
        cam.rotation_euler = (math.atan2(math.hypot(d[0], d[1]), -d[2]), 0, math.atan2(d[1], d[0]) - math.pi / 2)
        if f["floor"] == 3: scn.camera = cam
    scn.render.resolution_x, scn.render.resolution_y = 1920, 1080
    # Open on Floor 2 alone (the Strategy Center's floor); the other floors are a click away in the outliner.
    for lc in bpy.context.view_layer.layer_collection.children: lc.hide_viewport = not lc.name.startswith("3 ")
    print("REVIEW", json.dumps(counts, sort_keys=True))
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=OUT)
    print("REVIEW saved", OUT)

if __name__ == "__main__":
    main()
