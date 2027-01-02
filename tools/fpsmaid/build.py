# 安全屋的女僕吳小刻：把 demo/fps/maid/source 的 MMD 模型變成遊戲用的 assets/fps/maid.json、maid_c.webp
#   python -I tools/fpsmaid/build.py [輸出資料夾]      要有 numpy、Pillow、bpy（Blender 的 Python 版）
# 減面、減骨頭、貼圖縮小合成一張、手指彎一點。裙子和頭髮不用原本的幾百根骨頭，換成自己的幾條鏈子：
# 同一個地方的每一層布照同一個公式動，擺動的時候才不會一層穿過一層
# 模型 SheepyLord（CC BY-NC 4.0）、角色設計 ZipZipPipe（CC BY-NC-SA 4.0）：不能商用，見 assets/CREDITS.md
import base64
import io
import json
import math
import os
import re
import struct
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, '..', '..')
sys.path.insert(0, HERE)
import bpy  # 一定要在 bmesh 前面
import bmesh
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from mathutils.kdtree import KDTree
from PIL import Image, ImageDraw
import pmx

SRC = os.path.join(ROOT, 'demo', 'fps', 'maid', 'source')
OUT = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, 'assets', 'fps')
SCALE = 0.08  # 1 單位 = 8 公分，整個人 1.67 公尺
FACES = 31000  # 一共幾個三角形。少於 3 萬的話裙子的內裡會從外面穿出來
# 每種材質分到多少（臉、眉毛不減，表情要對得上）：下装和它的內裡最多
SHARE = {2: 2.6, 3: 2.6, 4: 0.8, 5: 0.75, 6: 0.9, 7: 0.6, 8: 0.25, 9: 0.35, 10: 0.7}
# 貼圖放在大圖的哪裡：[x, y, 多大]
SIZE = 2048
SPOT = {'上衣': (0, 0, 1024), '下装': (1024, 0, 1024), 'face': (0, 1024, 1024), '前发': (1024, 1024, 512), '头饰': (1536, 1024, 512), '鞋子': (1024, 1536, 512), '后发': (1536, 1536, 256), '身体': (1792, 1536, 256)}
# 留下來的表情：[遊戲裡的名字, 模型裡的名字]
MORPHS = [('blink', 'まばたき'), ('smile', '笑い'), ('stare', 'じと目'), ('a', 'あ'), ('o', 'お'), ('smirk', 'にやり'), ('sad', '困る'), ('glad', 'にこり'), ('mad', '怒り'), ('wow', 'びっくり')]
# 身體的骨頭：[名字, 上一層, 模型裡的哪一根]
BODY = [('root', None, 'センター'), ('hips', 'root', '腰'), ('spine', 'hips', '上半身'), ('chest', 'spine', '上半身2'), ('neck', 'chest', '首'), ('head', 'neck', '頭'), ('eyeL', 'head', '左目'), ('eyeR', 'head', '右目')]
for s, j in (('L', '左'), ('R', '右')):
    BODY += [(f'shoulder{s}', 'chest', f'{j}肩'), (f'arm{s}', f'shoulder{s}', f'{j}腕'), (f'elbow{s}', f'arm{s}', f'{j}ひじ'), (f'hand{s}', f'elbow{s}', f'{j}手首'),
             (f'thigh{s}', 'hips', f'{j}足D'), (f'knee{s}', f'thigh{s}', f'{j}ひざD'), (f'foot{s}', f'knee{s}', f'{j}足首D')]
# 布和頭髮的鏈子（高度是模型的單位）：裙子分 10 個方向、兩節；後面的頭髮分 4 條、三節；兩邊的長髮各一條、三節
SKIRT = dict(n=10, top=[12.6, 7.2], end=1.9)
BACK = dict(x=[-2.1, -0.7, 0.7, 2.1], top=[17.4, 14.6, 11.8], end=9.0)
SIDE = dict(top=[17.6, 15.5, 13.4], end=11.7)
CLOTH = {'skirt': r'qun|QUNhua', 'back': r'.*後髪', 'side': r'cefa_'}

