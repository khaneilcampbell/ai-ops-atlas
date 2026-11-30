"""Atlas office furniture kit (Khaneil, 2026-11-29: "use higgsfield and blender to enhance buildings designs";
target look: the Higgsfield interior concepts in ~/atlas-concepts, concept-5 and concept-6).

Builds one small low-poly GLB per piece into public/models/office-kit/, in the shared Atlas palette
(src/views/map3d/atlasStyle.ts): oak, bronze, ivory, green-gray glass, sage fabric. Each piece is a single mesh
with vertex colours (no textures), its origin at floor level in the middle, +Z toward the viewer, in interior
units (about a metre). The interiors instance them; the source .blend is saved next to this script.

Run:  /Applications/Blender.app/Contents/MacOS/Blender --background --python assets/office-kit/build_office_kit.py -- <out_dir>
"""
import math, os, sys
import bpy, bmesh

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else sys.argv[1:]
OUT = os.path.abspath(argv[0] if argv else os.path.join(os.path.dirname(__file__), "..", "..", "public", "models", "office-kit"))
os.makedirs(OUT, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)

def srgb(h):
    h = h.lstrip("#"); c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    # Byte colour attributes are stored as sRGB, and the exporter converts them to linear: give it the hex as is.
    return tuple(c)

P = {"oak": srgb("#b98d5c"), "oakDark": srgb("#8a6440"), "bronze": srgb("#b8975f"), "ivory": srgb("#efe6d2"),
     "stone": srgb("#efe3c8"), "fabric": srgb("#5f7656"), "fabricLight": srgb("#c9bfa8"), "chair": srgb("#3d4a45"),
     "screen": srgb("#20302b"), "glass": srgb("#86a197"), "warm": srgb("#ffe6bd"), "leaf": srgb("#4f8a3c"),
     "leaf2": srgb("#6f9c50"), "leaf3": srgb("#3f6e36"), "steel": srgb("#9a9a94"), "counter": srgb("#e8dfcc")}

class Piece:
    def __init__(self, name):
        self.name = name; self.bm = bmesh.new(); self.col = self.bm.loops.layers.color.new("Col")
    def _paint(self, faces, c):
        for f in faces:
            for l in f.loops: l[self.col] = (*c, 1.0)
    def box(self, x, y, z, w, h, d, c, rz=0.0):
        """A box centred at (x, z) on the floor plan, from height y to y + h (Blender: x, -z, y)."""
        r = bmesh.ops.create_cube(self.bm, size=1.0)
        verts = r["verts"]
        bmesh.ops.scale(self.bm, vec=(w, d, h), verts=verts)
        if rz: bmesh.ops.rotate(self.bm, verts=verts, cent=(0, 0, 0), matrix=__import__("mathutils").Matrix.Rotation(rz, 3, "Z"))
        bmesh.ops.translate(self.bm, vec=(x, -z, y + h / 2), verts=verts)
        self._paint({f for v in verts for f in v.link_faces}, c)
    def cyl(self, x, y, z, r, h, c, seg=10, r2=None):
        res = bmesh.ops.create_cone(self.bm, cap_ends=True, cap_tris=False, segments=seg, radius1=r, radius2=r if r2 is None else r2, depth=h)
        bmesh.ops.translate(self.bm, vec=(x, -z, y + h / 2), verts=res["verts"])
        self._paint({f for v in res["verts"] for f in v.link_faces}, c)
    def ball(self, x, y, z, r, c, sub=1, sy=1.0):
        res = bmesh.ops.create_icosphere(self.bm, subdivisions=sub, radius=r)
        bmesh.ops.scale(self.bm, vec=(1, 1, sy), verts=res["verts"])
        bmesh.ops.translate(self.bm, vec=(x, -z, y), verts=res["verts"])
        self._paint({f for v in res["verts"] for f in v.link_faces}, c)
    def finish(self):
        me = bpy.data.meshes.new(self.name); self.bm.to_mesh(me); self.bm.free()
        for attr in [c for c in me.color_attributes if c.name != "Col"]: me.color_attributes.remove(attr)
        me.color_attributes.active_color = me.color_attributes["Col"]; me.color_attributes.render_color_index = me.color_attributes.active_color_index
        ob = bpy.data.objects.new(self.name, me); bpy.context.scene.collection.objects.link(ob)
        mat = bpy.data.materials.get("kit") or bpy.data.materials.new("kit")
        mat.use_nodes = True
        nt = mat.node_tree; bsdf = nt.nodes["Principled BSDF"]; bsdf.inputs["Roughness"].default_value = 0.6
        if not any(n.type == "VERTEX_COLOR" for n in nt.nodes):
            vc = nt.nodes.new("ShaderNodeVertexColor"); vc.layer_name = "Col"; nt.links.new(vc.outputs["Color"], bsdf.inputs["Base Color"])
        me.materials.append(mat)
        return ob

