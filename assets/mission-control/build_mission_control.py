"""Atlas Mission Control (Command Center Floor 2) assets, Realism Engine (Khaneil, 2026-11-30).

Mission Control is the large east hall on Floor 2 of Atlas Command Center (unit F3-market), where the Command
Center's agents have their workstations and the operations wall shows live Atlas state. Builds, into
public/models/mission-control/:

  mc_shell         polished graphite floor, carpet under the desks, plaster ceiling with linear lights and a walnut
                   slat zone, graphite curtain-wall mullions on the outer glass and the atrium glass, clad columns on
                   the building's 10 m grid, and the walnut feature wall that holds the operations wall
  workstation      walnut-topped desk on a graphite frame, forest felt privacy screen with an LED task light under its
                   cap, three monitors on one bar arm (the outer two turned in), a dock, keyboard and mouse
  task_chair       ergonomic mesh-back task chair on a five-star base with a lumbar pad and adjustable arms (LOD0)
  task_chair_lod1  the same chair in a few boxes (LOD1, Performance)
  ops_wall_frame   the operations wall's segmented frame: graphite mullions between its flat panels, which stand on an
                   arc that wraps the room (opsWall.segments and .sag), a brass hairline and a walnut credenza

Corner trees reuse the Strategy Center's planter_tree (one shared furniture library). Shared Blender pieces, the
bake, export and quantization are in assets/realism-kit/kit.py. Every dimension comes from plan.json, which the app
reads too.

Run: python assets/mission-control/build_mission_control.py   (bpy module) or Blender --background --python ...
Options after `--`:  --out <dir>   --samples <n>   --no-bake
"""
import json, math, os, sys
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
sys.path.insert(0, os.path.join(ROOT, "assets", "realism-kit"))
import kit   # imports bpy first, which bmesh needs
from kit import bake_ao, inside, opt, BAKE

OUT = os.path.abspath(opt("--out", os.path.join(ROOT, "public", "models", "mission-control")))
PLAN = json.load(open(os.path.join(HERE, "plan.json")))
UV = PLAN["uvScale"]
class Piece(kit.Piece):
    def __init__(self, name): super().__init__(name, UV)

PX = [p[0] for p in PLAN["poly"]]; PY = [p[1] for p in PLAN["poly"]]
CX, CY = sum(PX) / len(PX), sum(PY) / len(PY)
def room(p): return (-(p[0] - CX), p[1] - CY)
POLY = [room(p) for p in PLAN["poly"]]
H = PLAN["room"]["height"]; W = PLAN["windows"]; WS = PLAN["workstation"]; OW = PLAN["opsWall"]
ATRIUM_X = max(x for x, _ in POLY)   # the plan's west edge, facing the atrium

def edges():
    """Each wall edge with its inward direction, and whether it is the atrium side."""
    out = []
    for i in range(len(POLY)):
        a, b = POLY[i], POLY[(i + 1) % len(POLY)]
        dx, dz = b[0] - a[0], b[1] - a[1]; L = math.hypot(dx, dz)
        n = (-dz / L, dx / L); mid = ((a[0] + b[0]) / 2 + n[0] * .2, (a[1] + b[1]) / 2 + n[1] * .2)
        if not inside(POLY, *mid): n = (-n[0], -n[1])
        out.append((a, b, n, abs(a[0] - ATRIUM_X) < 1e-6 and abs(b[0] - ATRIUM_X) < 1e-6))
    return out

def columns():
    """The building's 10 m column grid where it falls inside this room (the cutaway draws the same columns)."""
    out = []
    for px in range(10, 80, 10):
        for py in range(10, 60, 10):
            x, z = room((px, py))
            if inside(POLY, x, z, .35): out.append((x, z))
    return out