M = pmx.load(os.path.join(SRC, 'Claude.pmx'))
P, N, U, F, B = M['P'], M['N'], M['U'], M['F'], M['bones']
mat = np.concatenate([np.full(m[2], i) for i, m in enumerate(M['mats'])])
of = {}
for i, b in enumerate(B):
    of.setdefault(b[0], i)
pos = np.array([b[1] for b in B])
par = [b[2] for b in B]


# ---------- 手指彎一點（直直的像木頭人），直接改在模型上 ----------
def turn(a):  # 繞 z 軸
    c, s = math.cos(a), math.sin(a)
    return np.array([[c, -s, 0], [s, c, 0], [0, 0, 1]])


def relax():
    R = {}
    for j, sg in (('左', -1), ('右', 1)):
        for k, f in enumerate(('人指', '中指', '薬指', '小指')):
            for n, a in (('１', 14 + k * 4), ('２', 20 + k * 3), ('３', 12)):
                R[of[f'{j}{f}{n}']] = turn(sg * math.radians(a))
    T = [None] * len(B)

    def go(i):
        if T[i] is None:
            A, t = go(par[i]) if par[i] >= 0 else (np.eye(3), np.zeros(3))
            if i in R:
                A2 = A @ R[i]
                t, A = A @ pos[i] + t - A2 @ pos[i], A2
            T[i] = (A, t)
        return T[i]

    for i in range(len(B)):
        go(i)
    A, t = np.array([q[0] for q in T]), np.array([q[1] for q in T])
    w = M['BW'] / M['BW'].sum(1, keepdims=True)
    p, n = np.zeros_like(P), np.zeros_like(N)
    for k in range(4):
        i = M['BI'][:, k]
        p += w[:, k:k + 1] * (np.einsum('nij,nj->ni', A[i], P) + t[i])
        n += w[:, k:k + 1] * np.einsum('nij,nj->ni', A[i], N)
    return p, n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)


P, N = relax()

# ---------- 骨頭 ----------
names = [b[0] for b in BODY]
bones = [(n, names.index(p) if p else -1, pos[of[j]]) for n, p, j in BODY]
keep = {of[j]: i for i, (_, _, j) in enumerate(BODY)}
keep[of['下半身']] = names.index('hips')
chains = []  # [種類, 第一根是第幾根, 幾節, 最後一節的尾巴在哪裡]


def chain(kind, parent, pts):
    chains.append([kind, len(bones), len(pts) - 1, np.array(pts[-1])])
    for k, p in enumerate(pts[:-1]):
        bones.append((f'{kind}{len(chains)}_{k}', parent if k == 0 else len(bones) - 1, np.array(p)))


group = {}
for k, pat in CLOTH.items():
    for i, b in enumerate(B):
        if re.match(pat, b[0]):
            group[i] = k


def share(kind):
    ok = np.array([group.get(i) == kind for i in range(len(B))])
    return (M['BW'] * ok[M['BI']]).sum(1) / M['BW'].sum(1)


cloth = {k: share(k) for k in CLOTH}
# 裙子在每個高度有多寬（前後左右差不多，當成圓的）
skirtC = pos[of['腰']][[0, 2]]


def reach(a, y):
    w = (cloth['skirt'] > 0.5) & (abs(P[:, 1] - y) < 0.8)
    d = P[w][:, [0, 2]] - skirtC
    near = (d @ [math.cos(a), math.sin(a)]) > np.linalg.norm(d, axis=1) * 0.9
    return np.percentile(np.linalg.norm(d[near], axis=1), 80)


heights = SKIRT['top'] + [SKIRT['end']]
for k in range(SKIRT['n']):
    a = 2 * math.pi * k / SKIRT['n']
    chain('skirt', names.index('hips'), [[skirtC[0] + math.cos(a) * reach(a, y), y, skirtC[1] + math.sin(a) * reach(a, y)] for y in heights])


