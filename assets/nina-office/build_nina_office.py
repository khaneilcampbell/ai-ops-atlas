# Nina Petrova's private office (Website Operations Studio), built in Higgsfield 3D Jutsu (hosted Blender 5.2).
# Khaneil, 2026-12-04: "make it like a corporate office just for her use higgsfields blender to create her office".
# Run it in an empty scene; it writes public/models/nina-office/office.glb via the 3D Jutsu GLB export.
# Metres. Blender X = Atlas x, Blender Y = Atlas -z (the back wall is +Y), Z up. Origin = floor centre.
# The five screen frames on the media wall are where Atlas draws each station's live status
# (src/nina/officeLayout.ts mirrors SCREENS; officeLayout.test.ts fails if the two drift).
import bpy, math

W, D, H = 8.0, 6.0, 2.7          # footprint and wall height
SCREENS = [(-2.6, 1.62), (-1.3, 1.62), (0.0, 1.62), (1.3, 1.62), (2.6, 1.62)]  # (x, centre height)
SCREEN_W, SCREEN_H = 1.16, 0.68
WALL_Y = D / 2 - 0.06            # inner face of the back wall

for o in list(bpy.data.objects): bpy.data.objects.remove(o, do_unlink=True)

def mat(name, rgb, rough=0.5, metal=0.0, alpha=1.0, emit=None):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes.get("Principled BSDF")
    b.inputs["Base Color"].default_value = (*rgb, 1)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    if alpha < 1:
        b.inputs["Alpha"].default_value = alpha
        m.surface_render_method = "BLENDED"
    if emit:
        b.inputs["Emission Color"].default_value = (*emit, 1)
        b.inputs["Emission Strength"].default_value = 2.0
    return m

M = {
    "walnut": mat("walnut", (0.16, 0.085, 0.045), 0.45),
    "floor": mat("oak_floor", (0.42, 0.30, 0.20), 0.55),
    "stone": mat("stone", (0.82, 0.80, 0.76), 0.25),
    "metal": mat("black_metal", (0.02, 0.02, 0.022), 0.35, 0.9),
    "glass": mat("glass", (0.75, 0.86, 0.9), 0.05, 0.0, 0.22),
    "leather": mat("leather", (0.36, 0.17, 0.08), 0.5),
    "fabric": mat("fabric", (0.30, 0.31, 0.33), 0.9),
    "rug": mat("rug", (0.17, 0.19, 0.24), 0.95),
    "plant": mat("plant", (0.10, 0.28, 0.12), 0.7),
    "screen": mat("screen_off", (0.01, 0.012, 0.016), 0.2),
    "book_a": mat("book_a", (0.55, 0.50, 0.42), 0.8),
    "book_b": mat("book_b", (0.12, 0.20, 0.30), 0.8),
    "wall": mat("plaster", (0.86, 0.84, 0.80), 0.8),
    "lamp": mat("lamp", (1.0, 0.85, 0.6), 0.4, 0.0, 1.0, (1.0, 0.8, 0.55)),
}

def box(name, loc, size, m, rot=0.0):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc)
    o = bpy.context.object
    o.name = name; o.scale = size; o.rotation_euler[2] = rot
    o.data.materials.append(M[m])
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    return o

def cyl(name, loc, r, h, m, verts=24):
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=r, depth=h, location=loc)
    o = bpy.context.object; o.name = name; o.data.materials.append(M[m]); return o

# --- shell: floor, solid back and left walls (the camera looks in from the front-right), glass right side
box("ENV_floor", (0, 0, 0.01), (W, D, 0.02), "floor")
box("ENV_back_wall", (0, D / 2, H / 2), (W, 0.12, H), "wall")
box("ENV_left_wall", (-W / 2, 0, H / 2), (0.12, D, H), "wall")
# fluted walnut feature panel behind the media wall
for i in range(40):
    x = -3.3 + i * (6.6 / 39)
    box(f"ENV_flute_{i}", (x, WALL_Y - 0.02, 1.4), (0.12, 0.05, 2.5), "walnut")
# glass partition with slim black mullions along the right side, closed from the back wall to the front corner
for i, y in enumerate([-2.1, -0.6, 0.9, 2.4]):
    box(f"ENV_glass_{i}", (W / 2, y, 1.25), (0.02, 1.46, 2.4), "glass")
for i, y in enumerate([-2.97, -1.35, 0.15, 1.65, 2.94]):
    box(f"ENV_mullion_{i}", (W / 2, y, 1.25), (0.05, 0.05, 2.5), "metal")