def shell():
    p = Piece("mc_shell")
    p.poly_grid(POLY, 0, 1.0, "stone_floor")
    # Carpet under the desk area, clear of the walls and the walkway along the atrium glass.
    xs = [room((PLAN["desks"]["x0"] - 2.2, 0))[0], room((PLAN["desks"]["x1"] + 1.2, 0))[0]]
    zs = [PLAN["desks"]["y0"] - CY - 3.0, PLAN["desks"]["y1"] - CY + 3.0]
    box = [(min(xs), zs[0]), (max(xs), zs[0]), (max(xs), zs[1]), (min(xs), zs[1])]
    vs = p.poly_grid(box, .006, 1.0, "rug")
    for v in vs:
        if not inside(POLY, v.co.x, -v.co.y, .6): v.co.z = -0.02   # tuck cells that poke past the walls under the floor
    # Ceiling: plaster, with linear warm-white lights running the length of the room and a walnut slat zone over the
    # operations wall end of the desks.
    p.poly_grid(POLY, H, 1.0, "plaster", up=False)
    zmin, zmax = min(z for _, z in POLY), max(z for _, z in POLY)
    for x in (-5.0, -1.0, 3.0, 7.0):
        z0, z1 = zmin + 1.2, zmax - 1.2
        segs, z = [], z0
        while z < z1:
            if inside(POLY, x, z, .8) and inside(POLY, x, min(z + 2, z1), .8): segs.append(z)
            z += 2
        for z in segs:   # recessed linear LED: a charcoal channel with a lit diffuser
            p.box(x, H - .03, z + 1, .09, .03, 1.94, "charcoal"); p.box(x, H - .033, z + 1, .045, .003, 1.9, "led")
    for i in range(22):
        z = OW["z0"] - 1 + i * (OW["z1"] - OW["z0"] + 2) / 21
        p.box(ATRIUM_X - 3.2, H - .22, z, 5.6, .14, .05, "walnut", ry=math.pi / 2 * 0)
    # Walls: graphite mullions and head/sill tracks on every glass edge; skirting.
    for a, b, n, atrium in edges():
        L = math.hypot(b[0] - a[0], b[1] - a[1]); k = max(1, round(L / W["mullionStep"]))
        for i in range(k + 1):
            t = i / k; x, z = a[0] + (b[0] - a[0]) * t + n[0] * .03, a[1] + (b[1] - a[1]) * t + n[1] * .03
            p.box(x, 0, z, W["mullion"], W["head"], W["mullion"] * (1.6 if atrium else 2.2), "graphite", ry=math.atan2(b[1] - a[1], b[0] - a[0]))
        off = lambda q, d: (q[0] + n[0] * d, q[1] + n[1] * d)
        p.bar(off(a, .05), off(b, .05), W["head"], H - W["head"], .1, "graphite" if not atrium else "plaster")
        p.bar(off(a, .05), off(b, .05), 0, .06, .12, "graphite")
        if atrium:   # brass hairline at the head of the atrium glass, the only brass in the room's envelope
            p.bar(off(a, .11), off(b, .11), W["head"] - .02, .02, .015, "bronze")
    # Walnut feature wall on the atrium side, behind the operations wall, with vertical slats.
    p.wall((ATRIUM_X - .02, OW["z0"]), (ATRIUM_X - .02, OW["z1"]), 0, W["head"], 22, 8, "acoustic", inward=(-1, 0))
    n = int((OW["z1"] - OW["z0"]) / .09)
    for i in range(n):
        z = OW["z0"] + (i + .5) * (OW["z1"] - OW["z0"]) / n
        p.box(ATRIUM_X - .05, 0, z, .05, W["head"], .045, "walnut")
    # Columns: graphite cladding with a walnut band at desk height and a brass foot ring.
    for (x, z) in columns():
        p.box(x, 0, z, .5, H, .5, "graphite", bevel=.02)
        p.box(x, .9, z, .54, .5, .54, "walnut", bevel=.01)
        p.box(x, 0, z, .56, .04, .56, "bronze")
    return p.finish()

