"""Atlas Realism Engine asset kit: the shared Blender side of every realistic interior (Khaneil, 2026-11-29/30).

One place for what each building's script needs, so rooms built later look like the ones built first:

  MATS / material()   the shared PBR material names. The app swaps each for its own material library
                      (src/realism/materials.ts) by name, so a name here must exist there (a test checks it).
  Piece               a bmesh helper in plan metres (x east, z south on the room's own axes, y up): boxes with
                      bevels, cylinders, balls, subdivided grids and walls, box-projected UVs, a vertex colour layer.
  bake_ao()           Cycles ambient occlusion baked into vertex colours (no lightmap images: the app's CSP blocks the
                      blob: URLs a GLB's embedded images load through).
  export_all()        GLB export, KHR_mesh_quantization (quantize_glb.py), and build.json with triangles, bytes,
                      materials and the input fingerprints the app's tests check.

Scripts that use it: assets/strategy-center/build_strategy_center.py, assets/operations-floor/build_operations_floor.py.
Blender 4.2+ (app, `--background --python`) or the `bpy` module (`pip install bpy`, how the cloud builds).
"""
import hashlib, json, math, os, sys
import bpy, bmesh
from mathutils import Matrix, Vector

KIT = os.path.dirname(os.path.abspath(__file__))
argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
def opt(name, default):
    return argv[argv.index(name) + 1] if name in argv else default
SAMPLES = int(opt("--samples", "48"))
BAKE = "--no-bake" not in argv