def middle(kind, x, y, lo=None):
    w = (cloth[kind] > 0.5) & (abs(P[:, 1] - y) < 0.9)
    w &= abs(P[:, 0] - x) <= max(1.1, np.sort(abs(P[w][:, 0] - x))[50])  # 這一段頭髮比較窄的時候：拿最近的
    return [x if lo is None else float(P[w][:, 0].mean()), y, float(P[w][:, 2].mean())]


for x in BACK['x']:
    chain('back', names.index('head'), [middle('back', x, y) for y in BACK['top'] + [BACK['end']]])
for x in (1.0, -1.0):
    chain('side', names.index('head'), [middle('side', x, y, 1) for y in SIDE['top'] + [SIDE['end']]])

W = np.zeros((len(P), len(bones)))
for i in range(len(B)):  # 身體：併到上一層留下來的骨頭
    if i in group:
        continue
    j = i
    while j >= 0 and j not in keep:
        j = par[j]
    t = keep[j] if j >= 0 else 0
    for k in range(4):
        q = M['BI'][:, k] == i
        W[q, t] += M['BW'][q, k]


def along(y, tops):  # 這個高度歸哪幾節：-1 是還沒開始（跟著身體）
    u = np.zeros((len(y), len(tops) + 1))
    at = np.clip((tops[0] - y) / (tops[0] - tops[1]) + 0.3, 0, len(tops))
    lo = np.floor(np.minimum(at, len(tops) - 1e-6)).astype(int)
    f = at - lo
    u[np.arange(len(y)), lo] = 1 - f
    u[np.arange(len(y)), np.minimum(lo + 1, len(tops))] += f
    return u


first = {k: [c for c in chains if c[0] == k] for k in CLOTH}


def spread(kind, tops, sect, base):
    s = cloth[kind]
    lev = along(P[:, 1], tops)
    W[:, names.index(base)] += s * lev[:, 0]
    for c, (_, at, _, _) in enumerate(first[kind]):
        for k in range(len(tops)):
            W[:, at + k] += s * lev[:, k + 1] * sect[:, c]


d = P[:, [0, 2]] - skirtC
a = (np.arctan2(d[:, 1], d[:, 0]) / (2 * math.pi) * SKIRT['n']) % SKIRT['n']
sect = np.zeros((len(P), SKIRT['n']))
lo = np.floor(a).astype(int) % SKIRT['n']
sect[np.arange(len(P)), lo] = 1 - (a % 1)
sect[np.arange(len(P)), (lo + 1) % SKIRT['n']] += a % 1
spread('skirt', SKIRT['top'], sect, 'hips')
xs = BACK['x']
at = np.clip((P[:, 0] - xs[0]) / (xs[1] - xs[0]), 0, len(xs) - 1 - 1e-6)
sect = np.zeros((len(P), len(xs)))
sect[np.arange(len(P)), np.floor(at).astype(int)] = 1 - at % 1
sect[np.arange(len(P)), np.floor(at).astype(int) + 1] += at % 1
spread('back', BACK['top'], sect, 'head')
spread('side', SIDE['top'], np.stack([P[:, 0] > 0, P[:, 0] <= 0], 1).astype(float), 'head')
top4 = np.argsort(-W, 1)[:, :4]
w4 = np.take_along_axis(W, top4, 1)
lost = 1 - w4.sum(1) / W.sum(1)
w4 /= w4.sum(1, keepdims=True)

# ---------- 從外面看不到的面拿掉 ----------
bv = BVHTree.FromPolygons([Vector(p) for p in P], [tuple(f) for f in F.tolist()])
rng = np.random.default_rng(1)
rays = []
for _ in range(40):
    a, e = rng.uniform(0, 2 * math.pi), rng.uniform(-0.25, 0.9)
    rays.append(Vector((math.cos(a) * math.cos(e), math.sin(e), math.sin(a) * math.cos(e))))
see = np.zeros(len(F), bool)
for i, c in enumerate(P[F].mean(1)):
    c = Vector(c)
    see[i] = mat[i] < 2 or any(bv.ray_cast(c + v * 0.02, v)[0] is None for v in rays)
touch = np.zeros(len(P), bool)
touch[F[see].ravel()] = True
see |= touch[F].any(1)  # 邊緣多留一圈，動的時候才不會露出洞