def monitors():
    """The three monitors in desk space (user at +z looking -z): centre, then the outer two turned in by screenAngle about
    the centre monitor's edges. Returns (x, z, turn) of each screen's centre. missionControlPlan.ts deskMonitors() is
    the same formula, so the app's live screens sit exactly on these bezels."""
    sw = WS["screen"][0]; a = WS["screenAngle"]; z0 = -WS["depth"] / 2 + WS["screenBack"]
    out = [(0.0, z0, 0.0)]
    for s in (-1, 1): out.append((s * (sw / 2 + math.cos(a) * sw / 2 + .006), z0 + math.sin(a) * sw / 2, -s * a))
    return out

def workstation():
    """The user sits at +z and looks toward -z; monitors stand toward the back edge."""
    p = Piece("workstation"); w, d, top = WS["width"], WS["depth"], WS["top"]
    p.box(0, top - .03, 0, w, .03, d, "walnut", bevel=.008)
    for s in (-1, 1):   # sled legs and a cross beam in graphite
        p.box(s * (w / 2 - .06), 0, 0, .05, top - .03, d - .1, "graphite")
        p.box(s * (w / 2 - .06), 0, 0, .06, .03, d - .04, "graphite")
    p.box(0, top - .12, -d / 2 + .12, w - .16, .06, .04, "graphite")
    p.box(0, top - .2, -d / 2 + .2, w - .3, .05, .18, "charcoal")               # cable tray
    p.box(0, top, -d / 2 + .02, w, .42, .03, "felt", bevel=.01)                 # privacy screen at the back edge
    p.box(0, top + .42, -d / 2 + .02, w + .01, .02, .05, "graphite")            # its cap ...
    p.box(0, top + .412, -d / 2 + .05, w - .1, .006, WS["task"]["led"], "led")  # ... with an LED task light under it
    p.box(0, top - .3, -d / 2 + .03, w - .2, .26, .02, "felt")                  # modesty panel
    # One bar arm on a desk clamp carrying three monitors; each monitor a thin charcoal shell with a black screen.
    sw, sh = WS["screen"]; y = WS["screenY"]
    p.box(0, top, -d / 2 + .1, .1, .02, .08, "graphite"); p.cyl(0, top, -d / 2 + .1, .018, y - top, "chrome", 8)
    p.box(0, y - .02, -d / 2 + .1, sw * 2.2, .03, .03, "graphite")
    for (x, z, t) in monitors():
        p.box(x, y - sh / 2, z - .02, sw, sh, .022, "charcoal", ry=t, bevel=.004, seg=1)
        p.box(x, y - sh / 2 + .006, z - .008, sw - .012, sh - .012, .002, "screen_black", ry=t)
    p.box(0, top, .12, .44, .015, .14, "graphite", bevel=.004)                  # keyboard
    p.box(.36, top, .14, .07, .015, .11, "graphite", bevel=.01)                 # mouse
    p.box(-.55, top, -.12, .16, .03, .1, "charcoal", bevel=.006, seg=1)         # dock
    return p.finish()

