# 物品圖的工具：材質、基本形狀、打光、鏡頭（Blender 的 bpy，Cycles 光線追蹤）。單位公分，z 往上，正面朝 -y
import bpy, bmesh, json, math, os, random
import numpy as np
from mathutils import Vector, Matrix, noise

HERE = os.path.dirname(os.path.abspath(__file__))
TEX = os.path.join(HERE, '..', '..', 'assets', 'fps')
FONT = '/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc'
D2R = math.pi / 180


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene
    s.render.engine = 'CYCLES'
    s.cycles.device = "CPU"
    s.cycles.use_denoising = True
    s.cycles.max_bounces = 8
    s.cycles.transmission_bounces = 8
    s.render.film_transparent = True
    s.render.image_settings.file_format = 'PNG'
    s.render.image_settings.color_mode = 'RGBA'
    s.view_settings.view_transform = 'AgX'
    s.view_settings.look = 'AgX - Medium High Contrast'


def studio(hdr, strength=0.75):
    # 攝影棚的光：環境圖＋左上的大燈＋右後方的輪廓光（深色的槍在深色格子上才看得出邊）
    s = bpy.context.scene
    w = bpy.data.worlds.new('w')
    s.world = w
    w.use_nodes = True
    n = w.node_tree
    env = n.nodes.new('ShaderNodeTexEnvironment')
    env.image = bpy.data.images.load(hdr)
    m = n.nodes.new('ShaderNodeMapping')
    c = n.nodes.new('ShaderNodeTexCoord')
    m.inputs['Rotation'].default_value[2] = 1.2
    n.links.new(c.outputs['Generated'], m.inputs[0])
    n.links.new(m.outputs[0], env.inputs[0])
    n.links.new(env.outputs[0], n.nodes['Background'].inputs[0])
    n.nodes['Background'].inputs[1].default_value = strength

    def area(at, size, power, col=(1, 1, 1)):
        d = bpy.data.lights.new('a', 'AREA')
        d.size = size
        d.energy = power
        d.color = col
        o = bpy.data.objects.new('a', d)
        o.location = at
        o.rotation_euler = (-Vector(at)).to_track_quat('-Z', 'Y').to_euler()
        s.collection.objects.link(o)
    area((-1.6, -1.8, 2.4), 1.4, 95, (1, 0.96, 0.9))
    area((2.2, 1.2, 1.3), 1.0, 85, (0.85, 0.93, 1))
    area((-2.0, 1.6, 0.4), 1.0, 45, (0.85, 0.93, 1))
    area((0.6, -2.6, -0.6), 1.6, 14)


# ---------- 材質 ----------
_mats = {}