# The Command Center design system's surfaces (forest, brass, walnut, graphite, glass; src/realism/designSystem.ts).
# Colours and PBR factors here only keep the .blend and GLBs readable on their own; the app's library decides.
MATS = {
    "walnut": ("#5a3a24", 0.42, 0.0), "walnut_dark": ("#3b2618", 0.5, 0.0), "stone_floor": ("#1d1f22", 0.18, 0.0),
    "leather": ("#2a211d", 0.48, 0.0), "chrome": ("#d6d8da", 0.18, 1.0), "bronze": ("#9c7a4a", 0.32, 0.9),
    "cove": ("#ffd9a0", 0.5, 0.0), "plaster": ("#e9e3d6", 0.85, 0.0), "leaf": ("#47703a", 0.7, 0.0),
    "leaf_light": ("#6f9550", 0.7, 0.0), "soil": ("#2a2420", 0.95, 0.0), "planter": ("#2c2d2f", 0.4, 0.2),
    "bark": ("#5d5246", 0.9, 0.0), "screen_black": ("#0b0d10", 0.3, 0.0), "leather_cognac": ("#8a5631", 0.45, 0.0),
    "rug": ("#16181b", 0.95, 0.0),
    # Added for the Command Center (Nov 30): graphite structure and furniture metal, mesh and felt fabric.
    "graphite": ("#2b2e31", 0.45, 0.6), "fabric": ("#25292b", 0.9, 0.0), "felt": ("#3a4a40", 0.95, 0.0),
    # Added for the architectural overhaul (Nov 30, milestone 2): recessed linear LED, warm limestone, fabric-wrapped
    # acoustic backing, tablet and monitor glass, and the charcoal of power outlets and small hardware.
    "led": ("#fff1dc", 0.5, 0.0), "limestone": ("#cdbfa6", 0.7, 0.0), "acoustic": ("#1c201f", 0.97, 0.0),
    "tablet_glass": ("#0c0f12", 0.08, 0.0), "charcoal": ("#1b1c1e", 0.5, 0.3),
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
    if name in ("cove", "led"):
        b.inputs["Emission Color"].default_value = (1.0, 0.75, 0.45, 1) if name == "cove" else (1.0, 0.93, 0.82, 1)
        b.inputs["Emission Strength"].default_value = 4.0
    return m

class Piece:
    """One asset: a bmesh with a material index per face, in plan coordinates (x, height, z). `uv` metres fill 0..1."""
    def __init__(self, name, uv=32.0):
        self.name = name; self.bm = bmesh.new(); self.mats = []; self.uv = uv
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
    def bar(self, a, b, y, h, t, mat, bevel=0.0):
        """A box along plan points a to b (a wall run, a mullion rail), t thick, from height y to y + h."""
        dx, dz = b[0] - a[0], b[1] - a[1]
        return self.box((a[0] + b[0]) / 2, y, (a[1] + b[1]) / 2, math.hypot(dx, dz), h, t, mat, ry=math.atan2(dz, dx), bevel=bevel)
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
    def poly_grid(self, poly, y, step, mat, up=True, inset=0.0):
        """A flat polygon (plan points, convex or not) as a grid of cells clipped to its outline: floors and ceilings
        of rooms that aren't rectangles. Cells whose centre falls outside are dropped; the edge is stepped by `step`."""
        xs, zs = [p[0] for p in poly], [p[1] for p in poly]
        x0, x1, z0, z1 = min(xs), max(xs), min(zs), max(zs)
        nx, nz = max(1, round((x1 - x0) / step)), max(1, round((z1 - z0) / step))
        mi = self._mi(mat); verts = {}
        def v(i, j):
            if (i, j) not in verts: verts[(i, j)] = self.bm.verts.new((x0 + (x1 - x0) * i / nx, -(z0 + (z1 - z0) * j / nz), y))
            return verts[(i, j)]
        for i in range(nx):
            for j in range(nz):
                cx, cz = x0 + (x1 - x0) * (i + .5) / nx, z0 + (z1 - z0) * (j + .5) / nz
                if not inside(poly, cx, cz, inset): continue
                q = [v(i, j), v(i + 1, j), v(i + 1, j + 1), v(i, j + 1)]
                f = self.bm.faces.new(q if not up else q[::-1]); f.material_index = mi
        return list(verts.values())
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
    def rings(self, outline, profile, mat, cap_top=True, cap_bottom=True):
        """A solid swept from a closed plan outline through `profile`, a list of (inset metres, height) pairs from
        top to bottom: a table top with a softened edge, a bullnose, a stepped plinth. Inset moves each point toward
        the outline's centre. Returns the rings of vertices, top first."""
        cx = sum(x for x, _ in outline) / len(outline); cz = sum(z for _, z in outline) / len(outline)
        def ring(k, y):
            out = []
            for (x, z) in outline:
                dx, dz = x - cx, z - cz; L = math.hypot(dx, dz) or 1
                out.append(self.bm.verts.new((x - dx / L * k, -(z - dz / L * k), y)))
            return out
        rs = [ring(k, y) for k, y in profile]; mi = self._mi(mat); n = len(outline)
        for a, b in zip(rs, rs[1:]):
            for i in range(n):
                j = (i + 1) % n
                f = self.bm.faces.new([a[i], b[i], b[j], a[j]]); f.material_index = mi; f.smooth = True
        if cap_top: f = self.bm.faces.new(rs[0]); f.material_index = mi
        if cap_bottom: f = self.bm.faces.new(rs[-1][::-1]); f.material_index = mi
        bmesh.ops.recalc_face_normals(self.bm, faces=list({f for r in rs for v in r for f in v.link_faces}))
        return rs
    def finish(self):
        bmesh.ops.remove_doubles(self.bm, verts=self.bm.verts, dist=1e-5)
        uv = self.bm.loops.layers.uv.new("UVMap")
        for f in self.bm.faces:   # box projection in metres, packed into 0..1 by the uv scale
            n = f.normal; ax = max(range(3), key=lambda k: abs(n[k]))
            for l in f.loops:
                c = l.vert.co; u, v = ((c.y, c.z), (c.x, c.z), (c.x, c.y))[ax]
                l[uv].uv = (u / self.uv + 0.5, v / self.uv + 0.5)
        me = bpy.data.meshes.new(self.name); self.bm.to_mesh(me); self.bm.free()
        for m in self.mats: me.materials.append(material(m))
        ob = bpy.data.objects.new(self.name, me); bpy.context.scene.collection.objects.link(ob)
        me.color_attributes.new("Col", "BYTE_COLOR", "CORNER")
        me.color_attributes.active_color = me.color_attributes["Col"]
        for c in me.color_attributes["Col"].data: c.color = (1, 1, 1, 1)
        return ob

def inside(poly, x, z, pad=0.0):
    """Point in polygon (even-odd), optionally `pad` metres clear of every edge."""
    c = False
    for i in range(len(poly)):
        (xi, zi), (xj, zj) = poly[i], poly[i - 1]
        if (zi > z) != (zj > z) and x < (xj - xi) * (z - zi) / (zj - zi) + xi: c = not c
    if not c or not pad: return c
    for i in range(len(poly)):
        (ax, az), (bx, bz) = poly[i - 1], poly[i]
        dx, dz = bx - ax, bz - az; L = dx * dx + dz * dz or 1
        t = max(0, min(1, ((x - ax) * dx + (z - az) * dz) / L))
        if math.hypot(x - ax - dx * t, z - az - dz * t) < pad: return False
    return True

def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)

