"""Atlas Command Center shared furniture, Realism Engine (Khaneil, 2026-11-30).

One furniture library for the whole building, in the Strategy Center's materials (walnut, cognac leather, charcoal
metal, forest fabric, limestone). Builds, into public/models/cc-furniture/:

  lounge_chair   cognac leather lounge chair: walnut shell with a deep seat and back cushion, charcoal sled base
  sofa           three-seat sofa in forest fabric on a walnut plinth with charcoal legs, seat and back cushions
  coffee_table   low walnut coffee table with a limestone top inlay on a charcoal frame
  side_table     round charcoal side table with a walnut top

Every dimension comes from plan.json, which the app reads too. Shared Blender pieces, the bake, export and
quantization are in assets/realism-kit/kit.py.

Run: python assets/cc-furniture/build_cc_furniture.py   (bpy module) or Blender --background --python ...
Options after `--`:  --out <dir>   --samples <n>   --no-bake
"""
import json, math, os, sys
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
sys.path.insert(0, os.path.join(ROOT, "assets", "realism-kit"))
import kit
from kit import bake_ao, opt, BAKE

OUT = os.path.abspath(opt("--out", os.path.join(ROOT, "public", "models", "cc-furniture")))
PLAN = json.load(open(os.path.join(HERE, "plan.json")))
class Piece(kit.Piece):
    def __init__(self, name): super().__init__(name, PLAN["uvScale"])

def lounge_chair():
    c = PLAN["lounge_chair"]; w, d, sh, bh = c["width"], c["depth"], c["seatHeight"], c["backHeight"]
    p = Piece("lounge_chair")
    for s in (-1, 1):                                                                 # charcoal sled base
        p.box(s * (w / 2 - .06), .012, 0, .03, .024, d - .1, "charcoal", bevel=.006, seg=1)
        for z in (-d / 2 + .1, d / 2 - .12): p.box(s * (w / 2 - .06), .1, z, .03, .18, .03, "charcoal")
    p.box(0, .2, 0, w - .06, .05, d - .06, "walnut", bevel=.012, seg=1)               # walnut shell: seat pan
    for s in (-1, 1): p.box(s * (w / 2 - .04), .36, .02, .07, .3, d - .1, "walnut", bevel=.015, seg=2)   # arms
    p.box(0, .42, d / 2 - .06, w - .06, .5, .07, "walnut", rx=.12, bevel=.015, seg=2)  # back
    p.box(0, sh - .08, -.02, w - .2, .16, d - .2, "leather_cognac", bevel=.05, seg=3)  # seat cushion, top at seatHeight
    p.box(0, bh - .2, d / 2 - .14, w - .22, .42, .12, "leather_cognac", rx=.14, bevel=.05, seg=3)   # back cushion
    return p.finish()

def sofa():
    c = PLAN["sofa"]; w, d, sh, bh, n = c["width"], c["depth"], c["seatHeight"], c["backHeight"], c["seats"]
    p = Piece("sofa")
    for x in (-w / 2 + .1, w / 2 - .1):
        for z in (-d / 2 + .1, d / 2 - .1): p.cyl(x, 0, z, .022, .1, "charcoal", 8, r2=.016)
    p.box(0, .1, 0, w, .08, d, "walnut", bevel=.012, seg=1)                           # walnut plinth
    p.box(0, .18, .02, w - .04, .12, d - .06, "fabric", bevel=.02, seg=1)             # base
    for s in (-1, 1): p.box(s * (w / 2 - .09), .4, 0, .18, .34, d - .02, "fabric", bevel=.04, seg=2)   # arms
    p.box(0, .48, d / 2 - .1, w - .04, .58, .2, "fabric", bevel=.04, seg=2)           # back
    cw = (w - .36) / n
    for k in range(n):
        x = -w / 2 + .18 + cw * (k + .5)
        p.box(x, sh - .18, -.04, cw - .02, .18, d - .3, "fabric", bevel=.045, seg=3)   # seat cushions, top at seatHeight
        p.box(x, bh - .16, d / 2 - .24, cw - .04, .4, .14, "fabric", rx=.12, bevel=.05, seg=3)
    return p.finish()

def coffee_table():
    c = PLAN["coffee_table"]; w, d, h = c["width"], c["depth"], c["height"]
    p = Piece("coffee_table")
    for x in (-w / 2 + .06, w / 2 - .06): p.box(x, 0, 0, .03, h - .04, d - .1, "charcoal", bevel=.005, seg=1)
    p.box(0, .08, 0, w - .14, .02, d - .14, "charcoal")                              # lower shelf
    p.box(0, h - .04, 0, w, .04, d, "walnut", bevel=.01, seg=1)
    p.box(0, h - .005, 0, w - .2, .01, d - .2, "limestone")                          # stone inlay
    return p.finish()

def side_table():
    c = PLAN["side_table"]; r, h = c["radius"], c["height"]
    p = Piece("side_table")
    p.cyl(0, 0, 0, r * .65, .02, "charcoal", 16); p.cyl(0, .02, 0, .02, h - .05, "charcoal", 8)
    p.cyl(0, h - .03, 0, r, .03, "walnut", 20)
    return p.finish()

if __name__ == "__main__":
    kit.reset()
    built = {"lounge_chair": lounge_chair(), "sofa": sofa(), "coffee_table": coffee_table(), "side_table": side_table()}
    if BAKE: bake_ao(list(built.values()))
    kit.export_all(built, HERE, OUT, "cc-furniture.blend",
                   ["plan.json", "build_cc_furniture.py", "../realism-kit/kit.py", "../realism-kit/quantize_glb.py"], "FURNITURE")