def mat(col=(0.5, 0.5, 0.5), rough=0.5, metal=0.0, grain=0.0, gs=3.0, dirt=0.25, ds=0.5, tex=None, ts=0.1, glass=0, sss=0, glow=0, coat=0, img=None, clip=False):
    # grain：表面起伏（gs：密度）；dirt：髒、磨損的深淺（ds：密度）；tex：assets/fps 的照片材質（ts：一公分幾張）
    key = repr((col, rough, metal, grain, gs, dirt, ds, tex, ts, glass, sss, glow, coat, img, clip))
    if key in _mats and _mats[key].name in bpy.data.materials:
        return _mats[key]
    m = bpy.data.materials.new('m')
    m.use_nodes = True
    t = m.node_tree
    N, L = t.nodes, t.links
    b = N['Principled BSDF']
    b.inputs['Metallic'].default_value = metal
    b.inputs['Transmission Weight'].default_value = glass
    b.inputs['Coat Weight'].default_value = coat
    b.inputs['Coat Roughness'].default_value = 0.08
    if sss:
        b.inputs['Subsurface Weight'].default_value = sss
        b.inputs['Subsurface Radius'].default_value = (1, 0.8, 0.5)
        b.inputs['Subsurface Scale'].default_value = 0.4
    if glow:
        b.inputs['Emission Color'].default_value = (*col[:3], 1)
        b.inputs['Emission Strength'].default_value = glow
    co = N.new('ShaderNodeTexCoord')
    noise_ = N.new('ShaderNodeTexNoise')
    noise_.inputs['Scale'].default_value = ds
    noise_.inputs['Detail'].default_value = 8
    noise_.inputs['Roughness'].default_value = 0.65
    L.new(co.outputs['Object'], noise_.inputs['Vector'])
    ramp = N.new('ShaderNodeMapRange')
    ramp.inputs[1].default_value = 0.35
    ramp.inputs[2].default_value = 0.65
    ramp.inputs[3].default_value = 1 - dirt
    ramp.inputs[4].default_value = 1 + dirt * 0.35
    L.new(noise_.outputs[0], ramp.inputs[0])
    mul = N.new('ShaderNodeMix')
    mul.data_type = 'RGBA'
    mul.blend_type = 'MULTIPLY'
    mul.inputs[0].default_value = 1
    base = None
    if tex or img:
        im = N.new('ShaderNodeTexImage')
        im.image = bpy.data.images.load(img or os.path.join(TEX, tex + '_c.webp'), check_existing=True)
        im.image.alpha_mode = 'STRAIGHT' if img else 'CHANNEL_PACKED'
        if tex:
            im.projection = 'BOX'
            im.projection_blend = 0.25
            mp = N.new('ShaderNodeMapping')
            mp.inputs['Scale'].default_value = (ts, ts, ts)
            L.new(co.outputs['Object'], mp.inputs[0])
            L.new(mp.outputs[0], im.inputs[0])
        tint = N.new('ShaderNodeMix')
        tint.data_type = 'RGBA'
        tint.blend_type = 'MULTIPLY'
        tint.inputs[0].default_value = 1
        L.new(im.outputs[0], tint.inputs[6])
        tint.inputs[7].default_value = (*col[:3], 1)
        base = tint.outputs[2]
        if clip:
            L.new(im.outputs[1], b.inputs['Alpha'])
    if base:
        L.new(base, mul.inputs[6])
    else:
        mul.inputs[6].default_value = (*col[:3], 1)
    grey = N.new('ShaderNodeCombineColor')
    for i in range(3):
        L.new(ramp.outputs[0], grey.inputs[i])
    L.new(grey.outputs[0], mul.inputs[7])
    L.new(mul.outputs[2], b.inputs['Base Color'])
    r2 = N.new('ShaderNodeMapRange')
    r2.inputs[1].default_value = 0.3
    r2.inputs[2].default_value = 0.7
    r2.inputs[3].default_value = min(1, rough * (1 + dirt * 0.8) + dirt * 0.06)
    r2.inputs[4].default_value = rough * (1 - dirt * 0.3)
    L.new(noise_.outputs[0], r2.inputs[0])
    L.new(r2.outputs[0], b.inputs['Roughness'])
    if tex or grain:
        h = None
        bp = N.new('ShaderNodeBump')
        bp.inputs['Distance'].default_value = 0.1
        if tex:
            h = im.outputs[0]
            bp.inputs['Strength'].default_value = 0.35
        if grain:
            g = N.new('ShaderNodeTexNoise')
            g.inputs['Scale'].default_value = gs
            g.inputs['Detail'].default_value = 6
            L.new(co.outputs['Object'], g.inputs['Vector'])
            h = g.outputs[0]
            bp.inputs['Strength'].default_value = grain
        L.new(h, bp.inputs['Height'])
        L.new(bp.outputs[0], b.inputs['Normal'])
    _mats[key] = m
    return m


def steel(k=0.55, rough=0.32, **o): return mat((k, k, k * 1.02), rough, 1, dirt=o.pop('dirt', 0.35), **o)
def dark(k=0.06, rough=0.42): return mat((k, k, k * 1.05), rough, 0.85, dirt=0.4, ds=0.8)
def poly(col, rough=0.45, **o): return mat(col, rough, 0, grain=o.pop('grain', 0.12), gs=o.pop('gs', 14), dirt=o.pop('dirt', 0.2), **o)
def cloth(col, tex='cloth', ts=0.09, **o): return mat(col, 0.92, 0, tex=tex, ts=ts, dirt=o.pop('dirt', 0.3), ds=o.pop('ds', 0.25), **o)
def paper(col=(0.8, 0.76, 0.66), **o): return mat(col, 0.85, 0, grain=0.1, gs=5, dirt=o.pop('dirt', 0.2), **o)
BRASS = lambda: mat((0.72, 0.47, 0.17), 0.24, 1, dirt=0.25, ds=1.5)
COPPER = lambda: mat((0.72, 0.33, 0.18), 0.25, 1, dirt=0.25, ds=1.5)
GOLD = lambda r=0.18: mat((0.95, 0.62, 0.18), r, 1, dirt=0.12)
SILVER = lambda r=0.2: mat((0.78, 0.77, 0.74), r, 1, dirt=0.4)
WOOD = lambda c=(0.9, 0.7, 0.5): mat(c, 0.6, tex='plank', ts=0.03)
LEATHER = lambda c=(0.6, 0.4, 0.28): mat(c, 0.55, tex='leather', ts=0.05)


