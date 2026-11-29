"""Atlas Strategy Center boardroom assets (Realism Engine pilot, Khaneil 2026-11-29).

Builds the boardroom's architecture and furniture as small GLBs in public/models/strategy-center/:

  shell          floor, walnut slat walls and ceiling, lit coffer and coves, rug, bronze window mullions
  table          boat-shaped walnut conference table with a planting trough down its middle
  table_planting the trough's planting (dropped on the Performance preset)
  exec_chair     high-back leather executive chair            (LOD0, Balanced and Cinematic)
  exec_chair_lod1 the same chair in a few boxes                (LOD1, Performance and far views)
  screen_frame   bronze frame and walnut credenza round the presentation wall
  planter_tree   corner planter with a small olive tree

Each asset keeps a few named PBR materials (walnut, leather, chrome, bronze, stone_floor, ...) that the app swaps for
its own material library (src/realism/materials.ts), box-projected UVs for the wood and stone grain, and ambient
occlusion baked by Cycles into its vertex colours: baked light that needs no texture files, so it passes the app's
Content Security Policy (no blob: images, no WebAssembly decoders). quantize_glb.py then stores positions, normals,
UVs and colours as small integers (KHR_mesh_quantization), which three.js reads with no decoder.

Every dimension comes from plan.json, which the app reads too, so the room and its furniture can't drift.

Run (Blender 4.2+ or the `bpy` Python module):
  /Applications/Blender.app/Contents/MacOS/Blender --background --python assets/strategy-center/build_strategy_center.py
  python assets/strategy-center/build_strategy_center.py            # with `pip install bpy`
Options after `--`:  --out <dir>   --samples <n>   --no-bake
"""
import json, math, os, sys
import bpy, bmesh
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
def opt(name, default):
    return argv[argv.index(name) + 1] if name in argv else default
OUT = os.path.abspath(opt("--out", os.path.join(ROOT, "public", "models", "strategy-center")))
SAMPLES = int(opt("--samples", "48"))
BAKE = "--no-bake" not in argv
os.makedirs(OUT, exist_ok=True)
PLAN = json.load(open(os.path.join(HERE, "plan.json")))
UV = PLAN["uvScale"]

# Base colours (linear-ish sRGB hex) and PBR factors; the app replaces them, but they keep the GLBs and the .blend
# readable on their own (Blender's viewport, a glTF viewer).
MATS = {
    "walnut": ("#5a3a24", 0.42, 0.0), "walnut_dark": ("#3b2618", 0.5, 0.0), "stone_floor": ("#1d1f22", 0.18, 0.0),
    "leather": ("#2a211d", 0.48, 0.0), "chrome": ("#d6d8da", 0.18, 1.0), "bronze": ("#9c7a4a", 0.32, 0.9),
    "cove": ("#ffd9a0", 0.5, 0.0), "plaster": ("#e9e3d6", 0.85, 0.0), "leaf": ("#47703a", 0.7, 0.0),
    "leaf_light": ("#6f9550", 0.7, 0.0), "soil": ("#2a2420", 0.95, 0.0), "planter": ("#2c2d2f", 0.4, 0.2),
    "bark": ("#5d5246", 0.9, 0.0), "screen_black": ("#0b0d10", 0.3, 0.0), "leather_cognac": ("#8a5631", 0.45, 0.0),
    "rug": ("#16181b", 0.95, 0.0),
}

def hex_rgb(h):
    h = h.lstrip("#"); return tuple(int(h[i:i + 2], 16) / 255 for i in (0, 2, 4))

def material(name):
    m = bpy.data.materials.get(name)
    if m: return m
    col, rough, metal = MATS[name]
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*[c ** 2.2 for c in hex_rgb(col)], 1)
    b.inputs["Roughness"].default_value = rough; b.inputs["Metallic"].default_value = metal
    if name == "cove":
        b.inputs["Emission Color"].default_value = (1.0, 0.75, 0.45, 1); b.inputs["Emission Strength"].default_value = 4.0
    return m

