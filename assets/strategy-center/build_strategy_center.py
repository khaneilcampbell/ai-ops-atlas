"""Atlas Strategy Center boardroom assets (Realism Engine pilot, Khaneil 2026-11-29).

Builds the boardroom's architecture and furniture as small GLBs in public/models/strategy-center/:

  shell          stone floor; fluted walnut acoustic panelling with charcoal reveals and a shadow-gap skirting; the
                 limestone presentation-wall surround with an LED halo; walnut slat ceiling with a lit coffer, coves,
                 recessed linear LED channels and wall-washing downlights; wall sconces; rug; graphite mullions on the
                 exterior's pane width (overhaul milestone 2, Nov 30)
  table          boat-shaped walnut conference table with softened edges, blackened steel trapezoid legs, a planting
                 trough down its middle, and at every seat a leather pad, a tablet and a flush power lid
  table_planting the trough's planting (dropped on the Performance preset)
  exec_chair     high-back ergonomic executive chair: leather seat, mesh back, headrest, adjustable arms (LOD0)
  exec_chair_lod1 the same chair in a few boxes                (LOD1, Performance and far views)
  screen_frame   slim bronze bezel round the presentation wall, floating walnut credenza with a limestone top
  planter_tree   large olive in a tapered planter with a pebble top dressing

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
Shared pieces (Piece, materials, the bake, export, quantization) live in assets/realism-kit/kit.py.
"""
import json, math, os, sys
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
sys.path.insert(0, os.path.join(ROOT, "assets", "realism-kit"))
import kit   # imports bpy first, which bmesh needs
import bmesh
from kit import bake_ao, opt, BAKE

OUT = os.path.abspath(opt("--out", os.path.join(ROOT, "public", "models", "strategy-center")))
PLAN = json.load(open(os.path.join(HERE, "plan.json")))
UV = PLAN["uvScale"]

class Piece(kit.Piece):
    def __init__(self, name): super().__init__(name, UV)

R, W, T, S = PLAN["room"], PLAN["windows"], PLAN["table"], PLAN["seats"]
HX, HZ, H = R["width"] / 2, R["depth"] / 2, R["height"]