# ---------- 形狀 ----------
def add(me, m, smooth=True, bevel=0, seg=3, sub=0, solid=0):
    o = bpy.data.objects.new('o', me)
    bpy.context.scene.collection.objects.link(o)
    if m:
        me.materials.append(m)
    if solid:
        q = o.modifiers.new('s', 'SOLIDIFY')
        q.thickness = solid
        q.offset = 0
    if bevel:
        q = o.modifiers.new('b', 'BEVEL')
        q.width = bevel
        q.segments = seg
        q.limit_method = 'ANGLE'
        q.angle_limit = 35 * D2R
        q.harden_normals = False
    if sub:
        q = o.modifiers.new('u', 'SUBSURF')
        q.levels = q.render_levels = sub
    if smooth:
        for p in me.polygons:
            p.use_smooth = True
        if bevel or not sub:
            # 只有轉角小的邊才抹平
            me.set_sharp_from_angle(angle=40 * D2R)
    return o


def mesh(v, f):
    me = bpy.data.meshes.new('m')
    me.from_pydata([tuple(p) for p in v], [], f)
    me.validate()
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me)
    bm.free()
    return me


def put(o, at=(0, 0, 0), rot=(0, 0, 0), sc=(1, 1, 1)):
    if isinstance(sc, (int, float)):
        sc = (sc, sc, sc)
    M = Matrix.Translation(at)
    for i, ax in enumerate('XYZ'):
        M = M @ Matrix.Rotation(rot[i] * D2R, 4, ax) if False else M
    R = (Matrix.Rotation(rot[2] * D2R, 4, 'Z') @ Matrix.Rotation(rot[1] * D2R, 4, 'Y') @ Matrix.Rotation(rot[0] * D2R, 4, 'X'))
    o.matrix_world = M @ R @ Matrix.Diagonal((*sc, 1)) @ o.matrix_world
    return o


def move(objs, at=(0, 0, 0), rot=(0, 0, 0), sc=1):
    for o in objs:
        put(o, at, rot, sc)
    return objs


def box(w, d, h, m, bevel=0.1, at=(0, 0, 0), rot=(0, 0, 0), cuts=0, bend=None, puff=0, seg=3, wob=0, seed=0):
    # 中心在原點的圓角方塊。cuts：切細；puff：鼓起來多少；wob：不平整多少；bend(p)：最後把每一點彎到哪裡
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    if cuts:
        bmesh.ops.subdivide_edges(bm, edges=bm.edges[:], cuts=cuts, use_grid_fill=True)
    for v in bm.verts:
        p = v.co * 2
        k = Vector((w / 2, d / 2, h / 2))
        if puff:
            q = [1 + puff * (1 - p[(i + 1) % 3] ** 2) * (1 - p[(i + 2) % 3] ** 2) for i in range(3)]
            p = Vector(p[i] * q[i] for i in range(3))
        p = Vector(p[i] * k[i] for i in range(3))
        if wob:
            p += noise.noise_vector(p * (2.2 / max(w, h)) + Vector((seed * 7.3, 0, 0))) * wob
        v.co = p
    me = bpy.data.meshes.new('b')
    bm.to_mesh(me)
    bm.free()
    M = Matrix.Translation(at) @ (Matrix.Rotation(rot[2] * D2R, 4, 'Z') @ Matrix.Rotation(rot[1] * D2R, 4, 'Y') @ Matrix.Rotation(rot[0] * D2R, 4, 'X'))
    if bend:
        for v in me.vertices:
            v.co = Vector(bend(M @ v.co))
        M = Matrix.Identity(4)
    if puff:
        o = add(me, m, sub=2)
    else:
        o = add(me, m, bevel=bevel, seg=seg)
    o.matrix_world = M
    return o


