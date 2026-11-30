"""Atlas Command Center service rooms and basement, Realism Engine (Khaneil, 2026-11-30: finish the Command Center's
restyle with Blender). The rooms that were still boxes, in the Strategy Center's materials. Builds, into
public/models/cc-service/:

  wc_cubicle     walnut WC cubicle on charcoal legs: side panel, door with a bronze pull, white WC and cistern
  vanity         limestone counter on a walnut cabinet, two basins with chrome taps, a mirror with an LED line
  storage_shelf  walnut shelving with limestone archive boxes
  server_rack    graphite server rack with status LEDs
  sedan          a simple low-poly sedan (graphite body, dark glass, charcoal wheels)
  coffee_machine the café's coffee point: walnut cabinet, limestone top, graphite espresso machine (an interactive object)

The basement pieces keep to two or three materials each: the cutaway draws a model once per material per floor, and
the basement has the least draw budget to spare.

Dimensions come from plan.json, which the app reads too. Same pipeline as every Atlas asset (assets/realism-kit/kit.py):
named material slots, AO baked into vertex colours, quantized GLBs, build.json.

Run: /Applications/Blender.app/Contents/MacOS/Blender --background --python assets/cc-service/build_cc_service.py
     python assets/cc-service/build_cc_service.py   (bpy module)
Options after `--`:  --out <dir>   --samples <n>   --no-bake
"""
import json, os, sys
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
sys.path.insert(0, os.path.join(ROOT, "assets", "realism-kit"))
import kit
from kit import bake_ao, opt, BAKE

OUT = os.path.abspath(opt("--out", os.path.join(ROOT, "public", "models", "cc-service")))
PLAN = json.load(open(os.path.join(HERE, "plan.json")))
class Piece(kit.Piece):
    def __init__(self, name): super().__init__(name, PLAN["uvScale"])

def wc_cubicle():
    c = PLAN["wc_cubicle"]; w, d, h, t, g = c["width"], c["depth"], c["height"], c["panel"], c["gap"]
    p = Piece("wc_cubicle")
    p.box(w / 2 - t / 2, g, 0, t, h - g, d, "walnut")                                     # side panel (+x; the next one shares it)
    p.box(0, g, d / 2 - t / 2, w, h - g, t, "walnut")                                     # back panel
    p.box(-.04, g, -d / 2 + t / 2, w - .14, h - g - .05, t, "walnut")                     # door, on the -z side
    p.box(w / 2 - t / 2, h, 0, t + .01, .02, d, "bronze")                                 # bronze top edge
    for x in (-w / 2 + .1, w / 2 - .1): p.box(x, 0, -d / 2 + .05, .04, g, .04, "charcoal")   # legs
    p.cyl(w / 2 - .2, .95, -d / 2 - .03, .012, .18, "bronze", seg=8)                      # pull
    p.box(0, .38, d / 2 - .26, .36, .4, .16, "plaster", bevel=.03, seg=2)                 # cistern
    p.cyl(0, 0, d / 2 - .52, .17, .41, "plaster", seg=14, r2=.19)                         # WC bowl
    p.box(0, .41, d / 2 - .54, .38, .03, .46, "plaster", bevel=.012, seg=1)               # seat
    return p.finish()

def vanity():
    c = PLAN["vanity"]; l, d, h = c["length"], c["depth"], c["height"]
    p = Piece("vanity")
    p.box(0, .1, 0, l, h - .14, d - .04, "walnut", bevel=.008, seg=1)                     # walnut cabinet
    p.box(0, 0, 0, l - .06, .1, d - .1, "charcoal")                                       # recessed plinth
    p.box(0, h - .04, 0, l + .04, .04, d, "limestone", bevel=.004, seg=1)                 # limestone counter
    for k in range(c["basins"]):
        x = -l / 2 + l / c["basins"] * (k + .5)
        p.cyl(x, h, -.02, .2, .12, "plaster", seg=16, r2=.17)                             # basin on the counter
        p.cyl(x, h, d / 2 - .1, .012, .26, "chrome", seg=8)                               # tap
        p.box(x, h + .24, d / 2 - .16, .02, .02, .14, "chrome")
    p.box(0, h + .3, d / 2 - .01, l, c["mirror"], .02, "tablet_glass")                    # mirror
    p.box(0, h + .3 + c["mirror"], d / 2 - .03, l - .1, .02, .02, "led")                  # LED line over it
    return p.finish()

def storage_shelf():
    c = PLAN["storage_shelf"]; w, d, h = c["width"], c["depth"], c["height"]
    p = Piece("storage_shelf")
    for x in (-w / 2 + .02, w / 2 - .02): p.box(x, 0, 0, .04, h, d, "walnut")
    n = c["shelves"]
    for k in range(n):
        y = .08 + k * (h - .14) / (n - 1)
        p.box(0, y, 0, w - .04, .03, d, "walnut")
        if k < n - 1:
            x = -w / 2 + .14
            while x < w / 2 - .2:
                p.box(x, y + .03, -.02, .22, .26 - .04 * (int(x * 10) % 3 == 0), d - .12, "limestone")
                x += .26
    return p.finish()