def task_chair(lod=0):
    """Sitter faces -z (toward the desk); seat top at anchors.seatHeight."""
    p = Piece("task_chair" if lod == 0 else "task_chair_lod1")
    if lod:
        p.box(0, .05, 0, .5, .4, .5, "graphite"); p.box(0, .39, .04, .48, .08, .48, "fabric"); p.box(0, .5, .26, .44, .55, .06, "fabric", rx=.12)
        return p.finish()
    for k in range(5):   # five-star base with twin-wheel casters
        a = k * 2 * math.pi / 5; ca, sa = math.cos(a), math.sin(a)
        p.box(ca * .16, .055, sa * .16, .32, .032, .048, "graphite", ry=-a, bevel=.008, seg=1)
        for w in (-1, 1): p.cyl(ca * .31 - sa * .012 * w, 0, sa * .31 + ca * .012 * w, .024, .045, "charcoal", 6)
    p.cyl(0, .06, 0, .05, .05, "graphite", 12); p.cyl(0, .1, 0, .04, .16, "charcoal", 12, r2=.035); p.cyl(0, .26, 0, .02, .08, "chrome", 10)
    p.box(0, .33, .01, .24, .04, .26, "charcoal", bevel=.008, seg=1)                     # mechanism
    p.box(0, .37, .02, .48, .1, .48, "fabric", bevel=.03, seg=2)                         # seat, top at .47
    p.box(0, .44, .27, .05, .16, .04, "graphite")                                        # spine
    for s in (-1, 1): p.box(s * .225, .52, .29, .03, .6, .035, "graphite", rx=.1, bevel=.008, seg=1)
    p.box(0, .52, .29, .45, .03, .035, "graphite", rx=.1); p.box(0, 1.1, .35, .45, .03, .035, "graphite", rx=.1)
    p.box(0, .55, .3, .42, .55, .01, "fabric", rx=.1)                                    # mesh back
    p.box(0, .66, .27, .34, .1, .025, "fabric", rx=.1, bevel=.01, seg=1)                 # lumbar pad
    for s in (-1, 1):
        p.box(s * .26, .4, .04, .03, .23, .04, "graphite"); p.box(s * .26, .62, .03, .065, .025, .24, "fabric", bevel=.01, seg=1)
    return p.finish()

def ops_arc():
    """The operations wall's arc in the frame's own space (x toward the walnut wall, z along it): the angles of the
    panel joints and the circle they lie on. missionControlPlan.ts opsWallPanels() is the same formula."""
    chord, s, n = OW["screen"][0], OW["sag"], OW["segments"]
    R = (chord * chord / 4 + s * s) / (2 * s); half = math.asin(chord / 2 / R)
    angles = [-half + 2 * half * i / n for i in range(n + 1)]
    return R, angles

def ops_wall_frame():
    """Frame round the operations wall's panels (the screens are drawn by the app), centred on the wall, facing -x.
    The panels' faces sit on the arc at x = .02 - R(1 - cos a); each frame member stands just proud of them."""
    p = Piece("ops_wall_frame"); sw, sh = OW["screen"]; b = OW["bottom"]
    R, angles = ops_arc()
    at = lambda a, out=0.0: (.02 - R * (1 - math.cos(a)) - out * math.cos(a), R * math.sin(a) - out * math.sin(a))
    for a in angles:   # mullions at every joint and both ends
        x, z = at(a, .02)
        p.box(x, b - .04, z, .06, sh + .08, .035 if a not in (angles[0], angles[-1]) else .05, "graphite", ry=-a)
    for a0, a1 in zip(angles, angles[1:]):   # top and bottom rails, panel by panel, and the brass hairline on top
        p0, p1 = at(a0, .02), at(a1, .02)
        p.bar(p0, p1, b - .04, .04, .06, "graphite"); p.bar(p0, p1, b + sh, .04, .06, "graphite")
        q0, q1 = at(a0, .05), at(a1, .05)
        p.bar(q0, q1, b + sh + .04, .012, .01, "bronze")
    p.box(-.3, 0, 0, .5, .45, sw * .55, "walnut", bevel=.01); p.box(-.3, .45, 0, .52, .02, sw * .55 + .02, "graphite")
    return p.finish()

if __name__ == "__main__":
    kit.reset()
    built = {"mc_shell": shell(), "workstation": workstation(), "task_chair": task_chair(0), "task_chair_lod1": task_chair(1),
             "ops_wall_frame": ops_wall_frame()}
    if BAKE:
        bake_ao([built["mc_shell"]], distance=1.5)
        bake_ao([o for k, o in built.items() if k != "mc_shell"])
    kit.export_all(built, HERE, OUT, "mission-control.blend",
                   ["plan.json", "build_mission_control.py", "../realism-kit/kit.py", "../realism-kit/quantize_glb.py"], "MISSION")
