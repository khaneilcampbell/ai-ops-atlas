"""Atlas architectural kit (3D production pipeline pilot, Khaneil 2026-11-30).

Reusable architectural components on the Strategy Center's standard, built as small GLBs in public/models/atlas-kit/:

  wall_panel     one 0.3 m module (two slats) of fluted walnut acoustic panelling: walnut slats over the fabric-wrapped acoustic
                 backing, charcoal reveals and the recessed charcoal skirting (the Strategy Center's walls)
  window_bay     one curtain-wall bay on the exterior's pane width (2.8 m): half a graphite mullion at each edge (two
                 bays side by side make one full mullion), head and sill track (the pane is the app's shared glass)
  ceiling_light  one 1.2 m module of recessed linear LED: a charcoal channel with a lit diffuser; modules butt into
                 continuous lines

Sizes come from assets/strategy-center/plan.json (heights, slats, mullions, LED) and this folder's plan.json
(modules). Same pipeline as every Atlas asset: assets/realism-kit/kit.py builds, bakes AO into vertex colours,
exports and quantizes; the app swaps the named materials for its own library (src/realism/materials.ts).

Run (Blender 4.2+ or the `bpy` Python module):
  /Applications/Blender.app/Contents/MacOS/Blender --background --python assets/atlas-kit/build_atlas_kit.py
  python assets/atlas-kit/build_atlas_kit.py            # with `pip install bpy`
Options after `--`:  --out <dir>   --samples <n>   --no-bake
"""
import json, os, sys
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
sys.path.insert(0, os.path.join(ROOT, "assets", "realism-kit"))
import kit
from kit import bake_ao, opt, BAKE

OUT = os.path.abspath(opt("--out", os.path.join(ROOT, "public", "models", "atlas-kit")))
PLAN = json.load(open(os.path.join(HERE, "plan.json")))
SC = json.load(open(os.path.join(ROOT, "assets", "strategy-center", "plan.json")))
H = SC["room"]["height"]; WS = SC["wallSlats"]; W = SC["windows"]; LED = SC["ceiling"]["led"]
Piece = kit.Piece

def wall_panel():
    """Faces -z (into the room), back face on z = 0, spanning x 0..module, from the floor to the ceiling."""
    m = PLAN["wallPanel"]["module"]; step = WS["slat"] + WS["slatGap"]; sk = WS["skirting"]; gap = WS["revealGap"]
    p = Piece("wall_panel")
    p.box(m / 2, 0, -.005, m, H, .01, "acoustic")                                   # fabric-wrapped backing
    p.box(m / 2, 0, -.015, m, sk, .03, "charcoal")                                   # recessed skirting
    x = step / 2
    while x < m:
        p.box(x, sk, -WS["depth"] / 2 - .01, WS["slat"], H - sk, WS["depth"], "walnut")
        x += step * 2
    for y in WS["reveals"]: p.box(m / 2, y - gap / 2, -WS["depth"] - .012, m, gap, .006, "charcoal")
    return p.finish()

def window_bay():
    """In the x-y plane, x 0..module, the room on -z: mullion halves at both edges, head and sill. The pane is the
    app's own glass material, drawn by the room (one glass for the whole building)."""
    m = PLAN["windowBay"]["module"]; mu = W["mullion"]
    p = Piece("window_bay")
    for x in (mu / 4, m - mu / 4): p.box(x, 0, 0, mu / 2, H, .1, "graphite")
    p.box(m / 2, W["head"], 0, m, H - W["head"], .1, "graphite")
    p.box(m / 2, 0, -.01, m, .05, .12, "graphite")
    return p.finish()

def ceiling_light():
    """Hangs below y = 0 (the slat underside), along x 0..module."""
    c = PLAN["ceilingLight"]; m = c["module"]
    p = Piece("ceiling_light")
    p.box(m / 2, -c["channelDepth"], 0, m, c["channelDepth"], c["channel"], "charcoal")
    p.box(m / 2, -c["channelDepth"] - .0025, 0, m - .02, .003, LED["width"], "led")
    return p.finish()

# Command Center floor cutaway pieces (Khaneil, 2026-11-30: "use blender to turn Atlas command center to look like the
# strategy center"). Every room in the cutaway is cut at one height so its furniture shows from above; these are the
# Strategy Center's walls, glass and door at that height, each with a section cap so the cut reads as architecture.
# They run along +x from the origin (the door and the rug are centred on it) and are centred on z = 0: the plan's
# wall line runs through their middle, as the boxes they replace did.
CUT = PLAN["cutaway"]; HC = CUT["height"]
kit.MATS.setdefault("glass", ("#c4d4cd", 0.04, 0.0))   # the app's shared floor-to-ceiling glass (materials.ts "glass")