class Piece:
    """One asset: a bmesh with a material index per face, in plan coordinates (x, height, z)."""
    def __init__(self, name):
        self.name = name; self.bm = bmesh.new(); self.mats = []
    def _mi(self, mat):
        if mat not in self.mats: self.mats.append(mat)
        return self.mats.index(mat)
    def _place(self, geom, mat, smooth=False):
        mi = self._mi(mat)
        for f in {f for v in geom for f in v.link_faces}:
            f.material_index = mi
            if smooth: f.smooth = True
    def box(self, x, y, z, w, h, d, mat, ry=0.0, rx=0.0, bevel=0.0, seg=2, pivot=None):
        """A box centred at (x, z) on the plan from height y to y + h; turned rx about plan x (recline), then ry about up."""
        before = set(self.bm.verts)
        verts = bmesh.ops.create_cube(self.bm, size=1.0)["verts"]
        bmesh.ops.scale(self.bm, vec=(w, d, h), verts=verts)
        if bevel:   # soften every edge (cushions, pedestals); the bevel makes new vertices, so collect them afresh
            edges = list({e for v in verts for e in v.link_edges})
            bmesh.ops.bevel(self.bm, geom=verts + edges, offset=min(bevel, w / 2.2, h / 2.2, d / 2.2), segments=seg, affect="EDGES", profile=0.5)
            verts = [v for v in self.bm.verts if v not in before]
        bmesh.ops.translate(self.bm, vec=(0, 0, h / 2), verts=verts)
        if rx: bmesh.ops.rotate(self.bm, verts=verts, cent=(0, 0, 0), matrix=Matrix.Rotation(-rx, 3, "X"))
        if ry: bmesh.ops.rotate(self.bm, verts=verts, cent=(0, 0, 0), matrix=Matrix.Rotation(ry, 3, "Z"))
        bmesh.ops.translate(self.bm, vec=(x, -z, y), verts=verts)
        self._place(verts, mat)
        return verts
    def cyl(self, x, y, z, r, h, mat, seg=12, r2=None):
        verts = bmesh.ops.create_cone(self.bm, cap_ends=True, cap_tris=False, segments=seg, radius1=r, radius2=r if r2 is None else r2, depth=h)["verts"]
        bmesh.ops.translate(self.bm, vec=(x, -z, y + h / 2), verts=verts)
        self._place(verts, mat, smooth=True)
        for f in {f for v in verts for f in v.link_faces}:
            if abs(f.normal.z) > .9: f.smooth = False   # flat caps, round sides
        return verts
    def ball(self, x, y, z, r, mat, sub=1, sy=1.0):
        verts = bmesh.ops.create_icosphere(self.bm, subdivisions=sub, radius=r)["verts"]
        bmesh.ops.scale(self.bm, vec=(1, 1, sy), verts=verts)
        bmesh.ops.translate(self.bm, vec=(x, -z, y), verts=verts)
        self._place(verts, mat, smooth=True); return verts
    def grid(self, x0, x1, z0, z1, y, nx, nz, mat, up=True):
        """A flat subdivided rectangle (dense enough to hold baked occlusion in its vertex colours)."""
        vs = [[self.bm.verts.new((x0 + (x1 - x0) * i / nx, -(z0 + (z1 - z0) * j / nz), y)) for j in range(nz + 1)] for i in range(nx + 1)]
        mi = self._mi(mat)
        for i in range(nx):
            for j in range(nz):
                q = [vs[i][j], vs[i + 1][j], vs[i + 1][j + 1], vs[i][j + 1]]
                f = self.bm.faces.new(q if not up else q[::-1]); f.material_index = mi
        return [v for row in vs for v in row]
    def wall(self, a, b, y0, y1, n_along, n_up, mat, inward):
        """A vertical subdivided wall from plan point a to b, facing `inward` (a plan direction)."""
        vs = [[self.bm.verts.new((a[0] + (b[0] - a[0]) * i / n_along, -(a[1] + (b[1] - a[1]) * i / n_along), y0 + (y1 - y0) * j / n_up))
               for j in range(n_up + 1)] for i in range(n_along + 1)]
        mi = self._mi(mat); faces = []
        for i in range(n_along):
            for j in range(n_up):
                faces.append(self.bm.faces.new([vs[i][j], vs[i + 1][j], vs[i + 1][j + 1], vs[i][j + 1]])); faces[-1].material_index = mi
        bmesh.ops.recalc_face_normals(self.bm, faces=faces)
        want = Vector((inward[0], -inward[1], 0))
        for f in faces:
            f.normal_update()
            if f.normal.dot(want) < 0: f.normal_flip()
    def finish(self):
        bmesh.ops.remove_doubles(self.bm, verts=self.bm.verts, dist=1e-5)
        uv = self.bm.loops.layers.uv.new("UVMap")
        for f in self.bm.faces:   # box projection in metres, packed into 0..1 by the plan's uvScale
            n = f.normal; ax = max(range(3), key=lambda k: abs(n[k]))
            for l in f.loops:
                c = l.vert.co; u, v = ((c.y, c.z), (c.x, c.z), (c.x, c.y))[ax]
                l[uv].uv = (u / UV + 0.5, v / UV + 0.5)
        me = bpy.data.meshes.new(self.name); self.bm.to_mesh(me); self.bm.free()
        for m in self.mats: me.materials.append(material(m))
        ob = bpy.data.objects.new(self.name, me); bpy.context.scene.collection.objects.link(ob)
        me.color_attributes.new("Col", "BYTE_COLOR", "CORNER")
        me.color_attributes.active_color = me.color_attributes["Col"]
        for c in me.color_attributes["Col"].data: c.color = (1, 1, 1, 1)
        return ob