# ---------- 減面 ----------
have = {i: int(((mat == i) & see).sum()) for i in range(len(M['mats']))}
left = FACES - have[0] - have[1]
ratio = {i: 1.0 for i in have}
k = left / sum(have[i] * SHARE[i] for i in SHARE)
for _ in range(30):
    for i in SHARE:
        ratio[i] = min(1, SHARE[i] * k)
    k *= left / sum(have[i] * ratio[i] for i in SHARE)
bpy.ops.wm.read_factory_settings(use_empty=True)
verts, index, seen = [], [], {}
used = {}  # 每張貼圖用到的地方（縮小之前把外面補滿，邊緣才不會黑黑的）
face0 = {}  # 臉的原本編號 → 新的編號
for i, (_, tex, _) in enumerate(M['mats']):
    name = os.path.splitext(re.split(r'[\\/]', tex)[-1])[0]
    f = F[(mat == i) & see]
    used.setdefault(name, []).append(U[F[mat == i]])
    sx, sy, sz = SPOT[name]
    place = lambda uv: (sx + np.clip(uv[0], 0, 1) * sz, sy + np.clip(uv[1], 0, 1) * sz)
    assert U[f].min() > -0.01 and U[f].max() < 1.01, name
    if ratio[i] >= 1:
        for a in f.ravel():
            key = (i, int(a))
            if key not in seen:
                seen[key] = len(verts)
                verts.append((P[a], N[a], place(U[a]), a))
                if i < 2:
                    face0[int(a)] = seen[key]
            index.append(seen[key])
        continue
    vs, inv = np.unique(f, return_inverse=True)
    me = bpy.data.meshes.new('m')
    me.from_pydata(P[vs].tolist(), [], inv.reshape(-1, 3).tolist())
    uv = me.uv_layers.new()
    uv.data.foreach_set('uv', U[vs][[l.vertex_index for l in me.loops]].ravel().astype('f'))
    o = bpy.data.objects.new('o', me)
    bpy.context.scene.collection.objects.link(o)
    b = bmesh.new()
    b.from_mesh(me)
    bmesh.ops.remove_doubles(b, verts=b.verts, dist=1e-4)
    b.to_mesh(me)
    b.free()
    bpy.context.view_layer.objects.active = o
    o.select_set(True)
    d = o.modifiers.new('d', 'DECIMATE')
    d.ratio = ratio[i]
    d.use_collapse_triangulate = True
    bpy.ops.object.modifier_apply(modifier='d')
    o.select_set(False)
    # 法線、骨頭的權重：拿原本模型上最近、朝向最像的那一點
    kd = KDTree(len(vs))
    for q, a in enumerate(vs):
        kd.insert(P[a], q)
    kd.balance()
    like = []
    for v in me.vertices:
        near = kd.find_n(v.co, 8)
        far = near[0][2] + 0.03
        like.append(vs[max((q for q in near if q[2] <= far), key=lambda q: N[vs[q[1]]] @ np.array(v.normal))[1]])
    uvs = me.uv_layers[0].data
    for l in me.loops:
        t = uvs[l.index].uv
        key = (i, l.vertex_index, round(t[0] * 4096), round(t[1] * 4096))
        if key not in seen:
            seen[key] = len(verts)
            a = like[l.vertex_index]
            verts.append((np.array(me.vertices[l.vertex_index].co), N[a], place(t), a))
        index.append(seen[key])
tris = len(index) // 3

# 臉的點排最前面：表情只改這一段
isface = set(face0.values())
order = [q for q in range(len(verts)) if q in isface] + [q for q in range(len(verts)) if q not in isface]
new = {q: i for i, q in enumerate(order)}
verts = [verts[q] for q in order]
index = np.array([new[q] for q in index], np.uint16)
faceN = len(isface)
assert len(verts) < 65536


# ---------- 寫出去。遊戲的座標：腳底是 0、臉朝 +z、她的右手在 +x ----------
def game(p):
    return np.array([-p[0], p[1], -p[2]]) * SCALE


