"""Builds the landing page's provincial bus. Run with Blender 5.3:

  blender -b --factory-startup --python models/bus.py -- <paint.png> <out.glb> [preview.png]

Axes: x right, y forward, z up from the road, in metres. Seats and windows match VEHICLES.bus in
src/core/vehicles.ts (cabin floor at 0.88 m), so sunlight falls where the calculation says it does.
"""
import math
import sys

import bmesh
import bpy
from mathutils import Matrix, Vector

args = sys.argv[sys.argv.index("--") + 1:]
PAINT, OUT = args[0], args[1]
PREVIEW = args[2] if len(args) > 2 else None

FLOOR = 0.88
SILL, HEAD = FLOOR + 0.75, FLOOR + 1.78
ROWS = [round(3.85 - r * 0.85, 2) for r in range(10)] + [-4.65]
AXLES = (3.35, -2.85)
WHEEL_R = 0.48
W = 1.25
BLACK, DARK, GREY, FLOORC, AISLE, RED, PIPING, YELLOW, SACK, TARP, CARTON, GREEN, AMBER, TAIL, WHITE, CREAM = range(16)

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene


# ---------- materials ----------
def material(name, rough, metal=0.0, color=None, alpha=1.0, emit=0.0, coat=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    if coat:
        b.inputs["Coat Weight"].default_value = coat
        b.inputs["Coat Roughness"].default_value = 0.08
    if color:
        b.inputs["Base Color"].default_value = (*color, 1)
    else:
        t = m.node_tree.nodes.new("ShaderNodeTexImage")
        t.image = IMG
        m.node_tree.links.new(t.outputs["Color"], b.inputs["Base Color"])
        if emit:
            m.node_tree.links.new(t.outputs["Color"], b.inputs["Emission Color"])
    if emit:
        if color:
            b.inputs["Emission Color"].default_value = (*color, 1)
        b.inputs["Emission Strength"].default_value = emit
    if alpha < 1:
        b.inputs["Alpha"].default_value = alpha
        m.surface_render_method = "BLENDED"
    m.use_backface_culling = False
    return m


IMG = bpy.data.images.load(PAINT)
MATS = {
    "paint": material("paint", 0.32, coat=0.6),
    "matte": material("matte", 0.82),
    "chrome": material("chrome", 0.18, 1.0, (0.78, 0.8, 0.83)),
    "glass": material("glass", 0.05, 0.0, (0.42, 0.6, 0.66), alpha=0.28),
    "lamp": material("lamp", 0.2, 0.0, (1.0, 0.96, 0.84), emit=0.7),
    "glow": material("glow", 0.35, emit=0.45),
}


# ---------- small helpers ----------
def swatch(i):
    return ((i + 0.5) / 16, 1 - 1488 / 1536)


def finish(bm, name, mat, color=None, smooth=40, uv=None):
    """Turns a bmesh into an object. `color` picks a flat colour; `uv(face, co)` paints from the atlas."""
    layer = bm.loops.layers.uv.verify()
    for f in bm.faces:
        for l in f.loops:
            l[layer].uv = uv(f, l.vert.co) if uv else swatch(color if color is not None else WHITE)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    me.materials.append(MATS[mat])
    ob = bpy.data.objects.new(name, me)
    scene.collection.objects.link(ob)
    if smooth:
        me.shade_smooth()
        me.set_sharp_from_angle(angle=math.radians(smooth))
    return ob


def box(name, mat, color, center, size, bevel=0.0, rot=None, segs=2):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    bmesh.ops.scale(bm, vec=size, verts=bm.verts)
    if bevel:
        bmesh.ops.bevel(bm, geom=bm.edges[:], offset=bevel, segments=segs, profile=0.6, affect="EDGES")
    if rot:
        bmesh.ops.rotate(bm, matrix=rot, verts=bm.verts)
    bmesh.ops.translate(bm, vec=center, verts=bm.verts)
    return finish(bm, name, mat, color)


def tube(name, mat, color, pts, r, sides=8):
    """Round bar through the points."""
    bm = bmesh.new()
    rings = []
    P = [Vector(p) for p in pts]
    for i, p in enumerate(P):
        d = (P[min(i + 1, len(P) - 1)] - P[max(i - 1, 0)]).normalized()
        a = d.orthogonal().normalized() if i == 0 else (rings_a - d * rings_a.dot(d)).normalized()
        rings_a = a
        b = d.cross(a)
        rings.append([bm.verts.new(p + (a * math.cos(t) + b * math.sin(t)) * r)
                      for t in [2 * math.pi * k / sides for k in range(sides)]])
    for q, s in zip(rings, rings[1:]):
        for k in range(sides):
            bm.faces.new((q[k], q[(k + 1) % sides], s[(k + 1) % sides], s[k]))
    bm.faces.new(rings[0][::-1])
    bm.faces.new(rings[-1])
    return finish(bm, name, mat, color, 60)


def lathe(name, mat, color, profile, center=(0, 0, 0), segs=36):
    """Spins (radius, x) points round the x axis."""
    bm = bmesh.new()
    rings = [[bm.verts.new((x, r * math.cos(t), r * math.sin(t))) for t in [2 * math.pi * k / segs for k in range(segs)]]
             for r, x in profile]
    for q, s in zip(rings, rings[1:]):
        for k in range(segs):
            bm.faces.new((q[k], q[(k + 1) % segs], s[(k + 1) % segs], s[k]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bmesh.ops.translate(bm, vec=center, verts=bm.verts)
    return finish(bm, name, mat, color, 35)


def round_rect(a0, a1, b0, b1, r, n=5):
    pts = []
    for ca, cb, s in ((a1 - r, b1 - r, 0), (a0 + r, b1 - r, 1), (a0 + r, b0 + r, 2), (a1 - r, b0 + r, 3)):
        for k in range(n + 1):
            t = math.pi / 2 * (s + k / n)
            pts.append((ca + r * math.cos(t), cb + r * math.sin(t)))
    return pts


def prism(bm, pts, place, lo, hi):
    """Closed solid from an outline; place(a, b, depth) gives the 3D point."""
    A = [bm.verts.new(place(a, b, lo)) for a, b in pts]
    B = [bm.verts.new(place(a, b, hi)) for a, b in pts]
    n = len(pts)
    for i in range(n):
        bm.faces.new((A[i], A[(i + 1) % n], B[(i + 1) % n], B[i]))
    bm.faces.new(A[::-1])
    bm.faces.new(B)


def ring(bm, inner, outer, place, lo, hi):
    n = len(inner)
    v = [[bm.verts.new(place(a, b, d)) for a, b in p] for p, d in ((inner, lo), (outer, lo), (outer, hi), (inner, hi))]
    for i in range(n):
        j = (i + 1) % n
        for k in range(4):
            q, s = v[k], v[(k + 1) % 4]
            bm.faces.new((q[i], q[j], s[j], s[i]))


# ---------- body shape: stacked outlines with curved front and rear ----------
def lerp(a, b, t):
    return a + (b - a) * max(0.0, min(1.0, t))


def level(z):
    """(half width, front depth, rear depth) of the outline at height z."""
    if z < 0.5:
        k = (0.5 - z) / 0.16
        return W - 0.07 * k * k, 0.56 - 0.05 * k * k, 0.32 - 0.04 * k * k
    front = 0.56 if z < 1.5 else 0.56 - 0.25 * ((z - 1.5) / 1.3) ** 1.25
    if z <= 2.74:
        return W, front, 0.32
    a = math.asin(min(1.0, (z - 2.74) / 0.33))
    pull = 0.34 * (1 - math.cos(a))
    return W - pull, max(0.05, front - pull * 0.9), max(0.05, 0.32 - pull * 0.7)


FRONT_Y, REAR_Y = 5.42, -5.62


def outline(z, inset=0.0, n=40):
    w, f, r = level(z)
    w, f, r = w - inset, f - inset, r - inset
    pts = []
    for k in range(n + 1):  # front, right to left
        t = math.pi * k / n
        c, s = math.cos(t), math.sin(t)
        pts.append((w * math.copysign(abs(c) ** (2 / 4.2), c), FRONT_Y + f * abs(s) ** (2 / 4.2)))
    for k in range(n + 1):  # rear, left to right
        t = math.pi * k / n
        c, s = -math.cos(t), math.sin(t)
        pts.append((w * math.copysign(abs(c) ** (2 / 6), c), REAR_Y - r * abs(s) ** (2 / 6)))
    return pts


def front_y(x, z):
    w, f, _ = level(z)
    return FRONT_Y + f * max(0.0, 1 - (abs(x) / w) ** 4.2) ** (1 / 4.2)


def shell(inset, zs, roof_drop=0.0):
    bm = bmesh.new()
    rings = [[bm.verts.new((x, y, z - roof_drop * (z > 2.7))) for x, y in outline(z, inset)] for z in zs]
    # Crown: draw the last outline in towards the centre line.
    top = zs[-1] - roof_drop
    last = outline(zs[-1], inset)
    for s, up in ((0.8, 0.022), (0.55, 0.038), (0.25, 0.046)):
        rings.append([bm.verts.new((x * s, y * (0.96 + 0.04 * s), top + up)) for x, y in last])
    n = len(rings[0])
    for q, s in zip(rings, rings[1:]):
        for i in range(n):
            bm.faces.new((q[i], q[(i + 1) % n], s[(i + 1) % n], s[i]))
    bm.faces.new(rings[0][::-1])
    bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm


ZS = [0.34, 0.38, 0.43, 0.5, 0.7, 0.9, 1.03, 1.2, 1.4, 1.54, 1.7, 1.9, 2.1, 2.3, 2.5, 2.66, 2.74, 2.8, 2.86, 2.92, 2.97, 3.01, 3.04, 3.06]


def raw(bm, name):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    scene.collection.objects.link(ob)
    return ob


def cut(target, cutter):
    m = target.modifiers.new("cut", "BOOLEAN")
    m.operation, m.solver, m.object = "DIFFERENCE", "EXACT", cutter
    bpy.context.view_layer.objects.active = target
    bpy.ops.object.modifier_apply(modifier=m.name)
    bpy.data.objects.remove(cutter)


side_place = lambda y, z, d: (d, y, z)
end_place = lambda x, z, d: (x, d, z)
body = raw(shell(0, ZS), "body")
cut(body, raw(shell(0.06, [0.56, 0.7, 1.03, 1.5, 1.9, 2.3, 2.66, 2.74, 2.8, 2.86, 2.92, 2.97, 3.01], 0.05), "hollow"))

windows = [(y - 0.38, y + 0.38, SILL, HEAD) for y in ROWS]
DRIVER = (4.47, 5.33, SILL, HEAD)
DOOR = (4.47, 5.35, 0.42, 2.7)
bm = bmesh.new()
for y0, y1, z0, z1 in windows:
    prism(bm, round_rect(y0, y1, z0, z1, 0.07), side_place, -2, 2)
prism(bm, round_rect(*DRIVER, 0.07), side_place, -2, 0)
prism(bm, round_rect(*DOOR, 0.05), side_place, 0.3, 2)
WIND = (-1.1, 1.1, FLOOR + 0.7, FLOOR + 1.83)
prism(bm, round_rect(*WIND, 0.12), end_place, 5.0, 7)
REARW = (-0.85, 0.85, 1.85, 2.6)
prism(bm, round_rect(*REARW, 0.12), end_place, -7, -5.4)
for ay in AXLES:  # wheel arches
    for lo, hi in ((-2, -0.72), (0.72, 2)):
        arch = [(ay + 0.62 * math.cos(t), WHEEL_R + 0.62 * math.sin(t)) for t in [math.pi * k / 20 for k in range(21)]]
        prism(bm, arch + [(ay - 0.62, 0.1), (ay + 0.62, 0.1)], side_place, lo, hi)
bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
cut(body, raw(bm, "holes"))

PX = 2048 / 12
va = lambda px: 1 - px / 1536


def body_uv(f, co):
    c, n = f.calc_center_median(), f.normal
    out = Vector((c.x, max(0, c.y - 4.6) + min(0, c.y + 4.9), c.z - 1.6 if c.z > 2.75 or c.z < 0.5 else 0))
    d = n.dot(out.normalized()) if out.length else 0
    if d < 0.3:
        return swatch(CREAM if d < -0.3 else DARK)
    row = (3.1 - co.z) * PX
    if n.z > 0.75:
        return swatch(WHITE)
    if abs(n.y) > abs(n.x):
        return ((222 - co.x * PX) / 2048, va(960 + row)) if n.y > 0 else ((722 + co.x * PX) / 2048, va(960 + row))
    return ((co.y + 6) / 12, va(row)) if n.x > 0 else ((6 - co.y) / 12, va(480 + row))


bm = bmesh.new()
bm.from_mesh(body.data)
bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 4])
bm.normal_update()
bpy.data.objects.remove(body)
finish(bm, "body", "paint", smooth=32, uv=body_uv)

# ---------- glazing ----------
bm = bmesh.new()
glass = bmesh.new()
rails = bmesh.new()
grow = lambda r, g: (r[0] - g, r[1] + g, r[2] - g, r[3] + g)
for i, win in enumerate(windows + [DRIVER]):
    for sx in ((-1, 1) if i < len(windows) else (-1,)):
        ring(bm, round_rect(*grow(win, -0.018), 0.055), round_rect(*grow(win, 0.022), 0.09), side_place, sx * 1.18, sx * 1.263)
        y0, y1, z0, z1 = win
        mid = (y0 + y1) / 2
        # Sliding panes: the rear half is glass, the front half is pushed open.
        prism(glass, [(y0 + 0.01, z0 + 0.01), (mid + 0.02, z0 + 0.01), (mid + 0.02, z1 - 0.01), (y0 + 0.01, z1 - 0.01)],
              side_place, sx * 1.212, sx * 1.218)
        prism(rails, [(mid, z0), (mid + 0.028, z0), (mid + 0.028, z1), (mid, z1)], side_place, sx * 1.2, sx * 1.232)
        prism(rails, [(y0, z0 + 0.2), (y1, z0 + 0.2), (y1, z0 + 0.216), (y0, z0 + 0.216)], side_place, sx * 1.185, sx * 1.2)
surface = lambda x, z, d: (x, front_y(x, z) + d, z)


def dense(r, rad):
    """Rounded rectangle with extra points, so it can follow a curved panel."""
    q = round_rect(*r, rad)
    return [(a[0] + (b[0] - a[0]) * k / 14, a[1] + (b[1] - a[1]) * k / 14)
            for a, b in zip(q, q[1:] + q[:1]) for k in range(14 if math.dist(a, b) > 0.1 else 1)]


ring(bm, dense(grow(WIND, -0.045), 0.1), dense(grow(WIND, 0.05), 0.15), surface, -0.05, 0.016)
rear_place = lambda x, z, d: (x, REAR_Y - 0.32 * max(0, 1 - (abs(x) / W) ** 6) ** (1 / 6) - d, z)
ring(bm, dense(grow(REARW, -0.03), 0.1), dense(grow(REARW, 0.03), 0.14), rear_place, -0.05, 0.016)
ring(bm, round_rect(*grow(DOOR, -0.02), 0.04), round_rect(*grow(DOOR, 0.02), 0.07), side_place, 1.18, 1.262)
bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
finish(bm, "gaskets", "matte", BLACK, 40)
bmesh.ops.recalc_face_normals(rails, faces=rails.faces)
finish(rails, "rails", "chrome", smooth=0)


def patch(bm, r, place, nx=24, nz=8):
    g = [[bm.verts.new(place(lerp(r[0], r[1], i / nx), lerp(r[2], r[3], j / nz), -0.02)) for i in range(nx + 1)] for j in range(nz + 1)]
    for j in range(nz):
        for i in range(nx):
            bm.faces.new((g[j][i], g[j][i + 1], g[j + 1][i + 1], g[j + 1][i]))


patch(glass, WIND, surface)
patch(glass, REARW, rear_place, 8, 2)
bmesh.ops.recalc_face_normals(glass, faces=glass.faces)
finish(glass, "glass", "glass", smooth=30)
tube("wiper1", "matte", BLACK, [(-0.15, front_y(-0.15, 1.6) + 0.04, 1.6), (-0.78, front_y(-0.78, 1.78) + 0.04, 1.78)], 0.014, 6)
tube("wiper2", "matte", BLACK, [(0.75, front_y(0.75, 1.6) + 0.04, 1.6), (0.1, front_y(0.1, 1.78) + 0.04, 1.78)], 0.014, 6)
box("visor", "matte", DARK, (0, 5.52, 2.62), (2.0, 0.03, 0.16), 0.01)

# ---------- destination board, plate ----------
def panel(name, mat, px, center, w, h, back=False):
    bm = bmesh.new()
    s = -1 if back else 1
    vs = [bm.verts.new((center[0] - s * a * w / 2, center[1], center[2] + b * h / 2)) for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
    bm.faces.new(vs)
    bm.normal_update()
    if bm.faces[:][0].normal.y * s < 0:
        bmesh.ops.reverse_faces(bm, faces=bm.faces)
    x0, y0, x1, y1 = px
    def uv(f, co):
        a = 0.5 - s * (co.x - center[0]) / w
        return ((x0 + (x1 - x0) * a) / 2048, va(y1 + (y0 - y1) * ((co.z - center[2]) / h + 0.5)))
    return finish(bm, name, mat, smooth=0, uv=uv)


box("board_case", "matte", BLACK, (0, 5.63, 2.875), (1.56, 0.3, 0.25), 0.045, segs=3)
panel("board", "glow", (1000, 960, 1600, 1070), (0, 5.785, 2.875), 1.12, 0.19)
box("plate_case", "matte", BLACK, (0, 6.075, 0.52), (0.44, 0.03, 0.16), 0.008)
panel("plate", "matte", (1000, 1100, 1300, 1200), (0, 6.093, 0.52), 0.4, 0.125)

# ---------- front: grille, lamps, bumpers, mirrors ----------
for k in range(5):
    z = 0.86 + k * 0.062
    pts = [(x, front_y(x, z) + 0.022, z) for x in [lerp(-0.5, 0.5, i / 8) for i in range(9)]]
    tube(f"slat{k}", "chrome", None, pts, 0.017, 6)
bm = bmesh.new()
ring(bm, dense((-0.5, 0.5, 0.84, 1.13), 0.05), dense((-0.56, 0.56, 0.79, 1.18), 0.09), surface, -0.02, 0.035)
bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
finish(bm, "grille_frame", "chrome", smooth=40)
bm = bmesh.new()
patch(bm, (-0.52, 0.52, 0.82, 1.15), lambda x, z, d: surface(x, z, 0.006), 10, 1)
bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
finish(bm, "grille_back", "matte", BLACK)
for s in (-1, 1):
    bm = bmesh.new()
    a, b = sorted((s * 0.62, s * 1.13))
    o = dense((a, b, 0.84, 1.12), 0.1)
    vs = [bm.verts.new(surface(x, z, 0.012)) for x, z in o]
    bm.faces.new(vs)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    finish(bm, "lamp_bed", "matte", BLACK)
    bm = bmesh.new()
    ring(bm, o, dense((a - 0.022, b + 0.022, 0.818, 1.142), 0.12), surface, -0.02, 0.03)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    finish(bm, "lamp_rim", "chrome", smooth=40)
    for x, r, mat, col in ((0.745, 0.098, "lamp", None), (0.94, 0.082, "lamp", None), (1.075, 0.045, "glow", AMBER)):
        y = front_y(s * x, 0.98)
        turn = math.atan2(front_y(s * (x + 0.02), 0.98) - front_y(s * (x - 0.02), 0.98), 0.04 * s)
        for nm, prof, m, c in (
            ("lens", [(0.0, r * 0.42), (r * 0.45, r * 0.36), (r * 0.8, r * 0.18), (r, 0)], mat, col),
            ("bezel", [(r, -0.03), (r, 0.018), (r * 1.13, 0.012), (r * 1.13, -0.03)], "chrome", None)):
            ob = lathe(nm, m, c, prof, segs=24)
            ob.data.transform(Matrix.Translation((s * x, y + 0.014, 0.98)) @ Matrix.Rotation(turn, 4, "Z") @ Matrix.Rotation(math.pi / 2, 4, "Z"))

for sign, base, col in ((1, lambda x, z: front_y(x, 0.55), DARK), (-1, lambda x, z: rear_place(x, z, 0)[1], DARK)):
    bm = bmesh.new()  # bumper: swept rounded bar wrapping the corners
    prof = [(0.0, 0.3), (0.09, 0.31), (0.115, 0.36), (0.12, 0.5), (0.1, 0.6), (0.06, 0.64), (-0.06, 0.64), (-0.06, 0.3)]
    xs = [W * 1.0 * math.sin(math.pi / 2 * k / 14) * 0.998 for k in range(-14, 15)]
    rows = []
    for x in xs:
        side = (abs(x) / W) ** 8
        rows.append([bm.verts.new((x + math.copysign(d * side * 0.7, x), base(x, z) + sign * d * (1 - 0.3 * side), z)) for d, z in prof])
    for q, t in zip(rows, rows[1:]):
        for k in range(len(prof)):
            bm.faces.new((q[k], q[(k + 1) % len(prof)], t[(k + 1) % len(prof)], t[k]))
    bm.faces.new(rows[0]); bm.faces.new(rows[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    finish(bm, "bumper", "matte", col, 38)
for s in (-1, 1):
    y = front_y(s * 0.86, 0.47) + 0.12
    ob = lathe("fog", "lamp", None, [(0, 0.03), (0.04, 0.026), (0.062, 0)], segs=16)
    ob.data.transform(Matrix.Translation((s * 0.86, y, 0.47)) @ Matrix.Rotation(math.pi / 2, 4, "Z"))
    # Mirror on a bent arm
    tube("arm", "matte", BLACK, [(s * 1.1, 5.62, 2.7), (s * 1.3, 5.86, 2.72), (s * 1.47, 5.98, 2.6), (s * 1.48, 5.99, 2.4)], 0.02)
    box("mirror", "matte", BLACK, (s * 1.48, 5.98, 2.2), (0.21, 0.09, 0.42), 0.035, segs=3)
    box("mirror_face", "chrome", None, (s * 1.48, 5.932, 2.2), (0.17, 0.006, 0.36))
    # Rear lamps
    for z, c in ((1.32, AMBER), (1.13, TAIL), (0.94, TAIL)):
        ob = lathe("tail", "glow", c, [(0, 0.03), (0.06, 0.026), (0.08, 0)], segs=20)
        ob.data.transform(Matrix.Translation((s * 0.98, rear_place(0.98, z, 0.004)[1], z)) @ Matrix.Rotation(-math.pi / 2, 4, "Z"))
    for x in (0.95, 0.35):
        box("marker", "glow", AMBER, (s * x, 5.62 if x > 0.5 else 5.58, 2.99 if x > 0.5 else 3.04), (0.1, 0.06, 0.035), 0.01)
    for y in (4.1, 1.6, -0.6, -4.2):
        box("side_marker", "glow", AMBER, (s * 1.255, y, 1.09), (0.02, 0.09, 0.035), 0.006)
    box("rub", "matte", BLACK, (s * 1.256, -0.02, 1.03), (0.025, 8.6, 0.035), 0.01)

# ---------- wheels: one front, one twin rear, origins on the axle ----------
for i, ay in enumerate(AXLES):  # dark wheel wells and arch lips
    for s in (-1, 1):
        lip = [(s * 1.262, ay + 0.625 * math.cos(t), WHEEL_R + 0.625 * math.sin(t)) for t in [lerp(-0.12, math.pi + 0.12, k / 20) for k in range(21)]]
        tube("lip", "matte", BLACK, lip, 0.022, 6)
        well = bmesh.new()
        arc = [(ay + 0.63 * math.cos(t), WHEEL_R + 0.63 * math.sin(t)) for t in [math.pi * k / 16 for k in range(17)]]
        A = [well.verts.new((s * 1.22, a, b)) for a, b in arc]
        B = [well.verts.new((s * 0.7, a, b)) for a, b in arc]
        for q in range(16):
            well.faces.new((A[q], A[q + 1], B[q + 1], B[q]))
        well.faces.new(B)
        finish(well, "well", "matte", BLACK)
    box("flap", "matte", BLACK, (-1.0, ay - 0.68, 0.42), (0.36, 0.02, 0.42))
    box("flap", "matte", BLACK, (1.0, ay - 0.68, 0.42), (0.36, 0.02, 0.42))
box("chassis", "matte", BLACK, (0, -0.1, 0.5), (1.5, 10.6, 0.3), 0.03)


def tyre(x0, width):
    R, h = WHEEL_R, width / 2
    prof = [(0.27, -h * 0.8), (0.34, -h), (0.43, -h), (0.466, -h * 0.86), (R, -h * 0.7), (R, -h * 0.36), (R - 0.012, -h * 0.33), (R - 0.012, -h * 0.27),
            (R, -h * 0.24), (R, h * 0.24), (R - 0.012, h * 0.27), (R - 0.012, h * 0.33), (R, h * 0.36), (R, h * 0.7), (0.466, h * 0.86), (0.43, h), (0.34, h), (0.27, h * 0.8)]
    return lathe("t", "matte", BLACK, [(r, x + x0) for r, x in prof], segs=40)


def join(obs, name):
    bpy.ops.object.select_all(action="DESELECT")
    for o in obs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = obs[0]
    if len(obs) > 1:
        bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active
    ob.name = ob.data.name = name
    return ob


wheels = []
for name, deep in (("wheel_front", False), ("wheel_rear", True)):  # outer face towards +x
    face = -0.02 if deep else 0.1
    parts = [tyre(0, 0.24)] + ([tyre(-0.27, 0.24)] if deep else [])
    parts.append(lathe("rim", "paint", GREY, [(0.29, -0.1), (0.29, 0.085), (0.272, 0.1), (0.255, 0.085), (0.24, face - 0.03), (0.2, face), (0.12, face), (0.115, face + 0.045)], segs=40))
    parts.append(lathe("hub", "chrome", None, [(0.115, face), (0.108, face + 0.075), (0.08, face + 0.1), (0, face + 0.105)], segs=24))
    for k in range(10):
        t = 2 * math.pi * k / 10
        parts.append(lathe("nut", "chrome", None, [(0.017, face - 0.01), (0.017, face + 0.028), (0, face + 0.034)], (0, 0.158 * math.cos(t), 0.158 * math.sin(t)), 6))
    wheels.append(join(parts, name))

# ---------- cabin ----------
box("floor", "matte", FLOORC, (0, -0.35, FLOOR - 0.03), (2.34, 10.2, 0.06))
box("floor_front", "matte", FLOORC, (-0.35, 5.2, FLOOR - 0.03), (1.6, 1.0, 0.06))
box("aisle", "matte", AISLE, (0.195, 0.0, FLOOR + 0.004), (0.36, 9.0, 0.01))
for k in range(2):
    box("step", "matte", AISLE, (0.72 + k * 0.24, 4.91, FLOOR - 0.2 - k * 0.2), (0.36, 0.86, 0.04))
    box("step_edge", "matte", YELLOW, (0.89 + k * 0.24, 4.91, FLOOR - 0.178 - k * 0.2), (0.03, 0.86, 0.012))
box("dash", "matte", DARK, (0, 5.62, FLOOR + 0.42), (2.1, 0.42, 0.5), 0.08, segs=3)
wheel_c, tilt = Vector((-0.9, 5.36, FLOOR + 0.78)), Matrix.Rotation(math.radians(28), 3, "X")
tube("steering", "matte", BLACK, [wheel_c + tilt @ Vector((0.22 * math.cos(t), 0.22 * math.sin(t), 0)) for t in [2 * math.pi * k / 24 for k in range(25)]], 0.016, 6)
tube("column", "matte", BLACK, [wheel_c, (-0.9, 5.6, FLOOR + 0.4)], 0.03, 6)
for x in (-0.01, 0.4):
    tube("handrail", "chrome", None, [(x, 4.2, 2.72), (x, -4.2, 2.72)], 0.016, 6)
for x, y in ((0.4, 4.35), (-0.01, 4.35), (0.4, -0.4)):
    tube("pole", "chrome", None, [(x, y, FLOOR), (x, y, 2.74)], 0.018, 8)
for k, y in enumerate((4.98 + 0.36, 4.98 - 0.36)):  # folding door leaves, open
    s = 1 if k == 0 else -1
    box("leaf", "paint", RED, (1.1, y - 0.07 * s, 1.58), (0.24, 0.035, 2.1), 0.012)
    box("leaf_glass", "matte", BLACK, (1.1, y - 0.07 * s, 1.95), (0.16, 0.045, 1.0), 0.02)

# ---------- roof vents ----------
for y in (2.6, 0.4):
    box("vent", "paint", WHITE, (0, y, 3.13), (0.62, 0.72, 0.09), 0.035, segs=3)

# ---------- one seat and one passenger, copied to every seat by the page ----------
keep = set(wheels)
bus = join([o for o in scene.objects if o.type == "MESH" and o not in keep], "bus")


def seat():
    lean = Matrix.Rotation(math.radians(-9), 3, "X").transposed()
    parts = [box("cushion", "matte", RED, (0, 0.03, 0.4), (0.375, 0.44, 0.12), 0.045, segs=3),
             box("back", "matte", RED, (0, -0.2, 0.78), (0.365, 0.1, 0.68), 0.045, lean, 3),
             box("cover", "matte", PIPING, (0, -0.26, 1.07), (0.3, 0.125, 0.17), 0.045, lean, 3),
             tube("grip", "chrome", None, [(-0.12, -0.3, 1.13), (-0.12, -0.33, 1.22), (0.12, -0.33, 1.22), (0.12, -0.3, 1.13)], 0.012, 6)]
    for x in (-0.13, 0.13):
        parts.append(tube("leg", "matte", DARK, [(x, 0.12, 0.35), (x, 0.12, 0.0)], 0.018, 6))
        parts.append(tube("leg", "matte", DARK, [(x, -0.14, 0.35), (x, -0.14, 0.0)], 0.018, 6))
    return join(parts, "seat")


def person():
    J = [((0, -0.04, 0.53), 0.115, 0.1), ((0, -0.07, 0.68), 0.1, 0.085), ((0, -0.07, 0.83), 0.125, 0.09), ((0, -0.05, 0.94), 0.05, 0.05), ((0, -0.04, 1.02), 0.045, 0.045)]
    E = [(0, 1), (1, 2), (2, 3), (3, 4)]
    for s in (-1, 1):
        k = len(J)
        J += [((s * 0.145, -0.06, 0.875), 0.052, 0.05), ((s * 0.17, 0.03, 0.68), 0.04, 0.04), ((s * 0.11, 0.24, 0.6), 0.03, 0.03), ((s * 0.09, 0.31, 0.585), 0.032, 0.025),
              ((s * 0.085, 0.06, 0.52), 0.078, 0.07), ((s * 0.1, 0.38, 0.51), 0.056, 0.056), ((s * 0.1, 0.4, 0.1), 0.04, 0.042), ((s * 0.1, 0.52, 0.05), 0.04, 0.03)]
        E += [(2, k), (k, k + 1), (k + 1, k + 2), (k + 2, k + 3), (0, k + 4), (k + 4, k + 5), (k + 5, k + 6), (k + 6, k + 7)]
    me = bpy.data.meshes.new("skin")
    me.from_pydata([j[0] for j in J], E, [])
    ob = bpy.data.objects.new("skin", me)
    scene.collection.objects.link(ob)
    bpy.context.view_layer.objects.active = ob
    ob.modifiers.new("skin", "SKIN")
    for v, j in zip(me.skin_vertices[0].data, J):
        v.radius = (j[1], j[2])
    me.skin_vertices[0].data[0].use_root = True
    sub = ob.modifiers.new("sub", "SUBSURF")
    sub.levels = 1
    for m in list(ob.modifiers):
        bpy.ops.object.modifier_apply(modifier=m.name)
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bpy.data.objects.remove(ob)
    head = bmesh.ops.create_uvsphere(bm, u_segments=16, v_segments=12, radius=1)["verts"]
    bmesh.ops.scale(bm, vec=(0.083, 0.098, 0.115), verts=head)
    bmesh.ops.translate(bm, vec=(0, -0.02, 1.13), verts=head)
    hair = bmesh.ops.create_uvsphere(bm, u_segments=16, v_segments=12, radius=1)["verts"]
    bmesh.ops.scale(bm, vec=(0.092, 0.106, 0.118), verts=hair)
    bmesh.ops.translate(bm, vec=(0, -0.032, 1.145), verts=hair)
    # Trim the cap along two clean planes: a hairline above the face and one round the neck.
    for co, no in (((0, 0.03, 1.165), (0, 0.75, -0.66)), ((0, 0, 1.13), (0, 0.35, -0.94))):
        geom = [g for v in hair if v.is_valid for g in (v, *v.link_edges, *v.link_faces)]
        r = bmesh.ops.bisect_plane(bm, geom=list(set(geom)), plane_co=co, plane_no=no, clear_outer=True)
        hair = list({v for v in hair if v.is_valid} | {g for g in r["geom_cut"] if isinstance(g, bmesh.types.BMVert)})
    hair_faces = {f for v in hair for f in v.link_faces}
    bm.normal_update()
    hair_set = {f for f in bm.faces if f in hair_faces}
    return finish(bm, "person", "matte", smooth=180, uv=lambda f, co: swatch(BLACK if f in hair_set else WHITE))


seat_ob, person_ob = seat(), person()

for o in scene.objects:
    print("MODEL", o.name, "triangles", sum(len(p.vertices) - 2 for p in o.data.polygons), "materials", [m.name for m in o.data.materials])
bpy.ops.object.select_all(action="SELECT")
bpy.ops.export_scene.gltf(filepath=OUT, export_format="GLB", use_selection=True, export_apply=True, export_yup=True,
                          export_image_format="WEBP", export_image_quality=82, export_animations=False)

if PREVIEW:
    for s in (-1, 1):
        for w, ay in zip(wheels, AXLES):
            c = bpy.data.objects.new("w", w.data)
            c.matrix_world = Matrix.Translation((s * 1.08, ay, WHEEL_R)) @ Matrix.Rotation(0 if s > 0 else math.pi, 4, "Z")
            scene.collection.objects.link(c)
    colors = [0.0]
    for y in ROWS:
        for x in (-0.98, -0.595, -0.205, 0.595, 0.98):
            for src in (seat_ob, person_ob):
                c = bpy.data.objects.new("s", src.data)
                c.location = (x, y, FLOOR)
                scene.collection.objects.link(c)
    for o in (*wheels, seat_ob, person_ob):
        o.hide_render = True
    bpy.ops.mesh.primitive_plane_add(size=200)
    g = bpy.data.materials.new("road"); g.use_nodes = True
    g.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.12, 0.13, 0.14, 1)
    bpy.context.object.data.materials.append(g)
    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
    sun.data.energy, sun.rotation_euler = 4, (math.radians(50), 0, math.radians(60))
    scene.collection.objects.link(sun)
    world = bpy.data.worlds.new("w"); scene.world = world; world.use_nodes = True
    world.node_tree.nodes["Background"].inputs[0].default_value = (0.55, 0.75, 1, 1)
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    cam.data.sensor_fit, cam.data.angle = "VERTICAL", math.radians(30)
    cam.location = (12.2, 13.6, 3.2)
    cam.rotation_euler = (Vector((0.4, 0.2, 1.7)) - cam.location).to_track_quat("-Z", "Y").to_euler()
    scene.collection.objects.link(cam)
    scene.camera = cam
    scene.render.engine = "BLENDER_EEVEE"
    scene.view_settings.view_transform = "Standard"
    scene.render.resolution_x, scene.render.resolution_y = 1500, 800
    scene.render.filepath = PREVIEW
    bpy.ops.render.render(write_still=True)