R, W, T, S = PLAN["room"], PLAN["windows"], PLAN["table"], PLAN["seats"]
HX, HZ, H = R["width"] / 2, R["depth"] / 2, R["height"]

def shell():
    p = Piece("shell")
    # Dark polished stone floor, dense enough for the table's and walls' baked contact shadow.
    p.grid(-HX, HX, -HZ, HZ, 0, 64, 40, "stone_floor")
    # Plaster backing behind the slats (the gaps read dark), then vertical walnut slats on the south and west walls.
    ws = PLAN["wallSlats"]; step = ws["slat"] + ws["slatGap"]; dr = PLAN["door"]
    p.wall((-HX, HZ), (HX, HZ), 0, H, 32, 8, "walnut_dark", (0, -1))
    p.wall((-HX, -HZ), (-HX, HZ), 0, H, 20, 8, "walnut_dark", (1, 0))
    x = -HX + step / 2
    while x < HX - step / 2:
        if not (dr["x"] - dr["width"] / 2 - .05 < x < dr["x"] + dr["width"] / 2 + .05):
            p.box(x, 0.12, HZ - ws["depth"] / 2 - .01, ws["slat"], H - 0.12, ws["depth"], "walnut")
        else:
            p.box(x, dr["height"], HZ - ws["depth"] / 2 - .01, ws["slat"], H - dr["height"], ws["depth"], "walnut")
        x += step * 2
    sc = PLAN["screen"]; z = -HZ + step / 2
    while z < HZ - step / 2:
        if abs(z) > sc["width"] / 2 + .25: p.box(-HX + ws["depth"] / 2 + .01, 0.12, z, ws["depth"], H - 0.12, ws["slat"], "walnut")
        z += step * 2
    # Door: a tall walnut leaf in a bronze frame, and the skirting.
    p.box(dr["x"], 0, HZ - .03, dr["width"], dr["height"], .04, "walnut")
    for s in (-1, 1): p.box(dr["x"] + s * (dr["width"] / 2 + .03), 0, HZ - .04, .05, dr["height"] + .05, .06, "bronze")
    p.box(0, 0, HZ - .06, R["width"], .12, .04, "bronze"); p.box(-HX + .06, 0, 0, .04, .12, R["depth"], "bronze")
    # Ceiling: plaster soffit, walnut slats across the room, and a lit coffer over the table with a warm cove.
    c = PLAN["ceiling"]; cf = c["coffer"]
    p.grid(-HX, HX, -HZ, HZ, H, 32, 20, "plaster", up=False)
    step = c["slat"] + c["slatGap"]; x = -HX + step
    while x < HX - step / 2:
        if not abs(x) < cf["length"] / 2: p.box(x, H - c["slatDepth"], 0, c["slat"], c["slatDepth"], R["depth"] - .1, "walnut")
        else:
            for s in (-1, 1): p.box(x, H - c["slatDepth"], s * (HZ + cf["width"] / 2) / 2, c["slat"], c["slatDepth"], HZ - cf["width"] / 2 - .05, "walnut")
        x += step
    for s in (-1, 1):   # coffer edges and the glowing cove strips
        p.box(0, H - c["slatDepth"] - .02, s * cf["width"] / 2, cf["length"], .04, .08, "bronze")
        p.box(0, H - .02, s * (cf["width"] / 2 - .1), cf["length"] - .2, .02, .06, "cove")
        p.box(s * cf["length"] / 2, H - c["slatDepth"] - .02, 0, .08, .04, cf["width"], "bronze")
    # A warm light cove all round the ceiling's edge (references 1 and 3) and slim linear lights in the coffer (reference 2).
    for z in (-HZ + .18, HZ - .18): p.box(0, H - .03, z, R["width"] - .4, .02, .05, "cove")
    for x in (-HX + .18, HX - .18): p.box(x, H - .03, 0, .05, .02, R["depth"] - .4, "cove")
    for s in (-1, 1): p.box(0, H - .01 + cf["rise"] * 0, s * .7, cf["length"] * .7, .015, .04, "cove")
    # A low-pile charcoal rug under the table and chairs (reference 3), dense enough for the baked contact shadow.
    p.grid(-T["length"] / 2 - 1.4, T["length"] / 2 + 1.4, -T["width"] / 2 - 1.5, T["width"] / 2 + 1.5, .012, 36, 16, "rug")
    # Glass walls: bronze mullions every few metres, a head and a sill track (the panes are the app's glass material).
    n = round(R["width"] / W["mullionStep"])
    for i in range(n + 1):
        p.box(-HX + i * R["width"] / n, 0, -HZ + .03, W["mullion"], H, .08, "bronze")
    m = round(R["depth"] / W["mullionStep"])
    for i in range(m + 1):
        p.box(HX - .03, 0, -HZ + i * R["depth"] / m, .08, H, W["mullion"], "bronze")
    p.box(0, W["head"], -HZ + .03, R["width"], H - W["head"], .1, "bronze"); p.box(HX - .03, W["head"], 0, .1, H - W["head"], R["depth"], "bronze")
    p.box(0, 0, -HZ + .04, R["width"], .05, .12, "bronze"); p.box(HX - .04, 0, 0, .12, .05, R["depth"], "bronze")
    return p.finish()