def partition_low():
    """Fluted walnut on both faces of a fabric-wrapped acoustic core, charcoal skirting and reveals, and a walnut cap
    with a brass edge on each side (the Strategy Center's brass trims) where the cutaway cuts the wall. Four materials:
    the cutaway draws it once per material per floor, plus its shadow."""
    c = CUT["partition"]; m = c["module"]; step = WS["slat"] + WS["slatGap"]; sk = WS["skirting"]; gap = WS["revealGap"]
    core = c["core"]; top = HC - c["cap"]
    p = Piece("partition_low")
    p.box(m / 2, 0, 0, m, top, core, "acoustic")
    for s in (-1, 1):
        face = s * (core / 2)
        p.box(m / 2, 0, face + s * .012, m, sk, .024, "charcoal")
        x = step / 2
        while x < m:
            p.box(x, sk, face + s * WS["depth"] / 2, WS["slat"], top - sk, WS["depth"], "walnut")
            x += step * 2
        for y in WS["reveals"]:
            if y < top: p.box(m / 2, y - gap / 2, face + s * (WS["depth"] + .003), m, gap, .006, "charcoal")
        p.box(m / 2, top + c["cap"] - .012, s * (core / 2 + WS["depth"] + c["capOver"] - .004), m, .012, .008, "bronze")
    p.box(m / 2, top, 0, m, c["cap"], core + 2 * (WS["depth"] + c["capOver"]), "walnut")   # one walnut draw for slats and cap
    return p.finish()

def glazing_low():
    """A room's outer glass on the exterior's pane grid: the pane, half a graphite mullion at each edge (two bays make
    one), a graphite sill and a head rail at the cut."""
    m = CUT["glazing"]["module"]; mu = W["mullion"]
    p = Piece("glazing_low")
    p.box(m / 2, .06, 0, m - mu, HC - .1, .012, "glass")
    for x in (mu / 4, m - mu / 4): p.box(x, 0, 0, mu / 2, HC, .1, "graphite")
    p.box(m / 2, 0, 0, m, .06, .14, "graphite")
    p.box(m / 2, HC - .04, 0, m, .04, .1, "graphite")
    return p.finish()

def glass_front_low():
    """The atrium-side front: glass in graphite mullions every half pane, on a brushed bronze shoe."""
    c = CUT["glassFront"]; m = c["module"]; mu = W["mullion"]
    p = Piece("glass_front_low")
    p.box(m / 2, c["shoe"], 0, m - mu, HC - c["shoe"] - .04, .012, "glass")
    for x in (mu / 4, m - mu / 4): p.box(x, 0, 0, mu / 2, HC, .08, "graphite")
    p.box(m / 2, 0, 0, m, c["shoe"], .09, "bronze")
    p.box(m / 2, HC - .04, 0, m, .04, .08, "graphite")
    return p.finish()

def door_low():
    """The Strategy Center's bronze-framed double glass door (centred on the origin), with pull handles both sides."""
    d = CUT["door"]; w = d["width"]; f = d["frame"]; hw = w / 2
    p = Piece("door_low")
    for x in (-hw + f / 2, hw - f / 2, 0): p.box(x, 0, 0, f if x else f * .6, HC, .07, "bronze")
    p.box(0, 0, 0, w, .05, .07, "bronze")
    p.box(0, HC - .05, 0, w, .05, .07, "bronze")
    for s in (-1, 1):
        p.box(s * hw / 2, .05, 0, hw - f * 1.3, HC - .1, .012, "glass")
        for side in (-1, 1): p.cyl(s * .12, 1.0 - d["handle"] / 2, side * .05, .014, d["handle"], "bronze", seg=8)
    return p.finish()

def area_rug():
    """A low-pile rug for seating groups (the brief: fabric only under seating), centred on the origin."""
    r = CUT["rug"]; w, d, b = r["width"], r["depth"], r["border"]
    p = Piece("area_rug")
    p.box(0, 0, 0, w, .008, d, "rug", bevel=.004, seg=1)
    for s in (-1, 1):
        p.box(0, .008, s * (d / 2 - b / 2), w - .02, .002, b, "felt")
        p.box(s * (w / 2 - b / 2), .008, 0, b, .002, d - 2 * b, "felt")
    return p.finish()

if __name__ == "__main__":
    kit.reset()
    built = {"wall_panel": wall_panel(), "window_bay": window_bay(), "ceiling_light": ceiling_light(),
             "partition_low": partition_low(), "glazing_low": glazing_low(), "glass_front_low": glass_front_low(),
             "door_low": door_low(), "area_rug": area_rug()}
    if BAKE: bake_ao(list(built.values()))
    kit.export_all(built, HERE, OUT, "atlas-kit.blend",
                   ["plan.json", "build_atlas_kit.py", "../strategy-center/plan.json", "../realism-kit/kit.py", "../realism-kit/quantize_glb.py"], "KIT")
