# 物品圖第三步：照 render.py 的資料畫成「黑色墨線＋平塗顏色」（要 OpenEXR、numpy、scipy、pillow）
# 用法：python ink.py <render.py 的輸出資料夾> <圖片的輸出資料夾> [物品 id…]    PART=0/4 只畫其中四分之一
import math, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy  # items.py 要用
import numpy as np
import OpenEXR
from mathutils import Matrix, Vector
from PIL import Image
from scipy import ndimage as nd
from items import ITEMS, GUNS

INK = np.array([0.075, 0.07, 0.065])
LIGHT = np.array([-0.55, 0.68, 0.5])  # 光從畫面左上來
LIGHT /= np.linalg.norm(LIGHT)
SAT = 0.8  # 顏色有多鮮豔
SHADE = np.array([0.55, 0.55, 0.58])  # 暗面
D = math.pi / 180


def load(path, name):
    g = {}
    for p in OpenEXR.File(path).parts:
        k = p.name().split('.')[-1]
        ch = p.channels
        g[k] = np.stack([ch[f'ViewLayer.Normal.{a}'].pixels for a in 'XYZ'], -1) if k == 'Normal' else next(iter(ch.values())).pixels
    base = name.removesuffix('.wide')
    cam = dict(az=28, el=24, roll=0)
    if base in GUNS:
        cam.update(dict(az=100, el=10) if name.endswith('.wide') else dict(az=100, el=12, roll=38))
    else:
        cam.update({k: v for k, v in ITEMS[base][1].items() if k in cam})
    a, e = cam['az'] * D, cam['el'] * D
    f = Vector((-math.sin(a) * math.cos(e), math.cos(a) * math.cos(e), -math.sin(e)))
    R = np.array(f.to_track_quat('-Z', 'Y').to_matrix() @ Matrix.Rotation(-cam['roll'] * D, 3, 'Z'))
    m = g['Combined'][..., 3] > 0.5
    N = g['Normal'] @ R  # 世界方向換成畫面方向
    N /= np.maximum(np.linalg.norm(N, axis=-1, keepdims=True), 1e-6)
    dif = g['Diffuse Color']
    alb = np.clip(dif + g['Glossy Color'] * (dif.sum(-1, keepdims=True) < 0.06), 0, 1)
    alb = np.where(alb <= 0.0031308, alb * 12.92, 1.055 * alb ** (1 / 2.4) - 0.055)
    ao = np.clip(nd.median_filter(g['Ambient Occlusion'][..., 0], 5), 0, 1)
    return m, N, alb, ao, g['Depth'], g['Object Index'], g['Material Index']


def fill(x, m):  # 物品外面填成最近的那一點，邊緣才不會混到空白
    return x[tuple(nd.distance_transform_edt(~m, return_distances=False, return_indices=True))]


def soft(a, s):
    return np.clip((nd.gaussian_filter(a.astype(float), s) - 0.5) * 2.2 + 0.5, 0, 1)


def wobble(a, amp=1.6, sc=22):  # 線條輕輕歪一點，像手畫的
    r = np.random.default_rng(3)
    h, w = a.shape
    dx, dy = (nd.gaussian_filter(r.standard_normal((h, w)), sc) for _ in 'xy')
    y, x = np.mgrid[:h, :w]
    k = amp / 1.5
    return nd.map_coordinates(a, [y + dy * k / dy.std(), x + dx * k / dx.std()], order=1, mode='constant')


GILT, GLOW = 201, 202  # 鑲金、會發光的零件（render.py 編的號碼）


def lines(m, N, Z, obj, mtl):  # 哪裡要描線：轉折、前後、不同零件的交界
    Zf = fill(Z, m)
    Nf = np.stack([fill(N[..., k], m) for k in range(3)], -1)
    turn, step = np.zeros(m.shape), np.zeros(m.shape)
    part = np.zeros(m.shape, bool)
    for ax in (0, 1):
        turn = np.maximum(turn, 1 - (Nf * np.roll(Nf, 2, ax)).sum(-1))
        step = np.maximum(step, np.abs(np.roll(Zf, 2, ax) + np.roll(Zf, -2, ax) - 2 * Zf))
        part |= (np.roll(mtl, 1, ax) != mtl) & (mtl != GLOW) & (np.roll(mtl, 1, ax) != GLOW)
    k = (nd.median_filter(turn, 3) > 0.255) | (nd.median_filter(step, 3) > 0.009) | nd.binary_opening(part, np.ones((1, 2))) | nd.binary_opening(part, np.ones((2, 1)))
    k &= nd.binary_erosion(m, iterations=2) & ~nd.binary_dilation((obj == 0) & m, iterations=3)  # 印的字不描線
    lab, n = nd.label(k, np.ones((3, 3)))
    k &= (nd.sum(k, lab, range(n + 1)) > 26)[lab]  # 太小的碎點不要
    return k


def draw(m, N, alb, ao, Z, obj, mtl):
    Ns = np.stack([nd.gaussian_filter(fill(N[..., k], m), 2.2) for k in range(3)], -1)
    d = nd.gaussian_filter((Ns @ LIGHT) * (0.55 + 0.45 * ao), 1.5)
    c = np.stack([nd.median_filter(fill(alb[..., k], m), 5) for k in range(3)], -1)
    top = c.max(-1, keepdims=True)
    c = c / np.maximum(top, 0.02) * (0.17 + 0.75 * top ** 0.9)  # 太黑的提亮一點，深色格子上才看得到
    grey = c.mean(-1, keepdims=True)
    c = grey + (c - grey) * np.where(fill(mtl, m) == GILT, 1.1, SAT)[..., None]  # 金色要看得出是金的
    c = np.where((d < 0.18)[..., None], c * SHADE, np.where((d > 0.78)[..., None], 1 - (1 - c) * 0.72, c))
    k = lines(m, N, Z, obj, mtl)
    busy = nd.uniform_filter(k.astype(float), 21)  # 線太擠的地方畫細、畫淡，不然會糊成一片黑
    ink = np.where(busy > 0.3, soft(k, 0.9) * 0.45, soft(nd.binary_dilation(k), 1))
    glow = nd.binary_dilation((mtl == GLOW) & m)  # 會發光的：最亮的顏色，上面不畫線
    if glow.any():
        hot = np.where((mtl == GLOW) & m, 1, 0).astype(bool)
        near = fill(alb, hot)
        ink = ink * (1 - soft(glow, 0.8))
        c = np.where(glow[..., None], near * 0.85 + 0.15, c)
    ink = np.maximum(ink, 1 - soft(nd.binary_erosion(m), 1))
    rgb = c * (1 - ink[..., None]) + INK * ink[..., None]
    body = soft(nd.binary_dilation(m, iterations=5), 1.2)  # 外框粗一點
    out = [wobble(v) for v in (*np.moveaxis(rgb, -1, 0), body)]
    return Image.fromarray((np.clip(np.dstack(out), 0, 1) * 255).astype('uint8'), 'RGBA')


if __name__ == '__main__':
    src, dst = sys.argv[1:3]
    os.makedirs(dst, exist_ok=True)
    k, n = (int(v) for v in os.environ.get('PART', '0/1').split('/'))
    for name in (sys.argv[3:] or sorted(f[:-4] for f in os.listdir(src) if f.endswith('.exr')))[k::n]:
        draw(*load(f'{src}/{name}.exr', name)).save(f'{dst}/{name}.png')