def table_outline(n=72, inset=0.0):
    """The boat-shaped top: full width in the middle tapering to endWidth, with rounded ends. Points around the rim."""
    L, Wd, We = T["length"] / 2 - inset, T["width"] / 2 - inset, T["endWidth"] / 2 - inset
    pts = []
    for i in range(n):
        a = 2 * math.pi * i / n; ca, sa = math.cos(a), math.sin(a)
        x = L * math.copysign(abs(ca) ** 0.35, ca)            # squarish ends ...
        w = We + (Wd - We) * (1 - (x / L) ** 2)                 # ... tapering width
        pts.append((x, w * math.copysign(abs(sa) ** 0.6, sa)))
    return pts

def table():
    p = Piece("table"); top, th = T["top"], T["thickness"]; tr = T["trough"]
    outer = table_outline(); n = len(outer)
    inner = []
    for (x, z) in outer:  # the trough's rim, matched point for point to the outline (by angle, clamped to its rectangle)
        a = math.atan2(z, x); ca, sa = math.cos(a), math.sin(a)
        k = min(tr["length"] / 2 / max(abs(ca), 1e-6), tr["width"] / 2 / max(abs(sa), 1e-6))
        inner.append((ca * k, sa * k))
    bm = p.bm; mi = p._mi("walnut"); mb = p._mi("bronze"); ms = p._mi("soil")
    def ring(pts, y): return [bm.verts.new((x, -z, y)) for (x, z) in pts]
    o_top, o_bot = ring(outer, top), ring(outer, top - th)
    i_top, i_bot = ring(inner, top), ring(inner, top - .22)
    o_lip = ring([(x * .985, z * .97) for (x, z) in outer], top - th - .02)
    for i in range(n):
        j = (i + 1) % n
        for q, m in (([o_top[i], o_top[j], i_top[j], i_top[i]], mi), ([o_bot[i], o_top[i], o_top[j], o_bot[j]], mi),
                     ([i_top[i], i_top[j], i_bot[j], i_bot[i]], mb), ([o_lip[i], o_bot[i], o_bot[j], o_lip[j]], mb)):
            bm.faces.new(q).material_index = m
    f = bm.faces.new(i_bot); f.material_index = ms
    f = bm.faces.new(o_lip[::-1]); f.material_index = mi
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    # Two sculpted bronze-clad pedestals and a walnut spine between them.
    for s in (-1, 1):
        p.box(s * T["length"] * .27, 0, 0, 1.0, top - th - .02, .9, "walnut_dark", bevel=.04)
        p.box(s * T["length"] * .27, 0, 0, 1.12, .04, 1.02, "bronze")
    p.box(0, .28, 0, T["length"] * .54 - 1.0, .1, .24, "bronze")
    # Leather writing pads in front of every seat.
    for x in S["sideX"]:
        for z in (-1, 1): p.box(x, top, z * (T["width"] / 2 - .38), .62, .006, .42, "leather")
    return p.finish()