def lathe(prof, m, n=64, at=(0, 0, 0), rot=(0, 0, 0), sc=1, bevel=0, warp=None, cap=True):
    # prof：[(半徑, 高度), …] 繞 z 轉一圈。warp(p, 角度)：變形；頭尾同一點是環，不用封口；cap=False：開口
    v, f = [], []
    for r, z in prof:
        for i in range(n):
            a = i / n * 2 * math.pi
            p = Vector((r * math.cos(a), r * math.sin(a), z))
            v.append(warp(p, a) if warp else p)
    for j in range(len(prof) - 1):
        for i in range(n):
            f.append((j * n + i, j * n + (i + 1) % n, (j + 1) * n + (i + 1) % n, (j + 1) * n + i))
    cap = cap and prof[0] != prof[-1]
    if cap and prof[0][0] > 1e-6:
        f.append(tuple(range(n))[::-1])
    if cap and prof[-1][0] > 1e-6:
        f.append(tuple((len(prof) - 1) * n + i for i in range(n)))
    me = mesh(v, f)
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bm.to_mesh(me)
    bm.free()
    return put(add(me, m, bevel=bevel), at, rot, sc)


def cyl(r, h, m, bevel=0.05, at=(0, 0, 0), rot=(0, 0, 0), n=48, r2=None):
    return lathe([(r, -h / 2), (r2 if r2 is not None else r, h / 2)], m, n, at, rot, bevel=bevel)


def ball(r, m, at=(0, 0, 0), sc=1, wob=0, ws=1.0, seed=0, rot=(0, 0, 0)):
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=5, radius=r)
    if wob:
        for v in bm.verts:
            v.co += v.co.normalized() * (noise.fractal(v.co * ws + Vector((seed * 5.1, 0, 0)), 0.9, 2.0, 5) * wob)
    me = bpy.data.meshes.new('b')
    bm.to_mesh(me)
    bm.free()
    return put(add(me, m), at, rot, sc)


def ring(R, r, m, at=(0, 0, 0), rot=(0, 0, 0), sc=1, flat=1.0, a0=0, a1=360, n=96):
    # 圓環；flat：截面壓扁多少
    pts = [(R * math.cos(a), R * math.sin(a), 0) for a in [(a0 + (a1 - a0) * i / n) * D2R for i in range(n + 1)]]
    v, f = [], []
    k = 20
    for i in range(n + 1):
        a = (a0 + (a1 - a0) * i / n) * D2R
        for j in range(k):
            b = j / k * 2 * math.pi
            q = R + r * math.cos(b)
            v.append((q * math.cos(a), q * math.sin(a), r * flat * math.sin(b)))
    for i in range(n):
        for j in range(k):
            f.append((i * k + j, (i + 1) * k + j, (i + 1) * k + (j + 1) % k, i * k + (j + 1) % k))
    return put(add(mesh(v, f), m), at, rot, sc)


def wire(pts, r, m, at=(0, 0, 0), rot=(0, 0, 0), flat=None, smooth=True, taper=None):
    # 沿著一條線的管子；flat：(寬, 厚) 做成帶子
    c = bpy.data.curves.new('c', 'CURVE')
    c.dimensions = '3D'
    s = c.splines.new('NURBS' if smooth else 'POLY')
    s.points.add(len(pts) - 1)
    for i, (q, p) in enumerate(zip(s.points, pts)):
        q.co = (*p, 1)
        if taper:
            q.radius = taper(i / (len(pts) - 1))
    if smooth:
        s.use_endpoint_u = True
        s.order_u = 4
    if flat:
        pr = bpy.data.curves.new('p', 'CURVE')
        ps = pr.splines.new('POLY')
        w, t = flat[0] / 2, flat[1] / 2
        P = [(-w, -t * 0.4), (-w * 0.96, -t), (w * 0.96, -t), (w, -t * 0.4), (w, t * 0.4), (w * 0.96, t), (-w * 0.96, t), (-w, t * 0.4)]
        ps.points.add(len(P) - 1)
        for q, p in zip(ps.points, P):
            q.co = (*p, 0, 1)
        ps.use_cyclic_u = True
        po = bpy.data.objects.new('p', pr)
        c.bevel_mode = 'OBJECT'
        c.bevel_object = po
    else:
        c.bevel_depth = r
        c.bevel_resolution = 6
    c.use_fill_caps = True
    c.resolution_u = 12
    c.materials.append(m)
    o = bpy.data.objects.new('w', c)
    bpy.context.scene.collection.objects.link(o)
    return put(o, at, rot)