def shell():
    p = Piece("shell")
    # Dark polished stone floor, dense enough for the table's and walls' baked contact shadow.
    p.grid(-HX, HX, -HZ, HZ, 0, 64, 40, "stone_floor")
    ws = PLAN["wallSlats"]; step = ws["slat"] + ws["slatGap"]; dr = PLAN["door"]; sc = PLAN["screen"]; ni = sc["niche"]
    sk, gap = ws["skirting"], ws["revealGap"]
    # Fluted walnut acoustic panelling (the overhaul's reference): vertical slats over a dark fabric-wrapped acoustic
    # backing, crossed by thin charcoal reveals, standing on a recessed charcoal skirting (a shadow gap at the floor).
    p.wall((-HX, HZ), (HX, HZ), 0, H, 32, 8, "acoustic", (0, -1))
    p.wall((-HX, -HZ), (-HX, HZ), 0, H, 20, 8, "acoustic", (1, 0))
    p.box(0, 0, HZ - .015, R["width"], sk, .03, "charcoal"); p.box(-HX + .015, 0, 0, .03, sk, R["depth"], "charcoal")
    def slat(x, z, w, d, y0, y1): p.box(x, y0, z, w, y1 - y0, d, "walnut")
    x = -HX + step / 2
    while x < HX - step / 2:
        door = dr["x"] - dr["width"] / 2 - .05 < x < dr["x"] + dr["width"] / 2 + .05
        slat(x, HZ - ws["depth"] / 2 - .01, ws["slat"], ws["depth"], dr["height"] if door else sk, H)
        x += step * 2
    W2 = sc["width"] / 2 + ni["margin"]
    z = -HZ + step / 2
    while z < HZ - step / 2:
        if abs(z) > W2 + .02: slat(-HX + ws["depth"] / 2 + .01, z, ws["depth"], ws["slat"], sk, H)
        z += step * 2
    for y in ws["reveals"]:   # the reveals: hairline charcoal strips across the slat line
        p.box(0, y - gap / 2, HZ - ws["depth"] - .012, R["width"], gap, .006, "charcoal")
        for s in (-1, 1): p.box(-HX + ws["depth"] + .012, y - gap / 2, s * (W2 + HZ) / 2, .006, gap, HZ - W2, "charcoal")
    # Door: a tall walnut leaf in a bronze frame, with a full-height bronze pull.
    p.box(dr["x"], 0, HZ - .03, dr["width"], dr["height"], .04, "walnut")
    for s in (-1, 1): p.box(dr["x"] + s * (dr["width"] / 2 + .03), 0, HZ - .04, .05, dr["height"] + .05, .06, "bronze")
    p.box(dr["x"], dr["height"], HZ - .04, dr["width"] + .11, .05, .06, "bronze")
    p.box(dr["x"] + dr["width"] / 2 - .14, .35, HZ - .08, .025, 1.9, .03, "bronze", bevel=.008)
    # Presentation wall surround: warm limestone standing proud of the slats, with the screen set into a charcoal
    # recess and a soft LED halo washing out from behind the stone's edges (the reference's backlit feature wall).
    d, rev, b, h, sw = ni["depth"], ni["reveal"], sc["bottom"], sc["height"], sc["width"]
    xs = -HX + d / 2
    for s in (-1, 1): p.box(xs, 0, s * (sw / 2 + rev + (ni["margin"] - rev) / 2), d, H, ni["margin"] - rev, "limestone", bevel=.004, seg=1)
    p.box(xs, b + h + rev, 0, d, H - (b + h + rev), sw + 2 * rev, "limestone", bevel=.004, seg=1)
    p.box(xs, 0, 0, d, b - rev, sw + 2 * rev, "limestone", bevel=.004, seg=1)
    p.box(-HX + .02, b - rev, 0, .02, h + 2 * rev, sw + 2 * rev, "charcoal")
    for s in (-1, 1): p.box(-HX + .012, sk, s * (W2 + ni["halo"]), .01, H - sk - .05, .012, "led")
    # Ceiling: plaster soffit, walnut slats across the room, and a lit coffer over the table with a warm cove.
    c = PLAN["ceiling"]; cf = c["coffer"]; sd = c["slatDepth"]
    p.grid(-HX, HX, -HZ, HZ, H, 32, 20, "plaster", up=False)
    step = c["slat"] + c["slatGap"]; x = -HX + step
    while x < HX - step / 2:
        if not abs(x) < cf["length"] / 2: p.box(x, H - sd, 0, c["slat"], sd, R["depth"] - .1, "walnut")
        else:
            for s in (-1, 1): p.box(x, H - sd, s * (HZ + cf["width"] / 2) / 2, c["slat"], sd, HZ - cf["width"] / 2 - .05, "walnut")
        x += step
    for s in (-1, 1):   # coffer edges and the glowing cove strips
        p.box(0, H - sd - .02, s * cf["width"] / 2, cf["length"], .04, .08, "bronze")
        p.box(0, H - .02, s * (cf["width"] / 2 - .1), cf["length"] - .2, .02, .06, "cove")
        p.box(s * cf["length"] / 2, H - sd - .02, 0, .08, .04, cf["width"], "bronze")
    for z in (-HZ + .18, HZ - .18): p.box(0, H - .03, z, R["width"] - .4, .02, .05, "cove")
    for x in (-HX + .18, HX - .18): p.box(x, H - .03, 0, .05, .02, R["depth"] - .4, "cove")
    for s in (-1, 1): p.box(0, H - .01, s * .7, cf["length"] * .7, .015, .04, "cove")
    # Recessed linear LED: charcoal channels hung just under the slats, each with a lit diffuser along its length.
    led = c["led"]
    for z in led["lines"]:
        p.box(0, H - sd - .014, z, R["width"] - .9, .014, .07, "charcoal")
        p.box(0, H - sd - .0165, z, R["width"] - 1.0, .003, led["width"], "led")
    # Downlights washing the walnut walls: a charcoal trim ring and a lit lens, every downlightStep round the room.
    def downlight(x, z):
        p.cyl(x, H - sd - .012, z, led["downlightR"] + .015, .012, "charcoal", 8)
        p.cyl(x, H - sd - .0145, z, led["downlightR"], .003, "led", 8)
    n = int((R["width"] - 1.2) / led["downlightStep"])
    for i in range(n + 1): downlight(-HX + .6 + i * (R["width"] - 1.2) / n, HZ - .45)
    m = int((R["depth"] - 1.2) / led["downlightStep"])
    for i in range(m + 1):
        z = -HZ + .6 + i * (R["depth"] - 1.2) / m
        if abs(z) > W2: downlight(-HX + .45, z)
    # Wall sconces on the walnut wall: slim charcoal cylinders throwing light up and down.
    for x in ws["sconces"]:
        p.box(x, 2.05, HZ - .07, .08, .03, .06, "charcoal")
        p.cyl(x, 2.0, HZ - .13, .045, .16, "charcoal", 12)
        p.cyl(x, 1.995, HZ - .13, .036, .004, "led", 12); p.cyl(x, 2.161, HZ - .13, .036, .004, "led", 12)
    # A low-pile charcoal rug under the table and chairs, dense enough for the baked contact shadow.
    p.grid(-T["length"] / 2 - 1.4, T["length"] / 2 + 1.4, -T["width"] / 2 - 1.5, T["width"] / 2 + 1.5, .012, 36, 16, "rug")
    # Floor-to-ceiling glass: graphite mullions on the exterior's own pane width (GLASS_PANE_M), so the grid inside
    # lines up with the curtain wall outside; a head and a sill track (the panes are the app's glass material).
    n = round(R["width"] / W["mullionStep"])
    for i in range(n + 1): p.box(-HX + i * R["width"] / n, 0, -HZ + .03, W["mullion"], H, .1, "graphite")
    m = round(R["depth"] / W["mullionStep"])
    for i in range(m + 1): p.box(HX - .03, 0, -HZ + i * R["depth"] / m, .1, H, W["mullion"], "graphite")
    p.box(0, W["head"], -HZ + .03, R["width"], H - W["head"], .1, "graphite"); p.box(HX - .03, W["head"], 0, .1, H - W["head"], R["depth"], "graphite")
    p.box(0, 0, -HZ + .04, R["width"], .05, .12, "graphite"); p.box(HX - .04, 0, 0, .12, .05, R["depth"], "graphite")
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
    p = Piece("table"); top, th, e = T["top"], T["thickness"], T["edge"]; tr = T["trough"]
    # The top's edge in section: a softened upper arris, a straight face and an eased lower arris, then the underside.
    prof = [(e, top), (e * .3, top - e * .3), (0, top - e), (0, top - th + e * .5), (e * .5, top - th), (.06, top - th)]
    rings = [table_outline(inset=k) for k, _ in prof]; outer = rings[0]; n = len(outer)
    inner = []
    for (x, z) in outer:  # the trough's rim, matched point for point to the outline (by angle, clamped to its rectangle)
        a = math.atan2(z, x); ca, sa = math.cos(a), math.sin(a)
        k = min(tr["length"] / 2 / max(abs(ca), 1e-6), tr["width"] / 2 / max(abs(sa), 1e-6))
        inner.append((ca * k, sa * k))
    bm = p.bm; mi = p._mi("walnut"); mb = p._mi("bronze"); ms = p._mi("soil")
    def ring(pts, y): return [bm.verts.new((x, -z, y)) for (x, z) in pts]
    rs = [ring(pts, y) for pts, (_, y) in zip(rings, prof)]
    i_top, i_bot = ring(inner, top), ring(inner, top - .22)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new([rs[0][i], rs[0][j], i_top[j], i_top[i]]).material_index = mi
        bm.faces.new([i_top[i], i_top[j], i_bot[j], i_bot[i]]).material_index = mb
        for a, b in zip(rs, rs[1:]):
            f = bm.faces.new([a[i], b[i], b[j], a[j]]); f.material_index = mi; f.smooth = True
    f = bm.faces.new(i_bot); f.material_index = ms
    f = bm.faces.new(rs[-1][::-1]); f.material_index = mi
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    # Blackened steel trapezoid legs (the reference's), each a pair of raked plates joined by a top rail and a foot.
    lg = T["legs"]
    for s in (-1, 1):
        x0 = s * T["length"] * .3
        for side in (-1, 1):
            p.box(x0, 0, side * lg["spread"] * .62, lg["plate"], top - th, .12, "charcoal", rx=side * .32, bevel=.006, seg=1)
        p.box(x0, top - th - .05, 0, lg["plate"] + .02, .05, lg["spread"] * 1.5, "charcoal")
        p.box(x0, 0, 0, lg["plate"] + .03, .03, lg["spread"] * .7, "charcoal")
    p.box(0, top - th - .06, 0, T["length"] * .6, .04, .08, "charcoal")
    # Each seat: a leather writing pad, a tablet lying on it, and a flush power lid between the pad and the planting.
    pw, tb = T["power"], T["tablet"]
    def place(x, z, turn):
        """Pad, tablet and power lid for a sitter at (x, z) looking along `turn` (0: across the table, 1: along it)."""
        pad = (.62, .42) if not turn else (.42, .62)
        p.box(x, top, z, pad[0], .006, pad[1], "leather")
        sz = tb["size"]; dims = (sz[0], sz[1]) if not turn else (sz[1], sz[0])
        p.box(x + (.08 if not turn else 0), top + .006, z, dims[0], sz[2], dims[1], "charcoal")
        p.box(x + (.08 if not turn else 0), top + .006 + sz[2], z, dims[0] - .014, .0012, dims[1] - .014, "tablet_glass")
    for x in S["sideX"]:
        for s in (-1, 1):
            place(x, s * (T["width"] / 2 - .38), 0)
            lid = pw["lid"]
            p.box(x, top - .001, s * pw["z"], lid[0] + .014, .0026, lid[1] + .014, "bronze")
            p.box(x, top - .001, s * pw["z"], lid[0], .0036, lid[1], "charcoal")
    place(T["length"] / 2 - .42, 0, 1)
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
    """A high-back ergonomic executive chair: leather seat, dark mesh back in a graphite frame, adjustable arms. The
    sitter faces -z; the seat cushion's top is at anchors.seatHeight (the Agent Interaction Engine sits agents there)."""
    p = Piece("exec_chair" if lod == 0 else "exec_chair_lod1")
    if lod == 0:
        for k in range(5):     # five-star polished base: a tapered spoke dipping to a twin-wheel caster
            a = k * 2 * math.pi / 5 + math.pi / 2; ca, sa = math.cos(a), math.sin(a)
            p.box(ca * .1, .072, sa * .1, .2, .042, .062, "chrome", ry=-a, bevel=.012, seg=1)
            p.box(ca * .245, .062, sa * .245, .16, .03, .046, "chrome", ry=-a, bevel=.01, seg=1)
            p.box(ca * .32, .036, sa * .32, .03, .035, .028, "charcoal", ry=-a)
            for w in (-1, 1): p.cyl(ca * .325 - sa * .013 * w, 0, sa * .325 + ca * .013 * w, .026, .05, "charcoal", 6)
        p.cyl(0, .055, 0, .062, .06, "chrome", 16)
        p.cyl(0, .11, 0, .046, .17, "charcoal", 14, r2=.04)                         # gas lift shroud
        p.cyl(0, .28, 0, .023, .09, "chrome", 12)
        p.box(0, .36, .01, .27, .045, .3, "charcoal", bevel=.01, seg=1)             # tilt mechanism
        p.box(0, .4, 0, .52, .03, .5, "graphite", bevel=.01, seg=1)                 # seat pan
        p.box(0, .43, -.01, .54, .1, .52, "leather", bevel=.04, seg=3)              # seat cushion, top at .53
        p.box(0, .505, -.27, .5, .02, .03, "leather", bevel=.009, seg=1)            # waterfall front roll
        # Back: a graphite frame round a dark mesh, with a lumbar pad and an integrated headrest.
        rec = .16
        p.box(0, .52, .27, .05, .2, .06, "graphite", rx=rec)                        # spine
        for s in (-1, 1): p.box(s * .245, .6, .29, .035, .74, .045, "graphite", rx=rec, bevel=.012, seg=1)
        p.box(0, .6, .29, .49, .035, .045, "graphite", rx=rec, bevel=.01, seg=1)
        p.box(0, 1.31, .41, .49, .035, .045, "graphite", rx=rec, bevel=.01, seg=1)
        p.box(0, .63, .3, .45, .7, .012, "fabric", rx=rec)                          # mesh
        p.box(0, .74, .265, .38, .13, .03, "leather", rx=rec, bevel=.012, seg=1)    # lumbar pad
        p.box(0, 1.36, .43, .36, .17, .05, "fabric", rx=rec + .05, bevel=.02, seg=1)  # headrest
        p.box(0, 1.36, .45, .38, .19, .02, "graphite", rx=rec + .05, bevel=.008, seg=1)
        for s in (-1, 1):      # adjustable arms: a graphite post and a padded top
            p.box(s * .28, .38, .02, .035, .06, .16, "graphite", bevel=.008, seg=1)
            p.box(s * .29, .42, .04, .03, .25, .045, "graphite", bevel=.008, seg=1)
            p.box(s * .29, .67, .02, .075, .03, .26, "leather", bevel=.012, seg=1)
    else:
        p.cyl(0, 0, 0, .3, .04, "chrome", 5)
        p.cyl(0, .04, 0, .03, .38, "chrome", 5)
        p.box(0, .43, 0, .54, .1, .52, "leather")
        p.box(0, .5, .3, .49, .95, .05, "fabric", rx=.16)
        for s in (-1, 1): p.box(s * .29, .5, .03, .06, .2, .26, "graphite")
    return p.finish()