def table_planting():
    """Boxwood mounds and feather grasses down the trough (reference 1's living centrepiece), smooth-shaded."""
    p = Piece("table_planting"); tr = T["trough"]; y = T["top"] - .2
    k = 0
    for i in range(30):
        x = -tr["length"] / 2 + .15 + i * (tr["length"] - .3) / 29
        for zz in (-.1, .1):
            k += 1; r = .085 + .025 * ((k * 7) % 3)
            p.ball(x + .04 * ((k * 5) % 3 - 1), y + .2 + .03 * (k % 2), zz + .02 * ((k * 3) % 3 - 1), r, "leaf" if k % 3 else "leaf_light", sub=2, sy=.8)
    for i in range(5):   # feather grasses rising out of the mounds
        x = (i - 2) * tr["length"] * .2
        for b in range(9):
            a = b * 2 * math.pi / 9
            p.box(x + .04 * math.cos(a), y + .15, .04 * math.sin(a), .018, .38 + .06 * (b % 3), .008, "leaf_light", ry=a, rx=.22 + .05 * (b % 2))
    return p.finish()

def exec_chair(lod=0):
    p = Piece("exec_chair" if lod == 0 else "exec_chair_lod1")
    if lod == 0:
        for k in range(5):     # five-star polished base on casters
            a = k * 2 * math.pi / 5 + math.pi / 2
            p.box(math.cos(a) * .17, .06, math.sin(a) * .17, .34, .035, .055, "chrome", ry=-a, bevel=.01, seg=1)
            p.ball(math.cos(a) * .33, .03, math.sin(a) * .33, .032, "planter", sub=1)
        p.cyl(0, .07, 0, .055, .05, "chrome", 12)
        p.cyl(0, .12, 0, .028, .3, "chrome", 10)
        p.box(0, .41, .0, .42, .03, .4, "chrome")
        p.box(0, .43, 0, .54, .1, .52, "leather", bevel=.04, seg=3)                 # seat cushion
        p.box(0, .52, -.02, .5, .025, .46, "leather", bevel=.012, seg=2)             # seat pad stitching layer
        # A reclined high back with a lumbar roll and headrest, all leather, on a chrome spine.
        rec = .17
        p.box(0, .5, .27, .5, .82, .09, "leather", rx=rec, bevel=.04, seg=3)
        p.box(0, .62, .225, .4, .66, .03, "leather_cognac", rx=rec, bevel=.02, seg=2)   # cognac back insert (reference 3)
        p.box(0, .55, -.02, .44, .02, .4, "leather_cognac", bevel=.01, seg=1)
        p.box(0, 1.3, .41, .4, .2, .08, "leather", rx=rec, bevel=.035, seg=3)
        p.box(0, .42, .3, .06, .55, .04, "chrome", rx=rec + .05)
        for s in (-1, 1):      # chrome loop arms with leather pads
            p.box(s * .29, .5, .02, .03, .2, .03, "chrome")
            p.box(s * .29, .7, .0, .06, .03, .36, "leather", bevel=.012, seg=2)
            p.box(s * .29, .5, .19, .03, .2, .03, "chrome")
    else:
        p.cyl(0, 0, 0, .3, .04, "chrome", 5)
        p.cyl(0, .04, 0, .03, .38, "chrome", 5)
        p.box(0, .43, 0, .54, .1, .52, "leather")
        p.box(0, .5, .27, .5, 1.0, .09, "leather", rx=.17)
        for s in (-1, 1): p.box(s * .29, .53, .05, .06, .2, .36, "leather")
    return p.finish()