def task_chair(p=None, x=0.0, z=0.0, face=1):
    own = p is None; p = p or Piece("task_chair")
    for k in range(5):                                         # five-star base
        a = k * 2 * math.pi / 5; p.box(x + math.cos(a) * .2, .02, z + math.sin(a) * .2, .4, .04, .05, P["steel"], a)
    p.cyl(x, .04, z, .03, .36, P["steel"], 6)
    p.box(x, .4, z, .5, .09, .48, P["chair"])
    p.box(x, .5, z + face * .23, .46, .55, .06, P["chair"])
    for s in (-1, 1): p.box(x + s * .24, .5, z, .04, .18, .3, P["chair"])
    return p.finish() if own else None

def desk_pod():
    p = Piece("desk_pod")
    for s in (-1, 1):
        z = s * .42
        p.box(0, .72, z, 1.5, .05, .75, P["oak"])
        for dx in (-.68, .68): p.box(dx, 0, z, .05, .72, .62, P["bronze"])
        p.box(0, .78, z - s * .28, .6, .36, .04, P["screen"]); p.box(0, .77, z - s * .25, .08, .1, .1, P["screen"])
        p.box(.42, .77, z, .12, .02, .12, P["bronze"]); p.cyl(.42, .79, z, .012, .25, P["bronze"], 5); p.box(.42, 1.04, z, .16, .05, .1, P["warm"])
        task_chair(p, 0, z + s * .62, s)
    p.box(0, .77, 0, 1.5, .32, .03, P["fabricLight"]); p.box(0, 1.09, 0, 1.5, .02, .04, P["bronze"])
    return p.finish()

def sofa():
    p = Piece("sofa")
    p.box(0, .06, 0, 2.0, .3, .85, P["fabric"]); p.box(0, .36, .3, 2.0, .42, .22, P["fabric"])
    for s in (-1, 1): p.box(s * .92, .06, 0, .18, .52, .85, P["fabric"])
    for s in (-.5, .5): p.box(s, .36, .08, .9, .12, .62, P["fabric"])
    for s in (-.55, .55): p.box(s, .48, .2, .34, .28, .1, P["fabricLight"])
    for x in (-.9, .9):
        for z in (-.35, .35): p.cyl(x, 0, z, .025, .06, P["bronze"], 5)
    return p.finish()

def meeting_table():
    p = Piece("meeting_table")
    p.box(0, .72, 0, 3.2, .06, 1.1, P["oakDark"])
    for x in (-1.1, 1.1): p.box(x, 0, 0, .08, .72, .7, P["bronze"])
    p.box(0, .1, 0, 2.2, .04, .08, P["bronze"])
    for dx in (-1.05, 0, 1.05):
        for s in (-1, 1): task_chair(p, dx, s * .95, -s)
    return p.finish()

def reception_desk():
    p = Piece("reception_desk")
    seg = 9
    for k in range(seg):                                       # a gentle arc of ivory stone with a bronze kick plate
        a0 = math.pi * (.15 + .7 * k / seg); a1 = math.pi * (.15 + .7 * (k + 1) / seg); am = (a0 + a1) / 2
        x, z = math.cos(am) * 1.6, -math.sin(am) * .7 + .35
        w = 1.6 * (a1 - a0) * 1.1
        p.box(x, 0, z, w, 1.05, .45, P["stone"], am - math.pi / 2)
        p.box(x, 1.05, z, w + .02, .05, .55, P["bronze"], am - math.pi / 2)
        p.box(x, 0, z + .01, w, .12, .47, P["bronze"], am - math.pi / 2)
    p.box(0, .72, -.15, 1.6, .04, .5, P["oak"]); p.box(.3, .76, -.25, .5, .3, .03, P["screen"])
    return p.finish()