def screen_frame():
    """The presentation wall's mounting inside the limestone surround: a slim bronze bezel round the screen with a
    shadow gap behind it, and a floating walnut credenza with a limestone top."""
    p = Piece("screen_frame"); sc = PLAN["screen"]; w, h, b = sc["width"], sc["height"], sc["bottom"]
    bz = .025
    p.box(0, b - bz, 0, w + 2 * bz, bz, .05, "bronze"); p.box(0, b + h, 0, w + 2 * bz, bz, .05, "bronze")
    for s in (-1, 1): p.box(s * (w / 2 + bz / 2), b - bz, 0, bz, h + 2 * bz, .05, "bronze")
    p.box(0, b - .01, -.03, w, h + .02, .03, "screen_black")
    p.box(0, .16, .5, w * .8, .4, .48, "walnut", bevel=.01, seg=1)                  # floating credenza
    for k in range(4):                                                               # its door seams
        p.box(-w * .4 + (k + 1) * w * .8 / 5, .18, .742, .004, .36, .004, "charcoal")
    p.box(0, .56, .5, w * .8 + .03, .03, .51, "limestone", bevel=.006, seg=1)
    p.box(0, .1, .5, w * .8 - .2, .06, .4, "charcoal")                             # recessed plinth (it floats)
    return p.finish()