def screen_frame():
    p = Piece("screen_frame"); sc = PLAN["screen"]; w, h, b = sc["width"], sc["height"], sc["bottom"]
    x = 0.0
    p.box(x, b - .05, 0, w + .14, .05, .1, "bronze"); p.box(x, b + h, 0, w + .14, .05, .1, "bronze")
    for s in (-1, 1): p.box(s * (w / 2 + .045), b - .05, 0, .05, h + .1, .1, "bronze")
    p.box(x, b - .02, -.03, w, h + .04, .03, "screen_black")
    p.box(x, 0, .5, w * .8, .55, .5, "walnut", bevel=.01, seg=1)                     # floating credenza
    p.box(x, .55, .5, w * .8 + .02, .02, .52, "bronze")
    return p.finish()

def planter_tree():
    p = Piece("planter_tree")
    p.cyl(0, 0, 0, .42, .62, "planter", 20, r2=.36); p.cyl(0, .58, 0, .38, .03, "soil", 20)
    p.cyl(0, .6, 0, .05, 1.1, "bark", 7, r2=.03)
    for k in range(9):
        a = k * 2.39996; r = .25 + .1 * (k % 3)
        p.ball(math.cos(a) * r, 1.55 + .1 * (k % 4), math.sin(a) * r, .26 + .05 * (k % 2), "leaf" if k % 2 else "leaf_light", sub=2, sy=.7)
    return p.finish()

def bake_ao(objs, occluders=()):
    """Cycles ambient occlusion into each object's vertex colours, kept between 0.4 and 1 so nothing goes black."""
    scn = bpy.context.scene; scn.render.engine = "CYCLES"; scn.cycles.device = "CPU"; scn.cycles.samples = SAMPLES
    if not scn.world: scn.world = bpy.data.worlds.new("World")
    scn.world.light_settings.distance = 1.2
    scn.render.bake.target = "VERTEX_COLORS"
    for o in objs:
        for x in bpy.context.scene.objects: x.hide_render = x not in (o, *occluders)
        bpy.ops.object.select_all(action="DESELECT"); o.select_set(True); bpy.context.view_layer.objects.active = o
        bpy.ops.object.bake(type="AO")
        for c in o.data.color_attributes["Col"].data:
            v = .4 + .6 * c.color[0]; c.color = (v, v, v, 1)
    for x in bpy.context.scene.objects: x.hide_render = False

def export(ob):
    path = os.path.join(OUT, f"{ob.name}.glb")
    bpy.ops.object.select_all(action="DESELECT"); ob.select_set(True); bpy.context.view_layer.objects.active = ob
    bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", use_selection=True, export_apply=True, export_yup=True,
                              export_cameras=False, export_lights=False, export_animations=False, export_texcoords=True,
                              export_normals=True, export_vertex_color="ACTIVE", export_image_format="NONE",
                              export_materials="EXPORT")
    return path

if __name__ == "__main__":
    bpy.ops.wm.read_factory_settings(use_empty=True)
    built = {"shell": shell(), "table": table(), "table_planting": table_planting(), "exec_chair": exec_chair(0),
             "exec_chair_lod1": exec_chair(1), "screen_frame": screen_frame(), "planter_tree": planter_tree()}
    if BAKE:
        bake_ao([built["shell"]], occluders=(built["table"],))
        bake_ao([o for k, o in built.items() if k != "shell"])
    sys.path.insert(0, HERE); from quantize_glb import quantize
    report = {}
    for name, ob in built.items():
        path = export(ob); raw = os.path.getsize(path); quantize(path)
        tris = sum(len(pg.vertices) - 2 for pg in ob.data.polygons)
        report[name] = {"triangles": tris, "bytesRaw": raw, "bytes": os.path.getsize(path), "materials": [m.name for m in ob.data.materials]}
        print(f"STRATEGY {name} triangles={tris} raw={raw} quantized={os.path.getsize(path)}")
    bpy.context.preferences.filepaths.save_version = 0   # no .blend1 backup next to the source
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(HERE, "strategy-center.blend"))
    # Fingerprints of the inputs, so a test fails when plan.json or this script changes without a rebuild.
    import hashlib
    sha = lambda f: hashlib.sha256(open(os.path.join(HERE, f), "rb").read().replace(b"\r\n", b"\n")).hexdigest()
    report = {"inputs": {f: sha(f) for f in ("plan.json", "build_strategy_center.py", "quantize_glb.py")}, "assets": report}
    json.dump(report, open(os.path.join(HERE, "build.json"), "w"), indent=1, sort_keys=True)
