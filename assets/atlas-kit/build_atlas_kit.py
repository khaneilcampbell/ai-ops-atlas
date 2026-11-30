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

if __name__ == "__main__":
    kit.reset()
    built = {"wall_panel": wall_panel(), "window_bay": window_bay(), "ceiling_light": ceiling_light()}
    if BAKE: bake_ao(list(built.values()))
    kit.export_all(built, HERE, OUT, "atlas-kit.blend",
                   ["plan.json", "build_atlas_kit.py", "../strategy-center/plan.json", "../realism-kit/kit.py", "../realism-kit/quantize_glb.py"], "KIT")