def planter_tree():
    """A large indoor olive in a tapered charcoal planter with a pebble top dressing."""
    p = Piece("planter_tree")
    p.cyl(0, 0, 0, .4, .04, "charcoal", 24, r2=.41)
    p.cyl(0, .04, 0, .42, .58, "planter", 24, r2=.36)
    p.cyl(0, .6, 0, .37, .025, "charcoal", 24, r2=.375)
    p.cyl(0, .58, 0, .35, .03, "soil", 20)
    for k in range(14):
        a = k * 2.39996; r = .08 + .24 * ((k * 7) % 10) / 10
        p.ball(math.cos(a) * r, .615, math.sin(a) * r, .03 + .01 * (k % 3), "limestone", sub=0, sy=.55)
    p.cyl(0, .6, 0, .055, .7, "bark", 9, r2=.04)
    for k in range(3):   # the trunk forks into three raked limbs
        a = k * 2.094 + .4
        p.box(math.cos(a) * .07, 1.25, math.sin(a) * .07, .045, .55, .045, "bark", ry=-a, rx=.38, bevel=.012, seg=1)
    for k in range(22):  # a loose crown of small leaf clusters, two greens
        a = k * 2.39996; r = .14 + .26 * ((k * 5) % 9) / 9; y = 1.5 + .32 * ((k * 3) % 7) / 7
        p.ball(math.cos(a) * r, y, math.sin(a) * r, .13 + .04 * (k % 3), "leaf" if k % 3 else "leaf_light", sub=1 if k % 4 else 2, sy=.62)
    return p.finish()

if __name__ == "__main__":
    kit.reset()
    built = {"shell": shell(), "table": table(), "table_planting": table_planting(), "exec_chair": exec_chair(0),
             "exec_chair_lod1": exec_chair(1), "screen_frame": screen_frame(), "planter_tree": planter_tree()}
    if BAKE:
        bake_ao([built["shell"]], occluders=(built["table"],))
        bake_ao([o for k, o in built.items() if k != "shell"])
    # Fingerprints of the inputs, so a test fails when the plan, this script or the shared kit changes without a rebuild.
    kit.export_all(built, HERE, OUT, "strategy-center.blend",
                   ["plan.json", "build_strategy_center.py", "../realism-kit/kit.py", "../realism-kit/quantize_glb.py"], "STRATEGY")