def poly2(pts, t, m, bevel=0.05, at=(0, 0, 0), rot=(0, 0, 0), holes=()):
    # 平面形狀（x,z）擠出厚度 t（y 方向）
    c = bpy.data.curves.new('c', 'CURVE')
    c.dimensions = '2D'
    for P in [pts, *holes]:
        s = c.splines.new('POLY')
        s.points.add(len(P) - 1)
        for q, p in zip(s.points, P):
            q.co = (p[0], p[1], 0, 1)
        s.use_cyclic_u = True
    c.fill_mode = 'BOTH'
    c.extrude = max(0, t / 2 - bevel)
    c.bevel_depth = bevel
    c.bevel_resolution = 2
    c.materials.append(m)
    o = bpy.data.objects.new('p', c)
    bpy.context.scene.collection.objects.link(o)
    return put(put(o, rot=(90, 0, 0)), at, rot)


def text(s, size, m, at=(0, 0, 0), rot=(90, 0, 0), depth=0.01, bend=None):
    c = bpy.data.curves.new('t', 'FONT')
    c.body = s
    c.size = size
    c.font = bpy.data.fonts.load(FONT, check_existing=True)
    c.align_x = 'CENTER'
    c.align_y = 'CENTER'
    c.extrude = depth
    c.materials.append(m)
    o = bpy.data.objects.new('t', c)
    bpy.context.scene.collection.objects.link(o)
    put(o, at, rot)
    if bend:
        bpy.context.view_layer.update()
        me = bpy.data.meshes.new_from_object(o.evaluated_get(bpy.context.evaluated_depsgraph_get()))
        for v in me.vertices:
            v.co = Vector(bend(o.matrix_world @ v.co))
        bpy.data.objects.remove(o)
        o = bpy.data.objects.new('t', me)
        bpy.context.scene.collection.objects.link(o)
    return o


def cross(s, m, at, rot=(0, 0, 0), t=0.06, bend=None):
    a = box(s, t, s / 3, m, 0.01, at, rot, cuts=4 if bend else 0, bend=bend)
    b = box(s / 3, t, s, m, 0.01, at, rot, cuts=4 if bend else 0, bend=bend)
    return a, b


def wrap(r, z0, z1, img, a0=-180, a1=180, at=(0, 0, 0), rot=(0, 0, 0), rough=0.45, metal=0, coat=0.3, n=64):
    # 圓筒上的標籤：把一張圖包在半徑 r 的筒子上，圖的中間朝 -y
    v, f, uv = [], [], []
    for i in range(n + 1):
        a = (a0 + (a1 - a0) * i / n - 90) * D2R
        for z in (z0, z1):
            v.append((r * math.cos(a), r * math.sin(a), z))
    for i in range(n):
        f.append((i * 2, i * 2 + 2, i * 2 + 3, i * 2 + 1))
    me = bpy.data.meshes.new('l')
    me.from_pydata(v, [], f)
    u = me.uv_layers.new()
    for p in me.polygons:
        i = p.index
        for li, (x, y) in zip(p.loop_indices, [(i / n, 0), ((i + 1) / n, 0), ((i + 1) / n, 1), (i / n, 1)]):
            u.data[li].uv = (x, y)
    return put(add(me, mat((1, 1, 1), rough, metal, img=img, coat=coat, dirt=0.15, clip=True)), at, rot)