def pendant():
    p = Piece("pendant")
    p.cyl(0, -.7, 0, .006, .7, P["bronze"], 4)
    p.cyl(0, -.86, 0, .22, .16, P["bronze"], 14, r2=.06)
    p.cyl(0, -.87, 0, .2, .015, P["warm"], 14)
    return p.finish()

def planter():
    p = Piece("planter")
    p.cyl(0, 0, 0, .36, .62, P["bronze"], 12, r2=.4); p.cyl(0, .6, 0, .37, .03, P["oakDark"], 12)
    for (x, y, z, r, c) in ((-.1, .95, -.06, .26, "leaf"), (.14, .85, .08, .22, "leaf2"), (0, 1.12, .1, .2, "leaf3"), (.05, 1.3, -.08, .14, "leaf")):
        p.ball(x, y, z, r, P[c], 1, .85)
    for k in range(6):                                         # a few long leaves spilling over the rim
        a = k * math.pi / 3; p.box(math.cos(a) * .3, .55, math.sin(a) * .3, .06, .02, .28, P["leaf2"], a)
    return p.finish()

def phone_booth():
    p = Piece("phone_booth")
    p.box(0, 0, 0, 1.06, .06, 1.06, P["bronze"]); p.box(0, 2.24, 0, 1.06, .06, 1.06, P["bronze"])
    for x in (-.5, .5):
        for z in (-.5, .5): p.box(x, .06, z, .05, 2.18, .05, P["bronze"])
    p.box(0, .06, -.48, .98, 2.18, .04, P["fabric"])                     # felt back wall
    p.box(0, .4, -.3, .6, .1, .4, P["fabricLight"]); p.box(0, .95, .25, .6, .04, .28, P["oak"])
    p.box(0, 2.15, 0, .36, .03, .36, P["warm"])
    return p.finish()

def coffee_bar():
    p = Piece("coffee_bar")
    p.box(0, 0, 0, 2.4, .98, .7, P["counter"]); p.box(0, .98, 0, 2.5, .06, .8, P["oak"]); p.box(0, 0, .36, 2.4, .1, .02, P["bronze"])
    p.box(0, .15, .45, 2.3, .03, .03, P["bronze"])
    p.box(-.6, 1.04, -.15, .45, .45, .4, P["steel"]); p.box(-.6, 1.3, .06, .3, .08, .05, P["screen"])
    p.box(0, 0, -.9, 2.4, 1.2, .35, P["ivory"]); p.box(0, 1.4, -.9, 2.4, .05, .35, P["oak"]); p.box(0, 1.8, -.9, 2.4, .05, .35, P["oak"])
    for k in range(4): p.cyl(-.9 + k * .6, 1.45, -.9, .07, .14, P["ivory"], 8)
    for x in (-.7, 0, .7): p.cyl(x, 0, .7, .03, .74, P["bronze"], 6); p.cyl(x, .74, .7, .18, .06, P["fabricLight"], 10)
    return p.finish()

PIECES = [task_chair, desk_pod, sofa, meeting_table, reception_desk, pendant, planter, phone_booth, coffee_bar]
stats = []
for fn in PIECES:
    ob = fn()
    bpy.ops.object.select_all(action="DESELECT"); ob.select_set(True); bpy.context.view_layer.objects.active = ob
    path = os.path.join(OUT, f"{ob.name}.glb")
    bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", use_selection=True, export_apply=True, export_yup=True,
                              export_cameras=False, export_lights=False, export_animations=False, export_texcoords=False,
                              export_normals=True, export_vertex_color="ACTIVE", export_image_format="NONE")
    tris = sum(len(p.vertices) - 2 for p in ob.data.polygons)
    stats.append((ob.name, tris, os.path.getsize(path)))
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(os.path.dirname(os.path.abspath(__file__)), "office-kit.blend"))
for n, t, b in stats: print(f"KIT {n} triangles={t} bytes={b}")
