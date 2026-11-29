"""Business Operations HQ and its Vendor & Supplier Hub annex (Khaneil, 2026-11-24).

Builds the editable Blender source (.blend) and the runtime GLB the map loads
(public/models/map/business-operations-hq.glb). Reference: the HQ concept board
(green glass and warm stone mid-rise, central atrium, gold accents, terraces, lobby)
in docs/business-operations-hq/.

Units are Atlas map units. The origin is the centre of the HQ footprint at ground level;
Blender -Y is the map's +z (the street side), so the lobby faces -Y. Every part joins into
one mesh per material per building, so the whole model costs about a dozen draw calls.
Object names start with `hq_` (Business Operations HQ) or `annex_` (Vendor & Supplier Hub,
including the covered walkway); the map gives each prefix its own click target.

Run:  blender --background --python assets/business-operations-hq/build_business_operations_hq.py -- <out_dir>
  or: python -c "import bpy" with the bpy module (same script, `python <script> <out_dir>`).
"""
import math, os, sys
import bpy, bmesh

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else sys.argv[1:]
OUT = os.path.abspath(argv[0] if argv else os.path.join(os.path.dirname(__file__), "out"))
os.makedirs(OUT, exist_ok=True)

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

# ---- Palette (concept board). Metals stay low: the map has no environment map, so a fully
# metallic gold or glass renders near black there. -------------------------------------------------------------
def material(name, color, metal=0.0, rough=0.5, emit=None, strength=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    p = m.node_tree.nodes["Principled BSDF"]
    p.inputs["Base Color"].default_value = (*color, 1)
    p.inputs["Metallic"].default_value = metal
    p.inputs["Roughness"].default_value = rough
    if emit:
        p.inputs["Emission Color"].default_value = (*emit, 1)
        p.inputs["Emission Strength"].default_value = strength
    return m

WINDOW_TILE = None

def window_tile():
    """4 bays x 4 storeys, 32 px a cell, Blender rows bottom-up: spandrel, clear glass, lit ceiling, mullion."""
    global WINDOW_TILE
    if WINDOW_TILE: return WINDOW_TILE
    N, C = 128, 32
    img = bpy.data.images.new("boh_window_tile", N, N)
    px = []
    lin = lambda h: srgb(h)
    # Nov 24: like the atrium front, clear pale-green glass in a bronze grid (bronze transom at each floor).
    # Nov 24 (unitized curtain wall): low-E green-gray glass, slim dark-bronze mullions and stack joints.
    span, line, mull, ceil, dot = lin("#3d2c1e"), lin("#3d2c1e"), lin("#3d2c1e"), lin("#c9d3cf"), lin("#c9d3cf")
    lo, hi = lin("#71867f"), lin("#b9c8c2")                                 # green-gray glass
    for y in range(N):
        cy = y % C
        for x in range(N):
            cx = x % C
            if cx < 2: c = mull
            elif cy < 3: c = span
            elif cy < 4: c = line
            elif cy >= 28: c = dot if cy == 30 and cx in (9, 10, 22, 23) else ceil
            else:
                t = (cy - 4) / 24 * 0.7 + cx / C * 0.3
                c = tuple(lo[i] + (hi[i] - lo[i]) * t for i in range(3))
                if 8 <= (cx + cy // 2) % 32 <= 11: c = tuple(min(1, v + 0.12) for v in c)   # sky reflection streak
                if cx == 16: c = mull                                                     # slim mid-bay mullion
            px += [*c, 1]
    img.pixels = px
    img.pack()                                                              # keep it in the .blend (it is not exported)
    WINDOW_TILE = img
    return img

def clear_glass(name, color, alpha):
    """See-through glass (glTF alphaMode BLEND): the atrium front and the walkway glazing."""
    m = material(name, color, metal=0.1, rough=0.05)
    m.node_tree.nodes["Principled BSDF"].inputs["Alpha"].default_value = alpha
    m.surface_render_method = "BLENDED"
    return m

def curtain_material(name, tint):
    m = material(name, tint, metal=0.2, rough=0.18)
    nt = m.node_tree; tex = nt.nodes.new("ShaderNodeTexImage"); tex.image = window_tile()
    nt.links.new(tex.outputs["Color"], nt.nodes["Principled BSDF"].inputs["Base Color"])
    return m

def srgb(h):
    h = h.lstrip("#"); c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c)

MAT = {
    "atrium": material("boh_atrium_glass", srgb("#2f6e5a"), metal=0.15, rough=0.1, emit=srgb("#ffd79a"), strength=0.06),
    "stone": material("boh_warm_stone", srgb("#efe3c8"), rough=0.6),                 # warm ivory
    "bronze": material("boh_bronze", srgb("#b8975f"), metal=0.35, rough=0.32),     # champagne bronze: fins, frames, transoms (Nov 24)
    "gold": material("boh_gold", srgb("#d4a94c"), metal=0.35, rough=0.35),
    "green": material("boh_terrace_green", srgb("#5f9a3c"), rough=0.9),
    "frame": material("boh_dark_frame", srgb("#163b31"), metal=0.3, rough=0.45),
    "glow": material("boh_lobby_glow", srgb("#f3d9a6"), emit=srgb("#ffcf86"), strength=1.2),
    # Curtain wall (Khaneil 2026-11-24): clear glass with the lit interior showing through and a sky reflection,
    # slim bronze mullions and a white slab line at each floor. The map paints the same window tile on a canvas at runtime (src/views/map3d/bohTextures.ts), because
    # the site's CSP blocks images embedded in a GLB; here the tile is only for the .blend preview and is not exported.
    "curtain": curtain_material("boh_curtain_glass", (1, 1, 1)),
    "clear": clear_glass("boh_clear_glass", srgb("#a6d9c6"), 0.36),       # lighter green-tinted glass: the atrium reads as a glass volume
    # Grounds: garage, loading yard, service lane, vehicles and planting.
    "asphalt": material("boh_asphalt", srgb("#43484a"), rough=0.92),
    "concrete": material("boh_concrete", srgb("#cfcbc1"), rough=0.85),
    "paint": material("boh_line_paint", srgb("#f4f1e6"), rough=0.6),
    "leaf": material("boh_leaf_deep", srgb("#3f7d36"), rough=0.9),
    "pine": material("boh_conifer", srgb("#2c5f37"), rough=0.9),
    "shrub": material("boh_shrub", srgb("#4c8a3a"), rough=0.95),
    "bloom": material("boh_bloom", srgb("#e59aa8"), rough=0.8),
    "jacaranda": material("boh_jacaranda", srgb("#9b74c9"), rough=0.85),
    "oak": material("boh_office_oak", srgb("#c49a6c"), rough=0.6),
    "water": material("boh_pool_water", srgb("#4fb3c2"), metal=0.1, rough=0.06, emit=srgb("#5fc6d4"), strength=0.12),  # reflecting pool           # Atlas office desks (office/palette.ts)
    "white": material("boh_vehicle_white", srgb("#eef0ec"), rough=0.4),
    "red": material("boh_vehicle_red", srgb("#a8483b"), rough=0.45),
    "blue": material("boh_vehicle_blue", srgb("#3f6290"), rough=0.45),
    "tire": material("boh_tire", srgb("#202224"), rough=0.9),
}

parts = {}  # (building, material) -> list of objects

def box(building, mat, x0, x1, y0, y1, z0, z1):
    """Axis-aligned box from min/max corners (map units)."""
    bpy.ops.mesh.primitive_cube_add(size=1, location=((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2))
    o = bpy.context.active_object
    o.scale = (abs(x1 - x0), abs(y1 - y0), abs(z1 - z0))
    o.data.materials.append(MAT[mat])
    parts.setdefault((building, mat), []).append(o)
    return o

def rbox(building, mat, x0, x1, y0, y1, z0, z1, r, seg=3, storey=None, cut=None):
    """Box with rounded vertical corners (radius r, seg facets each), like the reference's curved glass corners.
    The corner facets are smooth-shaded (they share vertices, so the GLB stays small); the flat sides and top stay flat.
    Curtain-wall boxes get window UVs that run round the perimeter: panes wrap the curved corners evenly instead of
    stretching, the bay width is fitted so a whole number of bays closes the loop (no seam), and a mullion sits on
    the front's centre line. One texture tile is 4 bays across and 4 storeys up."""
    if mat == "stone": seg = min(seg, 2)                                     # thin bands: two facets a corner are enough
    pts = []
    for cx, cy, a0 in ((x1 - r, y1 - r, 0), (x0 + r, y1 - r, 90), (x0 + r, y0 + r, 180), (x1 - r, y0 + r, 270)):
        for k in range(seg + 1):
            a = math.radians(a0 + 90 * k / seg); pts.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    bm = bmesh.new()
    bot = [bm.verts.new((x, y, z0)) for x, y in pts]; top = [bm.verts.new((x, y, z1)) for x, y in pts]
    for i in range(len(pts)):
        j = (i + 1) % len(pts); f = bm.faces.new((bot[i], bot[j], top[j], top[i]))
        f.smooth = (i % (seg + 1)) != seg                                   # the last face of each corner run is a flat side
    bm.faces.new(top).smooth = False; bm.faces.new(list(reversed(bot))).smooth = False
    if mat.startswith("curtain"):
        storey = storey or F
        n = len(pts); s = [0.0]
        for i in range(1, n + 1): s.append(s[-1] + math.dist(pts[i - 1], pts[i % n]))
        L = s[-1]; bays = max(4, round(L)); bay = L / bays                  # about 1.0 map unit, as in the reference
        f0 = 3 * (seg + 1) - 1                                              # the front side (y0), running +x
        origin = s[f0] + ((x0 + x1) / 2 - pts[f0][0])                       # front centre
        uvl = bm.loops.layers.uv.new("UVMap"); bm.verts.index_update(); bm.faces.ensure_lookup_table()
        for fi, f in enumerate(bm.faces):
            for lp in f.loops:
                if fi >= n: lp[uvl].uv = (.3, .5); continue                 # top and bottom sit under caps
                vi = lp.vert.index % n
                si = L if (fi == n - 1 and vi == 0) else s[vi]              # the closing side ends at L, not 0
                lp[uvl].uv = ((si - origin) / bay / 4, lp.vert.co.z / (4 * storey))
    me = bpy.data.meshes.new("rbox"); bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new("rbox", me); scene.collection.objects.link(o); me.materials.append(MAT[mat])
    # `cut` = (cx0, cx1, cy0, cy1): a vertical opening carved out of the box (the atrium through the tower), done
    # after the perimeter UVs so the facade's window grid stays continuous round the corners.
    if cut:
        cx0, cx1, cy0, cy1 = cut
        bpy.ops.mesh.primitive_cube_add(size=1, location=((cx0 + cx1) / 2, (cy0 + cy1) / 2, (z0 + z1) / 2))
        cutter = bpy.context.active_object; cutter.scale = (cx1 - cx0, cy1 - cy0, z1 - z0 + .2)
        mod = o.modifiers.new("atrium", "BOOLEAN"); mod.operation = "DIFFERENCE"; mod.solver = "EXACT"; mod.object = cutter
        bpy.context.view_layer.objects.active = o
        with bpy.context.temp_override(object=o, active_object=o, selected_objects=[o]):
            bpy.ops.object.modifier_apply(modifier=mod.name)
        bpy.data.objects.remove(cutter, do_unlink=True)
        o.data.materials.clear(); o.data.materials.append(MAT[mat])
        if mat.startswith("curtain") and o.data.uv_layers:            # the atrium's side and back walls: windows too
            uv = o.data.uv_layers[0].data
            for poly in o.data.polygons:
                c = poly.center
                side = abs(poly.normal.x) > .5 and abs(abs(c.x) - max(abs(cx0), abs(cx1))) < .02 and cy0 < c.y < cy1
                back = abs(poly.normal.y) > .5 and abs(c.y - cy1) < .02 and cx0 < c.x < cx1
                if side or back:
                    for li in poly.loop_indices:
                        v = o.data.vertices[o.data.loops[li].vertex_index].co
                        uv[li].uv = ((v.y if side else v.x) / 4.0, v.z / (4 * (storey or F)))
    parts.setdefault((building, mat), []).append(o); return o

def cyl(building, mat, x, y, z0, z1, r, n=8):
    bpy.ops.mesh.primitive_cylinder_add(vertices=n, radius=r, depth=z1 - z0, location=(x, y, (z0 + z1) / 2))
    o = bpy.context.active_object; o.data.materials.append(MAT[mat])
    for poly in o.data.polygons: poly.use_smooth = abs(poly.normal.z) < .5   # round sides share vertices; caps stay flat
    parts.setdefault((building, mat), []).append(o); return o

def blob(building, mat, x, y, z, r, sz=1.0, sub=1):
    """Low-poly canopy or shrub: an icosphere, squashed by sz."""
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=sub, radius=r, location=(x, y, z))
    o = bpy.context.active_object; o.scale = (1, 1, sz); o.data.materials.append(MAT[mat])
    o.data.polygons.foreach_set("use_smooth", [True] * len(o.data.polygons))   # soft foliage; shared vertices keep the GLB small
    parts.setdefault((building, mat), []).append(o); return o

def tree(building, x, y, z, s=1.0, leaf="green"):
    cyl(building, "frame", x, y, z, z + 0.28 * s, 0.035 * s, 3)
    blob(building, leaf, x, y, z + 0.42 * s, 0.26 * s)

def big_tree(building, x, y, s=1.0, leaf="leaf"):
    """Two-lobed street tree, taller than the terrace trees."""
    cyl(building, "frame", x, y, 0, 0.42 * s, 0.045 * s, 5)
    blob(building, leaf, x, y, 0.62 * s, 0.32 * s, 0.9)
    blob(building, leaf, x + 0.13 * s, y - 0.08 * s, 0.82 * s, 0.22 * s)

def pine(building, x, y, s=1.0):
    cyl(building, "frame", x, y, 0, 0.16 * s, 0.035 * s, 5)
    for k, (r, h) in enumerate(((0.24, 0.42), (0.18, 0.36), (0.11, 0.3))):
        z0 = 0.12 * s + k * 0.2 * s
        bpy.ops.mesh.primitive_cone_add(vertices=7, radius1=r * s, depth=h * s, location=(x, y, z0 + h * s / 2))
        o = bpy.context.active_object; o.data.materials.append(MAT["pine"])
        for poly in o.data.polygons: poly.use_smooth = abs(poly.normal.z) < .9    # soft cone sides share vertices
        parts.setdefault((building, "pine"), []).append(o)

def shrub(building, x, y, s=1.0, flowers=False):
    """Clipped shrub; a flowering one is drawn in blossom pink (one blob either way)."""
    blob(building, "bloom" if flowers else "shrub", x, y, 0.07 * s, 0.13 * s, 0.75)

def hedge(building, x0, x1, y0, y1, h=0.16):
    box(building, "shrub", x0, x1, y0, y1, 0, h)

def torus(building, mat, x, y, z, R, r, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_torus_add(major_radius=R, minor_radius=r, major_segments=16, minor_segments=4, location=(x, y, z), rotation=rot)
    o = bpy.context.active_object; o.data.materials.append(MAT[mat])
    o.data.polygons.foreach_set("use_smooth", [True] * len(o.data.polygons))
    parts.setdefault((building, mat), []).append(o)

# ---- Business Operations HQ --------------------------------------------------------------
F = 0.7                        # storey height
# Nov 25 (Khaneil: "enlarge it"): the Center grows GROW toward its front street, into the ground the street's move
# (financialPlan.ts STREET_SHIFT, the same 1.45) freed. Its front faces, atrium front, plaza, garden court, operations
# wing front and service lanes all come forward GROW; the bodies behind them (podium wings, tower, both wing blocks,
# the operations wing's east leg and podium link, the west road) lengthen to meet them. The back of the plot, the
# Vendor & Supplier Hub, its walkway, the garage, the yard, the skybridge and the bridge link stay where they were.
# The grown front numbers below are written out (businessHqPlan.ts BOH_GROW; tests read them here).
GROW = 1.45
PW, PD, PH = 9.6, 6.0 + 2 * GROW, 3 * F   # podium: width (x), depth (y; its front is -PD / 2, grown Nov 25), height
TW, TD, TY = 7.2, 6.2, 1.5     # tower: width (wide, as in the concept front elevation), depth and offset of its back part
PB = 5.6                       # podium back (Khaneil 2026-11-24: "utilize the empty space behind the building")
# Tower heights (Khaneil, Nov 25: "have the exterior height design look more like this", the interior's open cutaway):
# a broad mid-rise, the tower only a little above the wings. Storeys over the podium for the lower tier and the roof;
# businessHqPlan.ts BOH_HEIGHTS holds the same numbers and a test reads them here.
LOWER_TIER, TOWER = 3, 6
TOP = PH + TOWER * F           # tower roof (6 storeys over the podium)
H = "hq"

# Podium (Atlas HQ concept, Khaneil 2026-11-24): stepped, not one flat mass. A three-storey rear block runs the
# full width under the tower; two-storey front wings step forward on either side of the atrium, leaving the
# atrium open to the ground. Rounded corners, white roof bands, gold fins, planted terraces on both steps.
PR = .6                                                                     # rear block corner radius
WR = .45                                                                    # wing corner radius
RY0 = -1.7                                                                  # rear block front face (the atrium's back)
WX0, WX1, WY1 = 1.75, PW / 2 - .4, -1.5                                      # wing x span (each side) and back edge
rbox(H, "curtain", -PW / 2 + .05, PW / 2 - .05, RY0, PB - .05, 0, PH, PR - .05)
rbox(H, "stone", -PW / 2 - .04, PW / 2 + .04, RY0 - .04, PB + .04, PH - .02, PH + .12, PR + .04)   # rear roof band
for sx in (-1, 1):
    x0, x1 = sorted((sx * WX0, sx * WX1))
    rbox(H, "curtain", x0, x1, -PD / 2 + .05, WY1, 0, 2 * F, WR)
    rbox(H, "stone", x0 - .04, x1 + .04, -PD / 2 + .01, WY1, 2 * F - .02, 2 * F + .12, WR + .04)       # wing roof band
    # (The podium's fins are the runtime champagne blades on every other bay line, bohWindowFrames.ts, since Nov 24;
    # the boxes that used to stand here doubled them and went to make room for the operations wing.)
    box(H, "shrub", x0 + .15, x1 - .15, -PD / 2 - .32, -PD / 2 - .08, .03, .2)            # planted edge at the wing's foot
    # Wing terrace (2nd-floor roof): planter edge, a small tree, two cafe umbrellas, glass balustrade.
    zt = 2 * F + .12
    tx0, tx1 = sorted((sx * (TW / 2 + .05), sx * WX1))                     # the part of the wing roof beside the tower
    box(H, "green", tx0 + .1, tx1 - .1, -PD / 2 + .12, -PD / 2 + .32, zt, zt + .12)
    for x in (sx * 4.05,):
        cyl(H, "frame", x, -2.1, zt, zt + .3, .015, 5)
        bpy.ops.mesh.primitive_cone_add(vertices=8, radius1=.22, depth=.1, location=(x, -2.1, zt + .33))
        o = bpy.context.active_object; o.data.materials.append(MAT["stone"]); parts.setdefault((H, "stone"), []).append(o)
        box(H, "gold", x - .12, x + .12, -2.22, -1.98, zt, zt + .1)          # table
    box(H, "atrium", tx0 + .05, tx1 - .1, -PD / 2 + .02, -PD / 2 + .05, zt, zt + .2)
    # Rear terrace (3rd-floor roof, either side of the tower): planters, trees, parapet.
    zr = PH + .12
    cx = sx * (PW / 2 - .55)                                                # the strip beside the wider tower
    box(H, "green", cx - .3, cx + .3, RY0 + .12, RY0 + .4, zr, zr + .14)
    box(H, "green", sx * PW / 2 - sx * .22 - .14, sx * PW / 2 - sx * .22 + .14, RY0 + .5, PB - .5, zr, zr + .14)
    tree(H, sx * (PW / 2 - .5), 3.6, zr, .8, "leaf"); tree(H, sx * (PW / 2 - .5), 4.9, zr, .85)
    tree(H, cx, RY0 + .9, zr, .8); tree(H, cx - sx * .3, -.1, zr, .75, "leaf"); tree(H, sx * (PW / 2 - .5), 2.4, zr, .8)
    box(H, "atrium", x0 + .3, x1 - .3, RY0 - .02, RY0 + .01, zr, zr + .22)

# Tower: emerald curtain wall with rounded corners (the window grid and white slab lines are the curtain tile),
# a white band at its base, a deep white cornice under a set-back top floor, and a white roof overhang.
ty0, ty1 = TY - TD / 2, TY + TD / 2
TR = .5                                                                     # tower corner radius
# Stepped like the reference sheet: a five-storey lower tier, a planted step, a narrower upper tier (set in at
# the sides and back; the front stays behind the atrium), the cornice, and the set-back top floor.
# Rear roof garden on the deeper podium, behind the tower: planters, trees, a gold pergola and seating.
zr = PH + .12
box(H, "green", -TW / 2 + .2, TW / 2 - .2, PB - .35, PB - .15, zr, zr + .14)
for x in (-2.8, -1.2, 1.2, 2.8):
    tree(H, x, 5.15, zr, .85, "jacaranda" if abs(x) < 2 else "green")
for x in (-.55, .55):                                                       # pergola posts and slats
    box(H, "gold", x - .03, x + .03, 4.85, 4.91, zr, zr + .6); box(H, "gold", x - .03, x + .03, 5.3, 5.36, zr, zr + .6)
for y in (4.85, 5.08, 5.31):
    box(H, "gold", -.65, .65, y - .02, y + .02, zr + .6, zr + .64)
box(H, "stone", -.5, .5, 5.0, 5.2, zr, zr + .1)                             # bench under it

# Concept diagram front elevation: the green-glass tower comes forward to the podium front (FY) and wraps the
# atrium, which is carved out of it (rbox `cut`), so the front reads as a wide glass facade with the stone-framed
# atrium in the middle. The lower tier starts on the wings' roofs (two storeys), so nothing floats above them.
T1 = PH + LOWER_TIER * F                                                    # top of the lower tier
S2 = .8                                                                     # upper tier inset (sides and back; concept pass: a clear step)
S2F = .35                                                                   # and at the front, beside the atrium frame
FY = -2.9 - GROW                                                            # tower front (grown Nov 25)
tx2, ty2 = TW / 2 - S2, ty1 - S2                                            # upper tier half-width and back face
ATRIUM_CUT = (-1.5, 1.5, FY - .3, ty0)                                      # x0, x1, y0, y1 of the atrium void
rbox(H, "curtain", -TW / 2 + .05, TW / 2 - .05, FY, ty1 - .05, 2 * F, T1, TR - .05, cut=ATRIUM_CUT)
rbox(H, "stone", -TW / 2 - .05, TW / 2 + .05, FY - .05, ty1 + .05, T1, T1 + .12, TR + .05, cut=ATRIUM_CUT)   # step band
rbox(H, "curtain", -tx2 + .05, tx2 - .05, FY + S2F, ty2 - .05, T1 + .12, TOP - F, TR - .05, cut=ATRIUM_CUT)
rbox(H, "stone", -tx2 - .1, tx2 + .1, FY + S2F - .1, ty2 + .1, TOP - F, TOP - F + .14, TR + .1, cut=ATRIUM_CUT)    # cornice
rbox(H, "curtain", -tx2 + .2, tx2 - .2, FY + S2F + .2, ty2 - .2, TOP - F + .14, TOP, TR - .2, cut=ATRIUM_CUT)      # set-back top floor
for sx in (-1, 1):                                                          # step terraces: planters and trees
    box(H, "green", sx * (TW / 2 - .2) - .1, sx * (TW / 2 - .2) + .1, FY + .4, ty1 - .4, T1 + .12, T1 + .24)
    for y in (FY + 1.0, ty0 + 2.8, ty0 + 4.8):
        blob(H, "leaf", sx * (TW / 2 - .22), y, T1 + .36, .17)
box(H, "green", -tx2, tx2, ty1 - .3, ty1 - .1, T1 + .12, T1 + .24)
for sx in (-1, 1):                                                          # front step: planters beside the atrium frame
    box(H, "green", sx * 2.2, sx * (TW / 2 - .35), FY + .02, FY + .22, T1 + .12, T1 + .26)
    blob(H, "leaf", sx * (TW / 2 - .7), FY + .12, T1 + .4, .16)

# Central atrium: an open, full-height glass hall framed in warm stone. See-through front glass with gold fins and
# slim bronze transoms; inside, a warm lit lobby wall, planted balconies every two storeys against the tower's
# glass, and the hanging gold rings. Two stone pylons and a stone crown with the emblem frame it.
AX, AY0, AY1 = 1.5, -PD / 2 - .05, ty0
# Walk-in doorway (Khaneil 2026-11-24: agents walk in): an open opening in the front glass, sized to the agent
# figures with room to spare (DOOR_W x DOOR_H; agents need 0.25 x 0.41, agentBody.ts). Matches BOH_ENTRANCE.door.
DOOR_W, DOOR_H = .6, .62
box(H, "clear", -AX, -DOOR_W / 2, AY0, AY0 + .03, .02, DOOR_H)                            # front glass, left of the door
box(H, "clear", DOOR_W / 2, AX, AY0, AY0 + .03, .02, DOOR_H)                              # right of the door
box(H, "clear", -AX, AX, AY0, AY0 + .03, DOOR_H + .04, TOP)                                # above it
for sx in (-1, 1):                                                                       # bronze door frame
    box(H, "bronze", sx * DOOR_W / 2 - .02, sx * DOOR_W / 2 + .02, AY0 - .02, AY0 + .05, 0, DOOR_H + .04)
box(H, "bronze", -DOOR_W / 2 - .02, DOOR_W / 2 + .02, AY0 - .02, AY0 + .05, DOOR_H, DOOR_H + .04)
box(H, "stone", -AX, AX, AY1 - .04, AY1, 0, .9)                                          # lobby wall (office cream)
box(H, "glow", -AX, AX, AY1 - .04, AY1, .9, TOP)                                        # warm lit atrium back wall, full height (concept: a glowing glass hall)
box(H, "stone", -AX, AX, AY0, AY1, 0, .04)                                              # lobby floor
LEVELS = [1.4 * k for k in range(1, 8)]                                                 # every two storeys up the atrium
for z in LEVELS:                                                                         # planted balconies
    box(H, "stone", -AX + .05, AX - .05, AY1 - .42, AY1, z - .05, z)
    box(H, "green", -AX + .1, AX - .1, AY1 - .42, AY1 - .32, z, z + .1)
for x, z in ((-.9, 1.4), (.8, 4.2), (-.6, 7.0), (.7, 9.8)):
    blob(H, "leaf", x, AY1 - .25, z + .22, .17)
# (The balconies' office desks live in the interior view, BusinessHqInterior, to keep this GLB under budget.)
for z in LEVELS:                                                                         # bronze transoms on the front
    box(H, "bronze", -AX, AX, AY0 - .03, AY0, z - .015, z + .015)
for x in [-1.0, -.5, 0.0, .5, 1.0]:                                                     # gold fins (clear of the doorway)
    box(H, "bronze", x - .025, x + .025, AY0 - .06, AY0, DOOR_H + .04 if abs(x) < DOOR_W / 2 else 0, TOP)
PYW = .6                                                                    # stone frame (pylon) width: broad, as in the concept
REVEAL = .3                                                                 # how far the frame stands proud of the atrium glass (twice as deep, Nov 24)
# Nov 29 (Higgsfield concept, Khaneil's "enhance building designs"): the atrium's frame is a champagne-bronze portal,
# pylons and header alike, as in the concept render; same boxes, so the GLB stays within its budget.
for sx in (-1, 1):                                                          # gold pylons framing the atrium, up to the header
    box(H, "gold", sx * AX, sx * (AX + PYW), AY0 - REVEAL, FY + S2F + .05, 0, TOP + 1.2)
    for k in range(3):                                                      # bronze fins on the tower face beside the frame
        x = sx * (AX + PYW + .2 + .25 * k)
        box(H, "bronze", x - .03, x + .03, FY - .05, FY, 2 * F, T1)
# Crown (concept diagram, building section): a stone head with the emblem at the front, a stone rail at the back,
# and a glazed rooflight between them over the atrium on slim bronze ribs, so daylight falls into the atrium.
box(H, "gold", -AX - PYW, AX + PYW, AY0 - REVEAL, AY0 + .55, TOP + .1, TOP + 1.3)  # header block (gold portal), above the roofline
box(H, "stone", -AX - .05, AX + .05, AY1 - .05, AY1 + .15, TOP, TOP + .6)             # back rail
box(H, "clear", -AX, AX, AY0 + .45, AY1 - .05, TOP + .52, TOP + .55)                 # rooflight glass
for x in (-.75, 0.0, .75):
    box(H, "bronze", x - .025, x + .025, AY0 + .45, AY1 - .05, TOP + .5, TOP + .57)
box(H, "bronze", -AX, AX, (AY0 + AY1) / 2 + .15 - .025, (AY0 + AY1) / 2 + .15 + .025, TOP + .5, TOP + .57)
E0 = AY0 - REVEAL                                                           # the header's front face
box(H, "frame", -.42, .42, E0 - .05, E0, TOP + .35, TOP + 1.05)                          # emblem panel
box(H, "gold", -.3, .3, E0 - .08, E0 - .05, TOP + .5, TOP + .62)                         # emblem: three gold bars
box(H, "gold", -.24, .24, E0 - .08, E0 - .05, TOP + .66, TOP + .76)
box(H, "gold", -.18, .18, E0 - .08, E0 - .05, TOP + .8, TOP + .9)
box(H, "glow", -AX - PYW, AX + PYW, E0 - .015, E0, TOP + .12, TOP + .18)                # lit band under the header
# Hanging gold rings in the atrium void.
for z in (3.0, 5.6, 8.2):
    torus(H, "gold", 0, (AY0 + AY1) / 2, z, .7, .04)
# Entrance: the lobby glows through the open glass; a gold reception desk inside, the open doorway, a flush
# stone threshold (agents walk in level with the forecourt), and a gold canopy with a stone fascia on columns.
# Lobby furnished like the Atlas offices: a green rug, an oak reception desk with dark screens and a gold top,
# two lounge chairs and planters.
box(H, "frame", -.9, .9, AY0 + .45, AY1 - .2, .04, .05)                                  # rug
box(H, "oak", -.6, .6, AY1 - .9, AY1 - .7, .04, .16)                                     # reception desk
box(H, "gold", -.62, .62, AY1 - .92, AY1 - .68, .16, .18)
for x in (-.25, .25):
    box(H, "tire", x - .07, x + .07, AY1 - .74, AY1 - .72, .18, .26)
for sx in (-1, 1):
    box(H, "frame", sx * 1.05 - .12, sx * 1.05 + .12, AY0 + .35, AY0 + .6, .04, .12)        # lounge chair seat
    box(H, "frame", sx * 1.05 - .12, sx * 1.05 + .12, AY0 + .55, AY0 + .6, .12, .24)        # and back
    blob(H, "leaf", sx * 1.25, AY1 - .3, .2, .16)
box(H, "stone", -AX - .7, AX + .7, AY0 - .7, AY0, 0, .04)                               # threshold
box(H, "stone", -AX - .4, AX + .4, AY0 - 1.0, AY0 - .7, 0, .035)
box(H, "gold", -AX - .75, AX + .75, AY0 - 1.06, AY0, 1.24, 1.34)                         # canopy, deep enough to read as cover
box(H, "stone", -AX - .75, AX + .75, AY0 - 1.08, AY0 - .98, 1.14, 1.4)                   # canopy fascia (stops short of the pool rim)
for x in (-AX - .5, -.95, .95, AX + .5):
    box(H, "stone", x - .05, x + .05, AY0 - 1.03, AY0 - .93, 0, 1.14)

# Roof: stone parapet, terrace planting, a gold pergola and a dark plant room.
rbox(H, "stone", -tx2 + .12, tx2 - .12, ty0 + .12, ty2 - .12, TOP, TOP + .12, TR - .12)   # roof overhang
# Dark green rooftop block with a white frame, as in the reference.
box(H, "stone", .65, 2.15, ty0 + 2.45, ty0 + 4.6, TOP + .1, TOP + .18)
box(H, "frame", .75, 2.05, ty0 + 2.55, ty0 + 4.5, TOP + .18, TOP + .72)
box(H, "stone", .68, 2.12, ty0 + 2.48, ty0 + 4.57, TOP + .72, TOP + .8)
tree(H, -2.0, ty0 + 3.6, TOP + .1, .8, "jacaranda"); tree(H, 2.2, ty0 + 4.8, TOP + .1, .75)
for x, y in ((-2.3, ty0 + .9), (2.3, ty0 + .9), (-.9, ty0 + 4.8), (.4, ty0 + 4.8)):
    tree(H, x, y, TOP + .1, .7, "leaf")
box(H, "green", -2.2, -.4, ty0 + .3, ty0 + .7, TOP + .1, TOP + .28)
box(H, "green", -2.2, -1.8, ty0 + .7, ty2 - .4, TOP + .1, TOP + .28)
tree(H, -1.9, ty0 + 1.4, TOP + .1, .8); tree(H, -1.1, ty2 - .7, TOP + .1, .75)
for x in (-1.9, -.3):
    for y in (ty0 + 1.1, ty0 + 2.6):
        box(H, "gold", x - .04, x + .04, y - .04, y + .04, TOP + .1, TOP + .85)
for y in [ty0 + 1.1 + k * .5 for k in range(4)]:
    box(H, "gold", -2.05, -.15, y - .03, y + .03, TOP + .85, TOP + .9)

# Plaza (reference sheet): stone paving, a wide reflecting pool on the entrance axis with the gold ring sculpture,
# lavender beds with trees, benches and lit bollards. The agents' approach (BOH_ENTRANCE) runs between the
# building and the bollards and down the plaza's west edge, clear of all of it.
box(H, "stone", -PW / 2 - .4, PW / 2 + .4, -PD / 2 - 3.1, -PD / 2, 0, .03)
box(H, "stone", -1.9, 1.9, -PD / 2 - 2.55, -PD / 2 - 1.15, .03, .08)                     # pool rim (white stone)
box(H, "water", -1.8, 1.8, -PD / 2 - 2.45, -PD / 2 - 1.25, .03, .1)                     # turquoise water inside the rim
torus(H, "gold", 0, -PD / 2 - 1.85, .42, .3, .035, (math.pi / 2, 0, 0))
torus(H, "gold", 0, -PD / 2 - 1.85, .42, .3, .035, (math.pi / 2, 0, math.pi / 2))
for sx in (-1, 1):                                                          # lawns with lavender rows toward the street
    box(H, "green", sx * 2.1 - .3 if sx > 0 else -4.6, 4.6 if sx > 0 else sx * 2.1 + .3, -PD / 2 - 3.05, -PD / 2 - 2.45, .03, .07)
    for k in range(3):
        x0 = sx * (2.1 + .85 * k + .1); x1 = sx * (2.1 + .85 * k + .7)
        box(H, "jacaranda", min(x0, x1), max(x0, x1), -PD / 2 - 2.95, -PD / 2 - 2.55, .07, .15)
    for x in (2.7, 3.75):
        box(H, "green", sx * x - .45, sx * x + .45, -PD / 2 - 2.2, -PD / 2 - 1.2, .03, .15)
        tree(H, sx * x, -PD / 2 - 1.7, .15, .9, "jacaranda" if x < 3 else "green")
        for dx in (-.25, .25):                                               # lavender
            blob(H, "jacaranda", sx * x + dx, -PD / 2 - 1.4, .19, .12, .55)
        box(H, "stone", sx * x - .2, sx * x + .2, -PD / 2 - 2.8, -PD / 2 - 2.68, .03, .1)  # bench
    for x in (1.3, 3.2):                                                     # lit bollards
        cyl(H, "glow", sx * x, -PD / 2 - .95, .03, .2, .03, 6)
        cyl(H, "glow", sx * x, -PD / 2 - 2.8, .03, .2, .03, 6)

# ---- Vendor & Supplier Hub annex + covered walkway -----------------------------------------
A = "annex"
AXC, AYC, AW, AD, AF = 9.7, -1.2, 3.4, 3.2, 0.75   # centre (x, y), width, depth, storey
AH = 2 * AF
ax0, ax1, ay0, ay1 = AXC - AW / 2, AXC + AW / 2, AYC - AD / 2, AYC + AD / 2
AR = .45                                                                    # annex corner radius
rbox(A, "curtain", ax0 + .05, ax1 - .05, ay0 + .05, ay1 - .05, 0, AH, AR - .05, storey=AF)
for i in range(3):
    z = i * AF
    rbox(A, "stone", ax0 - .04, ax1 + .04, ay0 - .04, ay1 + .04, z - (.05 if i else 0), z + .08, AR + .04)
rbox(A, "stone", ax0 - .06, ax1 + .06, ay0 - .06, ay1 + .06, AH, AH + .22, AR + .06)   # deep white roof band
for x in [ax1 - 1.25 + k * .18 for k in range(5)]:
    box(A, "bronze", x - .04, x + .04, ay0 - .1, ay0 - .03, .08, AH)                     # bronze fin panel
box(A, "gold", ax0 + .3, ax0 + 1.5, ay0 - .5, ay0, .75, .8)                              # entrance canopy
box(A, "green", ax0 + .2, ax1 - .2, ay0 + .2, ay1 - .2, AH + .22, AH + .3)               # green roof
box(A, "frame", AXC - .6, AXC + .6, AYC - .35, AYC + .55, AH + .3, AH + .48)            # skylight
tree(A, ax0 - .5, ay0 - .5, 0, .9)                          # (its east twin made way for the operations wing)
# Covered walkway at first-floor level from the HQ podium's east face to the annex.
wx0, wx1, wy = PW / 2, ax0, AYC
box(A, "stone", wx0, wx1, wy - .4, wy + .4, .7, .8)
box(A, "clear", wx0, wx1, wy - .36, wy + .36, .8, 1.32)                             # see-through glazing
box(A, "stone", wx0, wx1, wy - .3, wy + .3, .8, .82)                                     # walkway floor
box(A, "frame", wx0, wx1, wy - .42, wy + .42, 1.32, 1.42)
for x in [wx0 + .8, wx1 - .8]:
    box(A, "stone", x - .1, x + .1, wy - .1, wy + .1, 0, .7)

# ---- Grounds (Khaneil, 2026-11-24): parking garage, loading yard with trucks, service lane, gardens --------
# Everything stays on the HQ's own plot: west of the perimeter railway (lot edge at x = 12.55), south of the
# plot's back edge (y = 5.5) and north of its street edge (y = -10.95 since the street moved, Nov 25). No building moves. Vehicles match the
# map's traffic scale (a sedan is 0.4 x 0.2, a semi about 1.1 long). Parts that serve the Vendor & Supplier
# Hub (the yard, its trucks and the lane) carry the `annex_` prefix; the garage and gardens belong to the HQ.
G = BOH_GROUNDS = {
    "garage": (5.2, 8.7, 1.3, 5.2),     # x0, x1, y0, y1
    "yard": (8.8, 12.45, 0.45, 6.1),
    "lane_x": (11.7, 12.45),             # north-south leg, east of the annex
    "lane_y": (-9.025, -8.275),          # east-west leg from x = 2.8, continuing the street connection (centre y = -8.65, Nov 25)
    "lane_west": (-11.9, -11.05),        # service road up the west side (x0, x1), beyond the Investment Operations wing
    "lane_back": (6.1, 6.95),            # and along the strip behind the plot (y0, y1), behind the garage, into the yard
}

# The operations wing's footprints (model space x0, x1, y0, y1; see the wing below). Matches BOH_MODEL.opsWing.
OW = {
    "front": (5.8, 11.4, -7.75, -6.55),     # four-storey leg along the front street
    "east": (9.9, 11.4, -7.75, -2.95),     # five-storey leg up the east lane
    "landing": -2.3,                      # its upper floors run on to here, over the annex's front edge
    "podium": (4.4, 5.8, -7.75, -1.6),     # one-storey podium joining it to the HQ
    "bridge": (3.3, 9.9, -2.85, -2.4, 2.2, 2.75),   # skybridge x0, x1, y0, y1, deck, roof
}

VEHICLES = {"garageCars": 0, "boxTrucks": 0, "semis": 0}   # must match BOH_GROUNDS.vehicles in businessHqPlan.ts

def car(building, x, y, z, along_x=True, paint="white"):
    """Parked sedan at the map's traffic scale: 0.4 long, 0.2 wide."""
    VEHICLES["garageCars"] += 1
    # One box: at the garage's viewing distance a separate glass cabin is invisible but costs bytes.
    L, W = (0.4, 0.2) if along_x else (0.2, 0.4)
    box(building, paint, x - L / 2, x + L / 2, y - W / 2, y + W / 2, z + .02, z + .1)

def box_truck(building, x, y, heading, livery="frame"):
    """Box truck, 0.74 long and 0.24 wide; heading is the way the cab faces: '+x', '-x', '+y' or '-y'."""
    VEHICLES["boxTrucks"] += 1
    sgn = 1 if heading[0] == "+" else -1
    ax_ = heading[1]
    def seg(a0, a1, w, z0, z1, mat):   # a0..a1 along the truck from its centre, toward the cab when positive
        lo, hi = sorted((sgn * a0, sgn * a1))
        if ax_ == "x": box(building, mat, x + lo, x + hi, y - w / 2, y + w / 2, z0, z1)
        else: box(building, mat, x - w / 2, x + w / 2, y + lo, y + hi, z0, z1)
    for a0, a1 in ((-.3, -.1), (.2, .28)):
        seg(a0, a1, .25, 0, .07, "tire")
    seg(-.37, .14, .24, .05, .09, "frame")              # chassis
    seg(-.37, .12, .24, .09, .36, "white")              # cargo box
    seg(-.37, .12, .245, .2, .24, livery)               # livery band
    seg(.13, .37, .22, .05, .23, livery)                # cab
    seg(.13, .375, .225, .15, .215, "atrium")           # cab glass (windscreen and side windows)

def semi(building, x, y, heading, livery="frame"):
    """Tractor and trailer, 1.12 long and 0.24 wide."""
    VEHICLES["semis"] += 1
    sgn = 1 if heading[0] == "+" else -1
    ax_ = heading[1]
    def seg(a0, a1, w, z0, z1, mat):
        lo, hi = sorted((sgn * a0, sgn * a1))
        if ax_ == "x": box(building, mat, x + lo, x + hi, y - w / 2, y + w / 2, z0, z1)
        else: box(building, mat, x - w / 2, x + w / 2, y + lo, y + hi, z0, z1)
    for a0, a1 in ((-.54, -.36), (.1, .26), (.42, .5)):
        seg(a0, a1, .25, 0, .07, "tire")
    seg(-.56, .3, .2, .05, .09, "frame")
    seg(-.56, .26, .24, .1, .42, "white")               # trailer
    seg(-.56, .26, .245, .3, .34, "gold")               # trailer stripe
    seg(.28, .56, .23, .05, .27, livery)                # tractor cab
    seg(.52, .565, .19, .17, .25, "atrium")
    seg(.29, .4, .235, .27, .33, livery)                # sleeper roof fairing

# Service lane: picks up the street connection where it ends in front of the forecourt (x = 2.85; the map draws
# the connection from the district street's end at x = 1.15), runs east past the forecourt and up the annex's
# east side into the loading yard. Asphalt, concrete kerbs, centre dashes.
ly0, ly1 = G["lane_y"]; lx0, lx1 = G["lane_x"]; yx0, yx1, yy0, yy1 = G["yard"]
box(A, "asphalt", 2.8, lx1, ly0, ly1, 0, .028)
box(A, "asphalt", lx0, lx1, ly1, yy0, 0, .028)
box(A, "concrete", 5.25, lx0, ly1, ly1 + .06, 0, .05)            # kerb on the garden side
box(A, "concrete", 2.8, lx1, ly0 - .06, ly0, 0, .05)             # kerb on the street side
box(A, "concrete", lx0 - .06, lx0, ly1 + .06, yy0, 0, .05)
for k in range(8):
    x = 3.1 + k * 1.05
    box(A, "paint", x, x + .45, -8.665, -8.635, .028, .032)
for k in range(6):
    y = -6.2 - GROW + k * 1.25
    box(A, "paint", 12.06, 12.09, y, y + .45, .028, .032)

# Loading yard behind the annex: concrete apron, bay lines, two dock doors with a canopy and bumpers.
box(A, "concrete", yx0, yx1, yy0, yy1, 0, .03)
for x in (9.0, 10.0, 11.0):
    box(A, "paint", x - .015, x + .015, yy0 + .05, yy0 + 1.0, .03, .034)
for x in (9.5, 10.5):
    box(A, "frame", x - .3, x + .3, ay1, ay1 + .03, .05, .5)                # roller door
    box(A, "tire", x - .34, x - .3, ay1, ay1 + .07, .05, .2)                # dock bumpers
    box(A, "tire", x + .3, x + .34, ay1, ay1 + .07, .05, .2)
box(A, "frame", 8.9, 11.1, ay1, ay1 + 1.5, .62, .68)                        # loading shed roof over the docks
box(A, "gold", 8.9, 11.1, ay1 + 1.47, ay1 + 1.5, .56, .62)
for x in (8.95, 11.05):
    box(A, "frame", x - .04, x + .04, ay1 + 1.42, ay1 + 1.5, 0, .62)
box_truck(A, 9.5, ay1 + .42, "+y", "frame")                                 # backed onto the docks
box_truck(A, 10.5, ay1 + .42, "+y", "gold")
# (Two trucks at the docks, as in the concept picture; the yard's other three went to fit the west wing in budget.)
for x in (11.85, 12.3):                                                      # gate posts and barrier at the yard
    box(A, "frame", x - .03, x + .03, yy0 - .05, yy0 + .01, 0, .32)
box(A, "gold", 11.75, 12.4, yy0 - .035, yy0 - .005, .24, .27)

# Parking garage north of the walkway: three open concrete decks and a roof deck, a stair and lift core,
# planted screens on the faces toward the HQ, a gold P sign over the yard entrance, cars on every level.
gx0, gx1, gy0, gy1 = G["garage"]
DECK = .36
box(H, "concrete", gx0, gx1, gy0, gy1, 0, .03)
for lv in range(1, 4):
    z = lv * DECK
    box(H, "concrete", gx0, gx1, gy0, gy1, z - .05, z)                      # deck slab
    box(H, "concrete", gx0, gx1, gy0 - .02, gy0 + .04, z, z + .12)          # parapets
    box(H, "concrete", gx0, gx1, gy1 - .04, gy1 + .02, z, z + .12)
    box(H, "concrete", gx0 - .02, gx0 + .04, gy0, gy1, z, z + .12)
    box(H, "concrete", gx1 - .04, gx1 + .02, gy0, gy1, z, z + .12)
    box(H, "shrub", gx0 + .1, gx1 - .7, gy0 - .05, gy0 - .02, z + .02, z + .12)   # planter strips (south)
    box(H, "shrub", gx0 - .05, gx0 - .02, gy0 + .1, gy1 - .1, z + .02, z + .12)   # and west
for x in (gx0 + .05, gx0 + 1.2, gx0 + 2.35, gx1 - .05):
    for y in (gy0 + .05, gy1 - .05):                                        # perimeter columns (inner ones hidden)
        box(H, "concrete", x - .045, x + .045, y - .045, y + .045, 0, 3 * DECK)
for x in (gx0 + .6, gx0 + 1.75, gx0 + 2.9):                                # vertical green screens
    box(H, "leaf", x - .07, x + .07, gy0 - .06, gy0 - .02, .03, 3 * DECK + .1)
box(H, "frame", gx0, gx0 + .55, gy1 - .6, gy1, 0, 3 * DECK + .38)          # stair and lift core
box(H, "atrium", gx0 + .1, gx0 + .45, gy1 - .62, gy1 - .6, .1, 3 * DECK + .3)
box(H, "stone", gx0 - .02, gx0 + .57, gy1 - .62, gy1 + .02, 3 * DECK + .38, 3 * DECK + .44)
box(H, "frame", gx1, gx1 + .03, gy0 + .3, gy0 + 1.2, .3, .34)               # entrance header over the yard
box(H, "frame", gx1 + .01, gx1 + .04, 2.45, 3.15, .62, 1.02)                # P sign
box(H, "gold", gx1 + .04, gx1 + .06, 2.6, 2.68, .7, .94)                     # P: stem
box(H, "gold", gx1 + .04, gx1 + .06, 2.68, 2.96, .76, .94)                   # and bowl
for lv in range(1):                                                          # cars at ground level (upper decks are out of sight)
    z = .03 if lv == 0 else lv * DECK
    row = [(gx0 + .9, gy0 + .55), (gx0 + 1.5, gy0 + .55), (gx0 + 2.65, gy0 + .55), (gx0 + .9, gy1 - .95), (gx0 + 2.1, gy1 - .95), (gx0 + 2.7, gy1 - .95)]
    paints = ("white", "red", "blue", "frame", "white", "stone")
    for k, (x, y) in enumerate(row):
        if (k + lv) % 3 != 2:
            car(H, x, y, z, along_x=False, paint=paints[(k + lv) % len(paints)])
roof_paints = ("white", "red", "blue", "white", "stone", "frame")
for r, y in enumerate((gy0 + .55, gy1 - .95)):                              # roof deck, nearly full
    for k in range(6):
        if (k * 2 + r) % 5 != 3:
            car(H, gx0 + .925 + k * .45, y, 3 * DECK, along_x=False, paint=roof_paints[(k + r * 2) % 6])
for x in (gx0 + 1.3, gx1 - .4):
    cyl(H, "frame", x, (gy0 + gy1) / 2, 3 * DECK, 3 * DECK + .42, .02, 5)
    box(H, "glow", x - .07, x + .07, (gy0 + gy1) / 2 - .03, (gy0 + gy1) / 2 + .03, 3 * DECK + .42, 3 * DECK + .45)

# Gardens. The landscaped courtyard between the HQ and the operations wing (below): a lawn, the grove's two trees,
# shrubs with flowers; a hedge along the lane in front of the wing and a paved path to the wing's entrance.
box(A, "stone", 8.55, 9.25, ly1 + .06, OW["front"][2], 0, .03)
for x0, x1 in ((5.35, 8.4), (9.4, 11.55)):
    hedge(A, x0, x1, ly1 + .12, ly1 + .3)
box(A, "green", OW["podium"][1] + .15, OW["east"][0] - .15, OW["front"][3] + .15, OW["east"][3] - .1, 0, .05)   # courtyard lawn
for x, y, s in ((6.3, -5.0, 1.0), (8.4, -4.7, 1.1)):
    big_tree(A, x, y, s, "jacaranda" if x > 7 else "leaf")
for x, y, f in ((6.4, -3.6, True), (7.4, -5.4, False), (9.4, -5.3, True), (9.5, -3.7, False)):
    shrub(A, x, y, 1.0, f)
# Garden under the walkway between the podium and the annex.
for x, y, f in ((6.2, -2.2, True), (7.1, -2.3, True)):
    shrub(A, x, y, 1.1, f)
tree(A, 6.9, .2, 0, .85, "leaf")
# Street trees and shrubs along the plot's front edge, south of the lane, east of the street connection's
# footpath (which ends at x = 2.55, y = -9.75 since Nov 25).
for k in range(7):
    x = 3.6 + k * 1.2
    big_tree(H if x < 5 else A, x, -9.8, .85, "jacaranda" if k % 3 == 1 else "green" if k % 2 else "leaf")
    shrub(H if x < 5 else A, x + .65, -9.85, .9, k % 2 == 0)
# Service road (concept diagram, site plan): from the district street up the HQ's west side and along the back
# of the plot to the garage's west entrance, completing the loop with the east lane. Asphalt, kerbs, dashes.
wl0, wl1 = G["lane_west"]; bl0, bl1 = G["lane_back"]
box(H, "asphalt", wl0, wl1, -8.3, bl1, 0, .028)
box(H, "asphalt", wl1, yx1, bl0, bl1, 0, .028)                                           # on to the loading yard
box(H, "concrete", wl1, wl1 + .06, -7.55, bl0, 0, .05)                                     # kerb on the HQ side
box(H, "concrete", wl1, yx0, bl0 - .06, bl0, 0, .05)
# Between the deeper podium and the back road: a clipped hedge, and pines on the rail side of the road.
hedge(H, -10.4, 4.9, PB + .12, PB + .26, .18)                                            # behind the HQ and its west wing
# (The two pines by the rail behind the HQ went to fit the wing link and door in the GLB budget.)
# Investment Operations wing (Khaneil 2026-11-24: the Investment Operations Center's tower comes off the map and its
# module moves into the HQ). Four storeys on the HQ's west side where the tower and the old west road stood: rounded
# green glass like the podium, a white roof band, gold fins on the front, a gold entrance canopy onto a garden court,
# and a planted roof terrace. Matches BOH_MODEL.westWing and the interior's SHAPE.westWing.
# Nov 25 (Khaneil: "undo extra building part ... have the building expand to align"): the wing itself reaches out to
# x = -11 and back to y = 5.4, so the station bridge (y 3.91 to 4.71) lands on its flat glass, in place of the separate
# glazed link block that stood there.
WX = (-11, -4.6, -3.85, 5.4); WH = 4 * F
rbox(H, "curtain", WX[0] + .05, WX[1], WX[2] + .05, WX[3] - .05, 0, WH, .55)
rbox(H, "stone", WX[0] - .04, WX[1], WX[2] - .04, WX[3] + .04, WH - .02, WH + .12, .6)
for x in (-9.6, -8.6, -6.6, -5.6):
    box(H, "bronze", x - .03, x + .03, WX[2] - .02, WX[2] + .05, .08, WH)
box(H, "gold", -8.25, -6.95, WX[2] - .55, WX[2], 1.25, 1.31)                               # entrance canopy
box(H, "stone", -8.25, -6.95, WX[2] - .57, WX[2] - .5, 1.18, 1.36)
# Taller (Khaneil 2026-11-24: "make this side of the building taller to fit new design"): a set-back upper block of
# four more storeys on the wing, stepped like the tower (concept: stepped wings, planted terraces), with a planted
# terrace round it on the lower block's roof, bronze fins on its front and a green roof with trees on top.
# Matches BOH_MODEL.westWingUpper and the interior's SHAPE.westWingUpper.
zw = WH + .12                                                                               # lower roof: the terrace
WU = (-10, -4.6, -3.25, 4.2); WUH = 4 * F                                                  # upper block footprint and height
box(H, "green", WX[0] + .25, WX[1] - .25, WX[2] + .15, WX[2] + .35, zw, zw + .14)              # planters on the front edge
box(H, "green", WX[0] + .15, WX[0] + .35, WX[2] + .5, WX[3] - .3, zw, zw + .14)                # and the west edge
rbox(H, "curtain", WU[0] + .05, WU[1], WU[2] + .05, WU[3] - .05, zw, zw + WUH, .45)
rbox(H, "stone", WU[0] - .04, WU[1], WU[2] - .04, WU[3] + .04, zw + WUH - .02, zw + WUH + .12, .5)
for x in (-8.8, -6.4):                                                                      # bronze fins on the upper front
    box(H, "bronze", x - .03, x + .03, WU[2] - .02, WU[2] + .05, zw + .05, zw + WUH)
zu = zw + WUH + .12                                                                         # upper roof garden
box(H, "green", WU[0] + .35, WU[1] - .3, WU[2] + .35, WU[3] - .35, zu - .01, zu + .03)
for x, y in ((-9.3, -2.45), (-7.0, 2.4)):
    tree(H, x, y, zu, .85, "jacaranda" if y > 0 and x > -8 else "green")
# Garden court in front of the wing: paving, a lawn with two flowering trees and a small round fountain.
box(H, "stone", WX[0], WX[1], -8.15, WX[2], 0, .03)
box(H, "green", -10.3, -8.6, -7.85, -4.85, .03, .07)
for y in (-6.95, -5.65):
    tree(H, -9.45, y, .07, .85, "jacaranda")
# Connection (Khaneil 2026-11-24: "the left side of the building needs connection for agents"): a walk-in doorway in
# the wing's front under its canopy (same size as the atrium door, BOH_ENTRANCE.wing), and a glazed link across the
# podium roof between the wing and the tower for wing floors 3 to 7 (interior SHAPE.wingLink).
WING_DOOR_X = -7.6
box(H, "frame", WING_DOOR_X - DOOR_W / 2, WING_DOOR_X + DOOR_W / 2, WX[2] - .04, WX[2] + .01, 0, DOOR_H)
WING_LINK = (-4.6, -3.6, 0.3, 1.5)
box(H, "clear", WING_LINK[0], WING_LINK[1], WING_LINK[2], WING_LINK[3], PH + .12, zw + WUH)
box(H, "stone", WING_LINK[0] - .02, WING_LINK[1], WING_LINK[2] - .04, WING_LINK[3] + .04, zw + WUH, zw + WUH + .1)
cyl(H, "stone", -6.4, -6.05, .03, .12, .6, 12)
cyl(H, "water", -6.4, -6.05, .03, .14, .5, 12)

# ---- Operations wing (Khaneil 2026-11-24: "connected Business Operations campus") ------------------------------
# An L-shaped wing on the HQ's former east garden: a four-storey leg along the front street and a five-storey leg up
# the east lane, rounded where they wrap the street corner, in the HQ's ivory stone and green-gray curtain wall
# (runtime glass and frames, bohTextures/bohWindowFrames). A one-storey podium joins it to the HQ at ground level;
# one enclosed glass skybridge crosses the courtyard from the tower to the east leg's fourth floor, whose upper floors' north end
# cantilevers over the annex's front edge to meet it. Its own entrance faces the front street. Part of the HQ
# (hq_ prefix: same selection, label and entry). Matches BOH_MODEL.opsWing and the interior's SHAPE.opsWing.
OWF, OWE = 4 * F, 5 * F                                                     # leg heights: front 4 storeys, east 5 (taller, Nov 24)
rbox(H, "curtain", *OW["front"], 0, OWF, .45, seg=2)
rbox(H, "curtain", *OW["east"], 0, OWE, .45, seg=2)
rbox(H, "curtain", OW["east"][0], OW["east"][1], OW["east"][3] - .1, OW["landing"], 3 * F, OWE, .3, seg=2)   # cantilevered landing, floor 3 to the roof
rbox(H, "stone", OW["front"][0] - .04, OW["front"][1] + .04, OW["front"][2] - .04, OW["front"][3] + .04, OWF - .02, OWF + .12, .5, seg=2)
rbox(H, "stone", OW["east"][0] - .04, OW["east"][1] + .04, OW["east"][2] - .04, OW["landing"] + .04, OWE - .02, OWE + .12, .5, seg=2)
box(H, "green", OW["front"][0] + .2, OW["east"][0] - .1, OW["front"][2] + .2, OW["front"][3] - .2, OWF + .12, OWF + .16)   # planted terrace on the front leg
box(H, "green", OW["east"][0] + .2, OW["east"][1] - .2, OW["east"][2] + .2, OW["landing"] - .2, OWE + .12, OWE + .16)       # green roof, east leg
for x, y in ((7.0, -7.15), (10.65, -4.9)):
    tree(H, x, y, OWF + .12 if x < 9 else OWE + .12, .8, "jacaranda" if x < 9 else "green")
# (Its fins are the runtime champagne blades, as on the rest of the curtain wall.)
# Its entrance: a lit glass door under a champagne canopy on a stone fascia, on the path from the lane.
box(H, "glow", 8.6, 9.2, OW["front"][2] - .03, OW["front"][2], 0, .62)
box(H, "bronze", 8.3, 9.5, OW["front"][2] - .7, OW["front"][2], .82, .9)
box(H, "stone", 8.3, 9.5, OW["front"][2] - .72, OW["front"][2] - .64, .76, .94)
# Ground-level podium joining the wing to the HQ, with a planted roof edge.
rbox(H, "curtain", *OW["podium"], 0, F, .3, seg=2)
rbox(H, "stone", OW["podium"][0], OW["podium"][1] + .04, OW["podium"][2] - .04, OW["podium"][3], F - .02, F + .12, .34, seg=2)
box(H, "green", OW["podium"][0] + .15, OW["podium"][1] - .15, OW["podium"][2] + .15, OW["podium"][3] - .15, F + .12, F + .2)
# The skybridge: glass walls and roof on a stone deck, from the tower's east face to the east leg's landing.
SB = OW["bridge"]
box(H, "stone", SB[0], SB[1], SB[2] - .03, SB[3] + .03, SB[4] - .08, SB[4])
box(H, "clear", SB[0], SB[1], SB[2], SB[3], SB[4], SB[5])
box(H, "frame", SB[0], SB[1], SB[2] - .04, SB[3] + .04, SB[5], SB[5] + .06)

# ---- Join per building and material, export ------------------------------------------------
for (b, m), objs in parts.items():
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    if len(objs) > 1: bpy.ops.object.join()
    o = bpy.context.active_object
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    o.name = o.data.name = f"{b}_{m}"
    # The map is only ever seen from above: drop faces pointing straight down (box bottoms, slab undersides).
    # That and the smooth foliage keep the GLB under the 300 kB budget in businessHq.test.ts.
    bm = bmesh.new(); bm.from_mesh(o.data)
    # Painted lines are a few millimetres thick, so only their top face shows.
    drop = [f for f in bm.faces if f.normal.z < -0.99 or (m == "paint" and f.normal.z < 0.99)]
    bmesh.ops.delete(bm, geom=drop, context="FACES_ONLY")
    bm.to_mesh(o.data); bm.free()
    # Window UVs on the curtain wall only (rbox writes them, running round each perimeter); every other mesh
    # drops its UVs, so the GLB stays small.
    while not m.startswith("curtain") and o.data.uv_layers: o.data.uv_layers.remove(o.data.uv_layers[0])

tris = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in bpy.data.objects if o.type == "MESH")
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, "business-operations-hq.blend"))
bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, "business-operations-hq.glb"), export_format="GLB",
                          export_apply=True, export_yup=True, export_cameras=False, export_lights=False,
                          export_extras=False, export_animations=False, export_texcoords=True,
                          export_image_format="NONE")
print(f"BOH_BUILD meshes={len(bpy.data.objects)} triangles={tris} vehicles={VEHICLES} out={OUT}")