def bake_ao(objs, occluders=(), distance=1.2):
    """Cycles ambient occlusion into each object's vertex colours, kept between 0.4 and 1 so nothing goes black."""
    scn = bpy.context.scene; scn.render.engine = "CYCLES"; scn.cycles.device = "CPU"; scn.cycles.samples = SAMPLES
    if not scn.world: scn.world = bpy.data.worlds.new("World")
    scn.world.light_settings.distance = distance
    scn.render.bake.target = "VERTEX_COLORS"
    for o in objs:
        for x in bpy.context.scene.objects: x.hide_render = x not in (o, *occluders)
        bpy.ops.object.select_all(action="DESELECT"); o.select_set(True); bpy.context.view_layer.objects.active = o
        bpy.ops.object.bake(type="AO")
        for c in o.data.color_attributes["Col"].data:
            v = .4 + .6 * c.color[0]; c.color = (v, v, v, 1)
    for x in bpy.context.scene.objects: x.hide_render = False

def export(ob, out):
    path = os.path.join(out, f"{ob.name}.glb")
    bpy.ops.object.select_all(action="DESELECT"); ob.select_set(True); bpy.context.view_layer.objects.active = ob
    bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", use_selection=True, export_apply=True, export_yup=True,
                              export_cameras=False, export_lights=False, export_animations=False, export_texcoords=True,
                              export_normals=True, export_vertex_color="ACTIVE", export_image_format="NONE",
                              export_materials="EXPORT")
    return path

def export_all(built, here, out, blend, inputs, tag):
    """Export, quantize and report every built object; save the .blend; write build.json beside the script.
    `inputs` are paths relative to `here` whose fingerprints the app's tests compare (plan, script, this kit)."""
    os.makedirs(out, exist_ok=True)
    sys.path.insert(0, KIT); from quantize_glb import quantize
    report = {}
    for name, ob in built.items():
        path = export(ob, out); raw = os.path.getsize(path); quantize(path)
        tris = sum(len(pg.vertices) - 2 for pg in ob.data.polygons)
        report[name] = {"triangles": tris, "bytesRaw": raw, "bytes": os.path.getsize(path), "materials": [m.name for m in ob.data.materials]}
        print(f"{tag} {name} triangles={tris} raw={raw} quantized={os.path.getsize(path)}")
    bpy.context.preferences.filepaths.save_version = 0   # no .blend1 backup next to the source
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(here, blend))
    sha = lambda f: hashlib.sha256(open(os.path.join(here, f), "rb").read().replace(b"\r\n", b"\n")).hexdigest()
    json.dump({"inputs": {f: sha(f) for f in inputs}, "assets": report}, open(os.path.join(here, "build.json"), "w"), indent=1, sort_keys=True)