box("ENV_glass_head", (W / 2, 0, 2.47), (0.06, D, 0.06), "metal")
box("ENV_rug_desk", (0, 0.7, 0.025), (4.2, 2.8, 0.01), "rug")
# entrance on the lobby side, facing the lift (Khaneil, Dec 4: "add glass door for entrance", then "move door
# to lobby side where elvator is"): a glass front wall along the front edge with a pair of framed glass doors in
# the middle, a transom over them and bar handles on both faces. The lift landing is in front of x = 0.
DOOR_X, DOOR_W, DOOR_H = 0.0, 1.6, 2.2
FRONT_Y = -D / 2 + 0.03
for sx in (-1, 1):
    for k, x in enumerate((1.6, 3.2)):  # two fixed panes each side of the doors
        box(f"ENV_front_glass_{sx}_{k}", (DOOR_X + sx * x, FRONT_Y, 1.25), (1.5, 0.02, 2.4), "glass")
    for k, x in enumerate((DOOR_W / 2 + 0.02, 2.4)):
        box(f"ENV_front_mullion_{sx}_{k}", (DOOR_X + sx * x, FRONT_Y, 1.25), (0.05, 0.05, 2.5), "metal")
    box(f"ENV_door_leaf_{sx}", (DOOR_X + sx * DOOR_W / 4, FRONT_Y, 0.02 + DOOR_H / 2), (DOOR_W / 2 - 0.02, 0.02, DOOR_H - 0.04), "glass")
    box(f"ENV_door_stile_{sx}", (DOOR_X + sx * 0.03, FRONT_Y, 0.02 + DOOR_H / 2), (0.03, 0.04, DOOR_H - 0.04), "metal")
    for f in (-1, 1): box(f"ENV_door_handle_{sx}_{f}", (DOOR_X + sx * 0.12, FRONT_Y + f * 0.05, 1.05), (0.025, 0.025, 0.8), "metal")
for z in (0.04, DOOR_H): box(f"ENV_door_rail_{z}", (DOOR_X, FRONT_Y, z), (DOOR_W, 0.05, 0.06), "metal")
box("ENV_transom", (DOOR_X, FRONT_Y, 2.34), (DOOR_W, 0.02, 0.2), "glass")
box("ENV_front_head", (0, FRONT_Y, 2.47), (W, 0.06, 0.06), "metal")

# --- media wall: five screens (Atlas draws live status on them) over a stone-topped walnut credenza
for i, (x, z) in enumerate(SCREENS):
    box(f"SCREEN_{i}", (x, WALL_Y - 0.08, z), (SCREEN_W + 0.04, 0.04, SCREEN_H + 0.04), "screen")
box("HERO_credenza", (0, WALL_Y - 0.32, 0.33), (6.4, 0.5, 0.62), "walnut")
box("HERO_credenza_top", (0, WALL_Y - 0.32, 0.65), (6.5, 0.54, 0.03), "stone")

# --- executive desk facing the media wall, Nina's chair in front of it
box("HERO_desk_top", (0, 1.15, 0.74), (2.3, 0.95, 0.05), "walnut")
box("HERO_desk_modesty", (0, 1.6, 0.42), (2.1, 0.04, 0.6), "walnut")
for sx in (-1, 1):
    box(f"HERO_desk_leg_{sx}", (sx * 1.08, 1.15, 0.36), (0.06, 0.85, 0.72), "metal")
box("HERO_desk_return", (1.55, 0.75, 0.37), (0.55, 1.3, 0.72), "walnut")
for sx in (-1, 1):  # twin monitors on the desk
    box(f"HERO_monitor_{sx}", (sx * 0.33, 1.42, 1.06), (0.6, 0.03, 0.36), "screen", rot=sx * -0.12)
    box(f"HERO_monitor_arm_{sx}", (sx * 0.33, 1.47, 0.86), (0.04, 0.04, 0.22), "metal")
box("HERO_laptop", (0.0, 0.95, 0.775), (0.34, 0.24, 0.015), "metal")
cyl("HERO_lamp_base", (-0.9, 1.35, 0.78), 0.07, 0.02, "metal")
cyl("HERO_lamp_stem", (-0.9, 1.35, 0.98), 0.012, 0.4, "metal", 8)
cyl("HERO_lamp_shade", (-0.9, 1.35, 1.2), 0.11, 0.1, "lamp")

def chair(prefix, x, y, rot, m="leather", high=True):
    c = math.cos(rot); s = math.sin(rot)
    def at(dx, dy): return (x + dx * c - dy * s, y + dx * s + dy * c)
    box(f"{prefix}_seat", (*at(0, 0), 0.47), (0.52, 0.5, 0.09), m, rot)
    box(f"{prefix}_back", (*at(0, -0.25), 0.85 if high else 0.72), (0.5, 0.07, 0.7 if high else 0.45), m, rot)
    cyl(f"{prefix}_post", (x, y, 0.24), 0.03, 0.42, "metal", 8)
    cyl(f"{prefix}_base", (x, y, 0.04), 0.3, 0.04, "metal", 12)

chair("HERO_chair", 0, 0.3, 0.0)                 # faces +Y, toward desk and screens