pts = np.array([game(v[0]) for v in verts])
lo, hi = pts.min(0), pts.max(0)
lo, hi = lo - 0.03, hi + 0.03  # 表情會動到外面一點點
buf = bytearray()
for p, v in zip(pts, verts):
    n = np.array([-v[1][0], v[1][1], -v[1][2]])
    q = np.round(w4[v[3]] * 255).astype(int)
    q[0] += 255 - q.sum()
    buf += struct.pack('<3H2x3bx2H4B4B', *np.round((p - lo) / (hi - lo) * 65535).astype(int), *np.round(n * 127).astype(int), *[int(round(c / SIZE * 65535)) for c in v[2]], *top4[v[3]].tolist(), *q.tolist())
head = dict(n=len(verts), m=len(index), face=faceN, lo=lo.round(5).tolist(), hi=hi.round(5).tolist(), bones=[[n, p, game(c).round(4).tolist()] for n, p, c in bones], chains=[[*c[:3], game(c[3]).round(4).tolist()] for c in chains], morphs=[])
blob = bytes(buf) + index.tobytes()
blob += b'\0' * (-len(blob) % 4)
step = (hi - lo) / 65535
for name, jp in MORPHS:
    got = [(new[face0[a]], game(d)) for a, d in M['morphs'][jp] if a in face0 and np.linalg.norm(d) > 1e-4]
    data = b''.join(struct.pack('<H3h', i, *np.round(d / step).astype(int)) for i, d in got)
    head['morphs'].append([name, len(blob), len(got)])
    blob += data + b'\0' * (-len(data) % 4)
j = json.dumps(head, ensure_ascii=False, separators=(',', ':')).encode()
j += b' ' * (-len(j) % 4)
raw = struct.pack('<I', len(j)) + j + blob
with open(os.path.join(OUT, 'maid.json'), 'w') as f:
    json.dump({'data': base64.b64encode(raw).decode()}, f)

# ---------- 貼圖：沒用到的地方拿旁邊的顏色補滿，縮小，合成一張 ----------
Image.MAX_IMAGE_PIXELS = None


def blur(a, r):  # 附近 r 點的平均
    for ax in (0, 1):
        n = a.shape[ax]
        c = np.concatenate([np.zeros_like(np.take(a, [0], ax)), np.cumsum(a, ax)], ax)
        q = np.arange(n)
        a = (np.take(c, np.minimum(q + r + 1, n), ax) - np.take(c, np.maximum(q - r, 0), ax)) / (2 * r + 1)
    return a


sheet = Image.new('RGB', (SIZE, SIZE))
for name, (x, y, sz) in SPOT.items():
    im = Image.open(os.path.join(SRC, 'textures', name + '.png')).convert('RGB')
    im = im.resize((sz * 2, sz * 2), Image.LANCZOS)
    m = Image.new('L', im.size, 0)
    dr = ImageDraw.Draw(m)
    for tri in np.concatenate(used[name]):
        dr.polygon([(t[0] * sz * 2, t[1] * sz * 2) for t in tri], fill=255, outline=255)
    k = (np.asarray(m) > 0).astype(float)
    a = np.asarray(im).astype(float) * k[..., None]
    for r in (2, 4, 8, 16, 32, 64, 128, 256, 512, 1024):  # 補到滿：遠看的時候才不會混到黑色
        c, t = blur(a, r), blur(k, r)
        hole = (k == 0) & (t > 1e-4)
        a[hole] = c[hole] / t[hole][:, None]
        k[hole] = 1
    sheet.paste(Image.fromarray(np.clip(a, 0, 255).astype(np.uint8)).resize((sz, sz), Image.LANCZOS), (x, y))
sheet.save(os.path.join(OUT, 'maid_c.webp'), 'WEBP', quality=88, method=6)
print(f'三角形 {tris}、點 {len(verts)}（臉 {faceN}）、骨頭 {len(bones)}（鏈子 {len(chains)}）、第 5 根以後丟掉的權重最多 {lost.max():.2f}')
for f in ('maid.json', 'maid_c.webp'):
    print(f, os.path.getsize(os.path.join(OUT, f)) // 1024, 'KB')