def sheet(w, h, img, at=(0, 0, 0), rot=(0, 0, 0), rough=0.5, coat=0, glow=0, metal=0):
    # 平面的圖（站著，朝 -y）
    me = bpy.data.meshes.new('l')
    me.from_pydata([(-w / 2, 0, -h / 2), (w / 2, 0, -h / 2), (w / 2, 0, h / 2), (-w / 2, 0, h / 2)], [], [(0, 1, 2, 3)])
    u = me.uv_layers.new()
    for li, q in zip(range(4), [(0, 0), (1, 0), (1, 1), (0, 1)]):
        u.data[li].uv = q
    m = mat((1, 1, 1), rough, metal, img=img, coat=coat, dirt=0.12, clip=True)
    if glow:
        n = m.node_tree
        im = next(q for q in n.nodes if q.type == 'TEX_IMAGE')
        n.links.new(im.outputs[0], n.nodes['Principled BSDF'].inputs['Emission Color'])
        n.nodes['Principled BSDF'].inputs['Emission Strength'].default_value = glow
    return put(add(me, m), at, rot)


# 遊戲裡的模型（export.mjs 匯出的）
def game(folder, id_):
    head = json.load(open(f'{folder}/{id_}.json'))
    data = np.fromfile(f'{folder}/{id_}.bin', dtype=np.float32).reshape(-1, 11)
    out, at = [], 0
    for name, n in head:
        d = data[at:at + n].astype(np.float64)
        at += n
        v = np.stack([d[:, 0], d[:, 2], d[:, 1]], 1) * 100  # 遊戲是左手座標，槍口變成朝 +y
        nn = np.stack([d[:, 3], d[:, 5], d[:, 4]], 1)
        T3 = v.reshape(-1, 3, 3)
        back = (np.cross(T3[:, 1] - T3[:, 0], T3[:, 2] - T3[:, 0]) * nn.reshape(-1, 3, 3).sum(1)).sum(1) < 0  # 有的面繞反了
        for a in (v, nn, d):
            q = a.reshape(-1, 3, a.shape[1])
            q[back] = q[back][:, [0, 2, 1]]
        me = bpy.data.meshes.new(name)
        me.from_pydata(v.tolist(), [], np.arange(n).reshape(-1, 3).tolist())
        u = me.uv_layers.new()
        uv = d[:, 6:8].copy()
        uv[:, 1] = 1 - uv[:, 1]
        u.data.foreach_set('uv', uv.ravel())
        c = me.color_attributes.new('col', 'FLOAT_COLOR', 'CORNER')
        c.data.foreach_set('color', np.concatenate([d[:, 8:11], np.ones((n, 1))], 1).ravel())
        for p in me.polygons:
            p.use_smooth = True
        me.normals_split_custom_set(nn.tolist())
        m = bpy.data.materials.new(name)
        m.use_nodes = True
        T = m.node_tree
        N, L = T.nodes, T.links
        b = N['Principled BSDF']
        im = N.new('ShaderNodeTexImage')
        im.image = bpy.data.images.load(os.path.join(TEX, name + '_c.webp'), check_existing=True)
        im.image.alpha_mode = 'CHANNEL_PACKED'
        nm = N.new('ShaderNodeTexImage')
        nm.image = bpy.data.images.load(os.path.join(TEX, name + '_n.jpg'), check_existing=True)
        nm.image.colorspace_settings.name = 'Non-Color'
        vc = N.new('ShaderNodeVertexColor')
        vc.layer_name = 'col'
        mul = N.new('ShaderNodeMix')
        mul.data_type = 'RGBA'
        mul.blend_type = 'MULTIPLY'
        mul.inputs[0].default_value = 1
        mul.clamp_result = False
        L.new(im.outputs[0], mul.inputs[6])
        L.new(vc.outputs[0], mul.inputs[7])
        L.new(mul.outputs[2], b.inputs['Base Color'])
        met = N.new('ShaderNodeMapRange')
        met.inputs[1].default_value = 0.5
        L.new(im.outputs[1], met.inputs[0])
        L.new(met.outputs[0], b.inputs['Metallic'])
        sp = N.new('ShaderNodeSeparateColor')
        L.new(nm.outputs[0], sp.inputs[0])
        L.new(sp.outputs[2], b.inputs['Roughness'])
        cb = N.new('ShaderNodeCombineColor')
        L.new(sp.outputs[0], cb.inputs[0])
        L.new(sp.outputs[1], cb.inputs[1])
        cb.inputs[2].default_value = 1
        nn_ = N.new('ShaderNodeNormalMap')
        nn_.inputs['Strength'].default_value = 0.7
        L.new(cb.outputs[0], nn_.inputs['Color'])
        L.new(nn_.outputs[0], b.inputs['Normal'])
        o = bpy.data.objects.new(name, me)
        me.materials.append(m)
        bpy.context.scene.collection.objects.link(o)
        out.append(o)
    return out