# --- meeting nook, front left: round stone table, three chairs
cyl("MID_meet_top", (-2.5, -1.6, 0.74), 0.55, 0.04, "stone", 32)
cyl("MID_meet_stem", (-2.5, -1.6, 0.37), 0.06, 0.72, "metal", 12)
cyl("MID_meet_foot", (-2.5, -1.6, 0.02), 0.3, 0.03, "metal", 16)
for k, a in enumerate((0.3, 2.4, 4.4)):
    cx, cy = -2.5 + math.cos(a) * 0.95, -1.6 + math.sin(a) * 0.95
    chair(f"MID_meet_chair_{k}", cx, cy, a + math.pi / 2, "fabric", False)

# --- bookshelves along the left wall
for k in range(2):
    y = -0.1 + k * 1.6
    box(f"MID_shelf_side_a{k}", (-W / 2 + 0.25, y - 0.7, 1.1), (0.36, 0.03, 2.2), "walnut")
    box(f"MID_shelf_side_b{k}", (-W / 2 + 0.25, y + 0.7, 1.1), (0.36, 0.03, 2.2), "walnut")
    for r in range(5):
        z = 0.15 + r * 0.48
        box(f"MID_shelf_{k}_{r}", (-W / 2 + 0.25, y, z), (0.36, 1.4, 0.03), "walnut")
        if r < 4:
            for b in range(9):
                if (b + r + k) % 4 == 3: continue
                h = 0.26 + ((b * 7 + r * 3) % 5) * 0.03
                box(f"MID_book_{k}_{r}_{b}", (-W / 2 + 0.27, y - 0.6 + b * 0.14, z + 0.015 + h / 2), (0.24, 0.05, h), "book_a" if (b + r) % 3 else "book_b")

# --- lounge along the glass wall, behind the desk return, so the way in from the door stays clear
box("MID_sofa_base", (3.43, 1.0, 0.22), (0.85, 2.0, 0.38), "fabric")
box("MID_sofa_back", (3.8, 1.0, 0.6), (0.18, 2.0, 0.5), "fabric")
for sy in (-1, 1): box(f"MID_sofa_arm_{sy}", (3.43, 1.0 + sy * 0.95, 0.48), (0.85, 0.14, 0.28), "fabric")
box("MID_coffee_table", (2.5, 1.0, 0.2), (0.55, 1.1, 0.04), "stone")
for sx in (-1, 1):
    for sy in (-1, 1): box(f"MID_ct_leg_{sx}{sy}", (2.5 + sx * 0.22, 1.0 + sy * 0.5, 0.09), (0.03, 0.03, 0.18), "metal")

# --- plants in the corners
for k, (x, y) in enumerate([(-3.5, 2.5), (3.55, 2.5), (-3.5, -2.4)]):
    cyl(f"BG_pot_{k}", (x, y, 0.25), 0.22, 0.5, "stone", 16)
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2, radius=0.45, location=(x, y, 1.0))
    p = bpy.context.object; p.name = f"BG_plant_{k}"; p.scale = (1, 1, 1.35); p.data.materials.append(M["plant"])
    bpy.ops.object.transform_apply(scale=True)

# --- join everything except the screens into one mesh per material (low draw count in Atlas)
by_mat = {}
for o in bpy.data.objects:
    if o.type != "MESH" or o.name.startswith("SCREEN_"): continue
    by_mat.setdefault(o.data.materials[0].name, []).append(o)
for name, objs in by_mat.items():
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    if len(objs) > 1: bpy.ops.object.join()
    bpy.context.object.name = f"OFFICE_{name}"

# --- light rig and the delivery camera (front-right, like Atlas's interior camera)
bpy.ops.object.light_add(type="SUN", location=(4, -4, 6)); sun = bpy.context.object
sun.name = "LGT_key"; sun.data.energy = 3.0; sun.rotation_euler = (math.radians(50), 0, math.radians(35))
bpy.ops.object.light_add(type="POINT", location=(0, 0, 2.5)); fill = bpy.context.object
fill.name = "LGT_fill"; fill.data.energy = 400; fill.data.shadow_soft_size = 2.0
bpy.ops.object.camera_add(location=(7.2, -7.6, 5.6)); cam = bpy.context.object
cam.name = "CAM_main"; cam.data.lens = 28
d = cam.location.copy(); import mathutils
cam.rotation_euler = (mathutils.Vector((0, 0.4, 0.6)) - d).to_track_quat("-Z", "Y").to_euler()
bpy.context.scene.camera = cam
w = bpy.context.scene.world or bpy.data.worlds.new("World"); bpy.context.scene.world = w
w.use_nodes = True; w.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.6

counts = {o.name: len(o.data.polygons) for o in bpy.data.objects if o.type == "MESH"}
result = {"objects": len(counts), "tris": sum(counts.values()), "names": sorted(counts)}
