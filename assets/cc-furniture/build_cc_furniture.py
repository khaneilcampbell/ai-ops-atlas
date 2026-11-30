"""Atlas Command Center shared furniture, Realism Engine (Khaneil, 2026-11-30).

One furniture library for the whole building, in the Strategy Center's materials (walnut, cognac leather, charcoal
metal, forest fabric, limestone). Builds, into public/models/cc-furniture/:

  lounge_chair   cognac leather lounge chair: walnut shell with a deep seat and back cushion, charcoal sled base
  sofa           three-seat sofa in forest fabric on a walnut plinth with charcoal legs, seat and back cushions
  coffee_table   low walnut coffee table with a limestone top inlay on a charcoal frame
  side_table     round charcoal side table with a walnut top
  bookshelf      walnut bookcase with bronze shelf edges and rows of books (Knowledge Repository, Output Library)
  reading_table  long walnut reading table on charcoal legs with two bronze reading lamps
  reception_desk walnut reception desk with a limestone transaction top, a lower work surface and a bronze kick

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

BOOKS = ["walnut_dark", "leather", "leather_cognac", "fabric", "felt", "limestone"]
def bookshelf():
    c = PLAN["bookshelf"]; w, d, h, n = c["width"], c["depth"], c["height"], c["shelves"]
    p = Piece("bookshelf")
    for s in (-1, 1): p.box(s * (w / 2 - .02), 0, 0, .04, h, d, "walnut")              # sides
    p.box(0, 0, 0, w, .08, d, "charcoal"); p.box(0, h - .04, 0, w, .04, d, "walnut")   # plinth, top
    p.box(0, .08, d / 2 - .01, w - .08, h - .12, .02, "walnut_dark")                    # back
    step = (h - .16) / n
    for k in range(n):
        y = .08 + step * k
        if k: p.box(0, y, 0, w - .08, .03, d - .02, "walnut"); p.box(0, y, -d / 2 + .005, w - .08, .03, .01, "bronze")
        x, i = -w / 2 + .06, k * 7
        while x < w / 2 - .12:                                                          # a row of books in blocks
            bw = .08 + .06 * ((i * 37) % 5) / 4; bh = step * (.62 + .25 * ((i * 53) % 7) / 6)
            p.box(x + bw / 2, y + .03, -.02, bw - .006, bh, d - .12, BOOKS[(i * 3 + k) % len(BOOKS)])
            x += bw + (.04 if (i % 6) == 5 else 0); i += 1
    return p.finish()

def bookshelf_lod1():
    """The cutaway's far bookcase: the same frame and shelves, each shelf's books as one block (about a tenth of the triangles)."""
    c = PLAN["bookshelf"]; w, d, h, n = c["width"], c["depth"], c["height"], c["shelves"]
    p = Piece("bookshelf_lod1")
    for s in (-1, 1): p.box(s * (w / 2 - .02), 0, 0, .04, h, d, "walnut")
    p.box(0, 0, 0, w, .08, d, "charcoal"); p.box(0, h - .04, 0, w, .04, d, "walnut")
    p.box(0, .08, d / 2 - .01, w - .08, h - .12, .02, "walnut_dark")
    step = (h - .16) / n
    for k in range(n):
        y = .08 + step * k
        if k: p.box(0, y, 0, w - .08, .03, d - .02, "walnut")
        p.box(0, y + .03, -.02, w - .16, step * .7, d - .12, BOOKS[k % len(BOOKS)])
    return p.finish()

def reading_table():
    c = PLAN["reading_table"]; l, w, h = c["length"], c["width"], c["height"]
    p = Piece("reading_table")
    for x in (-l / 2 + .15, l / 2 - .15):
        p.box(x, 0, 0, .05, h - .04, w - .2, "charcoal", bevel=.006, seg=1); p.box(x, 0, 0, .08, .02, w - .1, "charcoal")
    p.box(0, h - .04, 0, l, .04, w, "walnut", bevel=.008, seg=1)
    p.box(0, h, 0, l - .3, .004, .5, "leather")                                          # leather inlay strip
    for x in (-l / 4, l / 4):                                                             # bronze reading lamps
        p.cyl(x, h, 0, .06, .015, "bronze", 12); p.cyl(x, h + .015, 0, .008, .32, "bronze", 6)
        p.box(x, h + .34, 0, .32, .03, .09, "bronze", bevel=.01, seg=1); p.box(x, h + .325, 0, .28, .006, .06, "led")
    return p.finish()

def reception_desk():
    c = PLAN["reception_desk"]; l, d, h, wt = c["length"], c["depth"], c["height"], c["workTop"]
    p = Piece("reception_desk")
    p.box(0, 0, 0, l, .06, d, "bronze")                                                   # bronze kick
    p.box(0, .06, -d / 2 + .06, l, h - .1, .12, "walnut", bevel=.01, seg=1)               # front panel faces -z (visitors)
    for s in (-1, 1): p.box(s * (l / 2 - .06), .06, 0, .12, h - .1, d, "walnut", bevel=.01, seg=1)
    p.box(0, h - .04, -d / 2 + .12, l + .04, .04, .32, "limestone", bevel=.006, seg=1)    # transaction top
    p.box(0, wt - .03, .08, l - .2, .03, d - .3, "walnut")                                # staff work surface
    for k in range(9): p.box(-l / 2 + .2 + k * (l - .4) / 8, .1, -d / 2 - .002, .012, h - .2, .004, "walnut_dark")   # fluting
    p.box(0, h - .07, -d / 2 + .005, l - .2, .01, .01, "led")                              # LED line under the top
    return p.finish()

if __name__ == "__main__":
    kit.reset()
    built = {"lounge_chair": lounge_chair(), "sofa": sofa(), "coffee_table": coffee_table(), "side_table": side_table(),
             "bookshelf": bookshelf(), "bookshelf_lod1": bookshelf_lod1(), "reading_table": reading_table(), "reception_desk": reception_desk()}
    if BAKE: bake_ao(list(built.values()))
    kit.export_all(built, HERE, OUT, "cc-furniture.blend",
                   ["plan.json", "build_cc_furniture.py", "../realism-kit/kit.py", "../realism-kit/quantize_glb.py"], "FURNITURE")