# Poly Haven 的模型（CC0）
def haven(folder, name, keep=None):
    old = set(bpy.data.objects)
    f = next(p for p in os.listdir(f'{folder}/{name}') if p.endswith('.gltf'))
    bpy.ops.import_scene.gltf(filepath=f'{folder}/{name}/{f}')
    new = [o for o in bpy.data.objects if o not in old]
    bpy.context.view_layer.update()
    for o in new:
        if keep and o.type == 'MESH' and not keep(o.name):
            bpy.data.objects.remove(o)
    new = [o for o in bpy.data.objects if o not in old and o.type == 'MESH']
    for o in new:
        M = o.matrix_world.copy()
        o.parent = None
        o.matrix_world = Matrix.Scale(100, 4) @ M
    return new


# ---------- 拍照 ----------
def shoot(path, w, h, az=28, el=24, roll=0, pad=0.06, spp=64, lens=95):
    # 從右前方上面看（az：繞多少、el：多高），roll：畫面轉多少。自動縮放到剛好放滿
    s = bpy.context.scene
    bpy.context.view_layer.update()
    dg = bpy.context.evaluated_depsgraph_get()
    P = []
    for o in s.objects:
        if o.type in ('MESH', 'CURVE', 'FONT'):
            e = o.evaluated_get(dg)
            me = e.to_mesh()
            if me and len(me.vertices):
                a = np.empty(len(me.vertices) * 3, dtype=np.float32)
                me.vertices.foreach_get('co', a)
                M = np.array(o.matrix_world)
                P.append(a.reshape(-1, 3) @ M[:3, :3].T + M[:3, 3])
            e.to_mesh_clear()
    P = np.concatenate(P)
    c = (P.min(0) + P.max(0)) / 2
    k = 1 / (P.max(0) - P.min(0)).max()
    top = bpy.data.objects.new('top', None)
    s.collection.objects.link(top)
    top.matrix_world = Matrix.Scale(k, 4) @ Matrix.Translation(-Vector(c))
    for o in list(s.objects):
        if o.type in ('MESH', 'CURVE', 'FONT') and o.parent is None:
            M = o.matrix_world.copy()
            o.parent = top
            o.matrix_parent_inverse = Matrix.Identity(4)
            o.matrix_basis = M
    P = (P - c) * k
    a, e = az * D2R, el * D2R
    f = Vector((-math.sin(a) * math.cos(e), math.cos(a) * math.cos(e), -math.sin(e)))
    q = f.to_track_quat('-Z', 'Y').to_matrix() @ Matrix.Rotation(-roll * D2R, 3, 'Z')
    R = np.array(q)
    cam = bpy.data.cameras.new('c')
    cam.lens = lens
    cam.sensor_width = 36
    co = bpy.data.objects.new('c', cam)
    s.collection.objects.link(co)
    s.camera = co
    dist = 6.0
    Q = P @ R  # 鏡頭座標
    # 透視：先放遠，再用焦距、偏移對準
    z = dist - Q[:, 2]
    u, v = Q[:, 0] / z, Q[:, 1] / z
    cu, cv = (u.min() + u.max()) / 2, (v.min() + v.max()) / 2
    su, sv = u.max() - u.min(), v.max() - v.min()
    half = max(su, sv * w / h) / (1 - 2 * pad)
    cam.sensor_fit = 'HORIZONTAL'
    cam.lens = 36 / half
    big = max(w, h) / w
    cam.shift_x = cu / half
    cam.shift_y = cv / half
    co.matrix_world = Matrix.Translation(-f * dist) @ q.to_4x4()
    s.render.resolution_x, s.render.resolution_y = w, h
    s.cycles.samples = spp
    s.render.filepath = path
    bpy.ops.render.render(write_still=True)