def server_rack():
    c = PLAN["server_rack"]; w, d, h = c["width"], c["depth"], c["height"]
    p = Piece("server_rack")
    p.box(0, .05, 0, w, h - .05, d, "graphite", bevel=.01, seg=1)
    p.box(0, 0, 0, w - .06, .05, d - .06, "graphite")
    p.box(0, .12, -d / 2 - .005, w - .08, h - .25, .01, "graphite")                      # front door
    for k in range(10): p.box(-w / 2 + .1, .25 + k * .17, -d / 2 - .012, .03, .012, .004, "led")   # status LEDs
    p.box(w / 2 - .07, .9, -d / 2 - .02, .02, .3, .02, "graphite")                        # handle
    return p.finish()

def sedan():
    c = PLAN["sedan"]; l, w, h, r = c["length"], c["width"], c["height"], c["wheel"]
    p = Piece("sedan")
    p.box(0, r * .55, 0, w, .5, l, "graphite", bevel=.08, seg=2)                           # lower body
    p.box(0, r * .55 + .5, .18, w - .16, h - r * .55 - .5, l * .5, "tablet_glass", bevel=.1, seg=2)   # cabin glass
    p.box(0, h - .03, .18, w - .3, .03, l * .38, "graphite", bevel=.01, seg=1)            # roof
    for s in (-1, 1):
        for z in (-l / 2 + .75, l / 2 - .78):
            p.cyl(s * (w / 2 - .1), r, z, r, .22, "charcoal", seg=12)                     # wheels (turned below)
    p.box(0, r * .55 + .2, -l / 2 - .01, w - .3, .06, .02, "charcoal")                    # grille
    p.box(0, r * .55 + .28, l / 2 + .005, w - .2, .06, .02, "tablet_glass")               # rear light bar
    return p.finish()

def coffee_machine():
    """The café and break room's coffee point (Interaction Engine, phase 1): walnut cabinet, limestone top, and a
    graphite espresso machine with a chrome group head and a lit display; cups beside it."""
    c = PLAN["coffee_machine"]; l, d, h, m = c["length"], c["depth"], c["height"], c["machine"]
    p = Piece("coffee_machine")
    p.box(0, .08, 0, l, h - .12, d - .04, "walnut", bevel=.008, seg=1)
    p.box(0, 0, 0, l - .06, .08, d - .1, "charcoal")
    p.box(0, h - .04, 0, l + .03, .04, d, "limestone", bevel=.004, seg=1)
    p.box(-.2, h, .04, m, .42, .42, "graphite", bevel=.02, seg=2)                         # the machine
    p.box(-.2, h + .17, -.18, .14, .05, .06, "chrome")                                   # group head
    p.box(-.2, h + .34, -.175, .22, .05, .01, "led")                                     # display
    for k in range(3): p.cyl(.18 + k * .1, h, -.05, .035, .08, "plaster", seg=10)       # cups
    return p.finish()

def turn_wheels(ob):
    """kit.cyl stands cylinders upright; a wheel's axle runs along x: turn those faces' vertices about their centre."""
    import bmesh, math
    from mathutils import Matrix, Vector
    bm = bmesh.new(); bm.from_mesh(ob.data); bm.verts.ensure_lookup_table()
    mi = [m.name for m in ob.data.materials].index("charcoal")
    faces = [f for f in bm.faces if f.material_index == mi]
    groups = {}
    for f in faces:
        c = f.calc_center_median(); key = (round(c.x, 1) > 0, round(-c.y, 1) > 0)   # side, front/back
        groups.setdefault(key, set()).update(f.verts)
    for vs in groups.values():
        vs = list(vs); cen = sum((v.co for v in vs), Vector()) / len(vs)
        bmesh.ops.rotate(bm, verts=vs, cent=cen, matrix=Matrix.Rotation(math.pi / 2, 3, "Y"))
    bm.to_mesh(ob.data); bm.free()

if __name__ == "__main__":
    kit.reset()
    built = {"wc_cubicle": wc_cubicle(), "vanity": vanity(), "storage_shelf": storage_shelf(), "server_rack": server_rack(), "sedan": sedan(),
             "coffee_machine": coffee_machine()}
    turn_wheels(built["sedan"])
    if BAKE: bake_ao(list(built.values()))
    kit.export_all(built, HERE, OUT, "cc-service.blend",
                   ["plan.json", "build_cc_service.py", "../realism-kit/kit.py", "../realism-kit/quantize_glb.py"], "SERVICE")
