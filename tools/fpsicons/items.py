# 每一種物品長什麼樣子（名字、說明照原版的 src/data/items.js）。單位公分，正面朝 -y；第二個是鏡頭（az 繞多少、el 多高、roll 畫面轉多少）
import math, os, random
from PIL import Image, ImageDraw, ImageFont, ImageFilter
import kit
from kit import *

GUNS = [
    'pistol_service', 'pistol_old', 'pistol_45', 'pistol_auto', 'pistol_silenced', 'pistol_revolver',
    'smg_compact', 'smg_worn', 'smg_45', 'smg_silenced', 'smg_rapid', 'smg_sup556',
    'rifle_ar', 'rifle_556', 'rifle_mil', 'rifle_battle', 'rifle_silenced', 'rifle_carbine', 'rifle_marksman', 'rifle_dmr', 'lmg_556',
    'shotgun_pump', 'shotgun_police', 'shotgun_short', 'shotgun_auto', 'shotgun_foreman', 'shotgun_drum', 'shotgun_double',
    'sniper_bolt', 'sniper_mist', 'sniper_single', 'sniper_heavy', 'sniper_amr', 'crossbow', 'bow_steel', 'launcher_40',
]
ITEMS = {}


def item(id_, **cam):
    def reg(fn):
        ITEMS[id_] = (fn, cam)
        return fn
    return reg


# ---------- 標籤（自己畫的，不用真的牌子） ----------
def label(name, w, h, draw, bg=(230, 225, 210), wear=0.5):
    os.makedirs(f'{kit.OUT}/labels', exist_ok=True)
    p = f'{kit.OUT}/labels/{name}.png'
    im = Image.new('RGBA', (w, h), (*bg, 255) if bg else (0, 0, 0, 0))
    draw(ImageDraw.Draw(im), im)
    if wear:
        r = random.Random(name)
        d = ImageDraw.Draw(im)
        for _ in range(int(w * h / 900 * wear)):
            x, y, q = r.random() * w, r.random() * h, r.random() * 2.2
            d.ellipse((x, y, x + q, y + q), fill=(120, 110, 95, 255))
    im.save(p)
    return p


def F(size):
    return ImageFont.truetype(kit.FONT, size)


def mid(d, x, y, s, size, col):
    d.text((x, y), s, font=F(size), fill=col, anchor='mm')


# ---------- 子彈 ----------
CAL = {  # 彈殼半徑、長度、肩膀開始、脖子半徑、彈頭長度
    '9mm': (0.495, 1.9, None, None, 1.0), '45': (0.6, 2.25, None, None, 1.05), '556': (0.48, 4.45, 3.65, 0.32, 1.5), '762': (0.565, 3.9, 3.05, 0.43, 1.75), '308': (0.6, 5.1, 3.95, 0.43, 2.0),
}
# 普通：銅彈頭；穿甲：黑尖；高穿甲：鋼彈頭、銀色彈殼；特種：黑彈頭、紅尖、銀色彈殼
NONE = {('308', '_lg')}  # 遊戲裡沒有的
KINDS = {'': ('brass', 'copper', None), '_ap': ('brass', 'copper', (0.02, 0.02, 0.022)), '_hap': ('nickel', 'steel', (0.03, 0.16, 0.05)), '_lg': ('nickel', 'black', (0.6, 0.03, 0.02))}


def round_(cal, kind):
    r, L, sh, nr, bl = CAL[cal]
    case, tip, dot = KINDS[kind]
    c = {'brass': BRASS, 'nickel': lambda: mat((0.72, 0.68, 0.6), 0.22, 1, dirt=0.3)}[case]()
    b = {'copper': COPPER, 'steel': lambda: steel(0.5, 0.25), 'black': lambda: mat((0.035, 0.035, 0.04), 0.3, 0.6)}[tip]()
    prof = [(r * 0.9, 0), (r, 0.06), (r, 0.13), (r * 0.86, 0.17), (r * 0.86, 0.26), (r * 0.98, 0.34)]
    if sh:
        prof += [(r * 0.95, sh), (nr, sh + 0.42), (nr, L)]
        br = nr * 0.96
    else:
        prof += [(r * 0.96, L)]
        br = r * 0.93
    out = [lathe(prof, c, 40, bevel=0.015)]
    n = 14
    ogive = [(br * (1 - (i / n) ** (2.4 if sh else 2.6)) ** (0.9 if sh else 0.6), L - 0.02 + bl * i / n) for i in range(n + 1)]
    cut = int(n * 0.62) if dot else n
    out.append(lathe([(br, L - 0.3)] + ogive[:cut + 1], b, 40))
    if dot:
        out.append(lathe(ogive[cut:], mat(dot, 0.4), 40))
    return out


def rounds(cal, kind):
    def go():
        r, L = CAL[cal][0], CAL[cal][1] + CAL[cal][4]
        g = r * 2.25
        for x, y in ((-1, 0.9), (0, 0.9), (1, 0.9), (-0.5, 0), (0.5, 0)):
            move(round_(cal, kind), (x * g, y * g, 0), (0, 0, x * 40))
        move(round_(cal, kind), (-L * 0.5, -g * 1.35, r), (0, 90, 12))
    return go


for cal in ('9mm', '45', '556', '762', '308'):
    for kind in KINDS:
        if (cal, kind) not in NONE:
            ITEMS[f'ammo_{cal}{kind}'] = (rounds(cal, kind), dict(az=18, el=20))


def shells(col, tip):
    def one():
        hull = mat(col, 0.35, grain=0.05, gs=6, coat=0.3, dirt=0.2)
        out = [lathe([(1.02, 0), (1.12, 0.05), (1.12, 0.16), (1.03, 0.2), (1.03, 1.55), (1.0, 1.6)], BRASS(), 48, bevel=0.02)]
        # 塑膠殼：一條一條的直紋
        out.append(lathe([(1.0, 1.55), (1.0, 5.6), (0.93, 5.85), (0.8, 5.9)] + ([(0.55, 5.72), (0, 5.6)] if not tip else [(0.78, 5.75)]), hull, 72, warp=lambda p, a: Vector((p.x * (1 + 0.012 * math.sin(a * 24)), p.y * (1 + 0.012 * math.sin(a * 24)), p.z))))
        if not tip:
            for k in range(6):  # 封口的星形摺痕
                out.append(box(0.72, 0.05, 0.05, mat((col[0] * 0.4, col[1] * 0.4, col[2] * 0.4), 0.6), 0.01, (0.4 * math.cos(k * math.pi / 3), 0.4 * math.sin(k * math.pi / 3), 5.74), (0, 0, k * 60)))
        elif tip == 'slug':
            out.append(lathe([(0.8, 5.5), (0.78, 5.95), (0.5, 6.3), (0, 6.4)], mat((0.28, 0.28, 0.3), 0.4, 0.9), 40))
        elif tip == 'dart':
            for k in range(5):
                x, y = (0, 0) if k == 4 else (0.4 * math.cos(k * 1.571 + 0.4), 0.4 * math.sin(k * 1.571 + 0.4))
                out.append(lathe([(0.16, 5.4), (0.16, 6.1), (0, 6.7)], steel(0.6, 0.2), 20, (x, y, 0)))
        else:
            out.append(lathe([(0.8, 5.5), (0.8, 6.0), (0.35, 6.5), (0, 6.55)], mat((0.04, 0.04, 0.045), 0.25, 0.8), 40))
        return out

    def go():
        for x, y in ((-1.25, 1.2), (1.25, 1.2), (0, -0.9)):
            move(one(), (x, y, 0), (0, 0, x * 30))
        move(one(), (-3.4, -3.1, 1.1), (0, 90, 14))
    return go


ITEMS['ammo_12g'] = (shells((0.55, 0.03, 0.02), None), dict(az=16, el=24))
ITEMS['ammo_12g_ap'] = (shells((0.03, 0.22, 0.07), 'slug'), dict(az=16, el=24))
ITEMS['ammo_12g_hap'] = (shells((0.04, 0.1, 0.4), 'dart'), dict(az=16, el=24))
ITEMS['ammo_12g_lg'] = (shells((0.03, 0.03, 0.035), 'core'), dict(az=16, el=24))


def bolts(shaft, head, vane):
    def go():
        for k, (x, y, a) in enumerate(((-1.6, 0, 6), (0, 0.5, 0), (1.7, 0, -7))):
            o = [cyl(0.42, 36, shaft(), 0, (0, 0, 0), n=24)]
            o.append(lathe([(0.42, 18), (0.62, 18.2), (0.6, 19.2), (0, 22.5)], head(), 24))
            for q in range(3):
                o.append(put(poly2([(0.3, 0), (1.7, 0.6), (1.7, 4.6), (0.3, 6.6)], 0.12, vane(), 0.02, (0, 0, -17.4)), rot=(0, 0, q * 120 + 20)))
            for q in range(3):
                o.append(put(poly2([(0.3, 18.6), (1.25, 18.2), (0.2, 21.6)], 0.1, head(), 0.02), rot=(0, 0, q * 120 + 50)))
            move(o, (x, y, 0), (0, a, 0))
    return go


ITEMS['ammo_bolt'] = (bolts(lambda: mat((0.05, 0.05, 0.055), 0.4), lambda: steel(0.55), lambda: poly((0.5, 0.06, 0.03))), dict(az=10, el=8, roll=-40))
ITEMS['ammo_bolt_ap'] = (bolts(lambda: steel(0.35, 0.3), lambda: dark(0.05, 0.3), lambda: poly((0.6, 0.45, 0.04))), dict(az=10, el=8, roll=-40))
ITEMS['ammo_bolt_lg'] = (bolts(lambda: steel(0.62, 0.18), lambda: GOLD(0.25), lambda: poly((0.03, 0.03, 0.035))), dict(az=10, el=8, roll=-40))

# ---------- 遊戲裡的模型 ----------
for id_, cam in {
    'melee_knife': dict(az=88, el=6, roll=42), 'melee_machete': dict(az=88, el=6, roll=42), 'melee_hunting': dict(az=88, el=6, roll=42), 'melee_katana': dict(az=88, el=6, roll=42), 'melee_axe': dict(az=88, el=8, roll=42), 'melee_wrench': dict(az=88, el=8, roll=42), 'melee_ritual': dict(az=88, el=6, roll=42),
    'melee_butterfly': dict(az=88, el=6, roll=42), 'melee_karambit': dict(az=88, el=6, roll=20), 'melee_m9': dict(az=88, el=6, roll=42), 'melee_skeleton': dict(az=88, el=6, roll=42), 'melee_flip': dict(az=88, el=6, roll=42),
    'melee_kukri': dict(az=88, el=6, roll=42), 'melee_bowie': dict(az=88, el=6, roll=42), 'melee_shadow': dict(az=88, el=6), 'melee_butter': dict(az=88, el=6, roll=42), 'melee_cutter': dict(az=88, el=6, roll=42), 'melee_fruit': dict(az=88, el=6, roll=42),
    'throw_frag': dict(az=60, el=12), 'throw_smoke': dict(az=60, el=14), 'throw_flash': dict(az=60, el=14), 'throw_molotov': dict(az=40, el=10),
    'ammo_40mm': dict(az=70, el=20, roll=35), 'att_reddot': dict(az=140, el=18), 'att_scope': dict(az=118, el=16, roll=8), 'att_laser': dict(az=130, el=24), 'att_suppressor': dict(az=118, el=18, roll=22),
    'att_brake': dict(az=118, el=18, roll=22), 'att_grip': dict(az=120, el=10), 'att_light': dict(az=128, el=18, roll=15),
}.items():
    ITEMS[id_] = (lambda id_=id_: kit.game(kit.MESH, id_), cam)


@item('att_magext', az=30, el=16)
def _():
    body = poly((0.035, 0.035, 0.04), 0.5)
    for i in range(16):
        t = i / 15
        box(6.2, 2.3, 1.5, body, 0.25, (-(t ** 2) * 3.2, 0, -i * 1.32), (0, t * 14, 0))
    for i in range(3, 15, 2):
        t = i / 15
        box(6.35, 2.5, 0.45, body, 0.12, (-(t ** 2) * 3.2, 0, -i * 1.32), (0, t * 14, 0))
    box(7, 2.8, 1, body, 0.3, (-3.3, 0, -21), (0, 14, 0))
    for k in range(3):
        move(round_('556', ''), (2.2 - k * 0.1, (-0.35, 0.35)[k % 2], 0.5 + k * 0.8), (0, 90, 0), 0.9)


def lamp_head(strap, lens_col=(1, 0.95, 0.8), old=False):
    # 頭帶
    lathe([(8.4, -1.4), (8.7, -1.4), (8.7, 1.4), (8.4, 1.4), (8.4, -1.4)], strap(), 96, (0, 8.6, 0), sc=(1, 1.12, 1))
    c = steel(0.5, 0.35) if old else poly((0.05, 0.05, 0.055))
    box(6, 3, 5, c, 0.6, (0, -1.8, 0))
    lathe([(2.1, 0), (2.4, 0.4), (2.9, 2.6), (3.1, 2.8), (3.1, 3.4), (2.7, 3.45)], c, 48, (0, -2.6, 0.2), (90, 0, 0), bevel=0.05, cap=False)
    lathe([(2.7, 0), (1.5, -0.9), (0.4, -1.3), (0, -1.3)], mat((0.9, 0.9, 0.88), 0.08, 1), 48, (0, -5.9, 0.2), (90, 0, 0))
    ball(0.5, mat(lens_col, 0.2, glow=9), (0, -5.2, 0.2))
    cyl(2.75, 0.2, mat((1, 1, 1), 0.03, glass=1), 0.03, (0, -6.0, 0.2), (90, 0, 0))


@item('att_headlamp', az=32, el=22)
def _():
    lamp_head(lambda: cloth((0.08, 0.08, 0.09)))
    box(2.4, 1, 1, poly((0.5, 0.06, 0.04)), 0.2, (0, -1.8, 2.8))


@item('loot_lamp', az=32, el=20)
def _():
    lamp_head(lambda: LEATHER((0.75, 0.5, 0.32)), old=True)
    for s in (-1, 1):
        cyl(0.35, 6.4, BRASS(), 0.05, (s * 2.6, -1.8, 0))


@item('att_nvg', az=34, el=14)
def _():
    c = poly((0.05, 0.055, 0.045), 0.5)
    for s in (-1, 1):
        lathe([(2.0, 6), (2.3, 5.5), (2.3, 0.8), (2.7, 0.4), (2.7, -3.2), (2.4, -3.4), (2.35, -2.9), (0, -2.8)], c, 48, (s * 3.4, 0, 0), (-90, 0, 0), bevel=0.08)
        lathe([(2.4, 0), (0, 0.5)], mat((0.02, 0.2, 0.06), 0.03, 0.2, coat=1), 48, (s * 3.4, -2.85, 0), (90, 0, 0))
        ring(2.45, 0.22, steel(0.2), (s * 3.4, -3.3, 0), (90, 0, 0))
        for z in (1.5, 2.3, 3.1):
            ring(2.32, 0.12, c, (s * 3.4, -z, 0), (90, 0, 0))
    box(4.4, 4, 2.2, c, 0.5, (0, -1.6, 1.6))
    box(3, 2.4, 6, c, 0.4, (0, 0.4, 4.6), (-20, 0, 0))
    box(4, 1, 4, steel(0.2), 0.2, (0, 1.6, 8), (-20, 0, 0))
    cyl(0.9, 1, poly((0.02, 0.02, 0.02)), 0.1, (0, -1.6, 3))


# ---------- 防彈衣 ----------
def body_bend(front=True, R=15.5, sq=0.78):
    def go(p):  # x 沿著身體繞、y 往外、z 高
        a = p.x / R
        r = R - p.y
        x, y = r * math.sin(a), -r * math.cos(a) * sq
        return (x, y, p.z) if front else (-x, -y, p.z)
    return go


def vest(col, tex='cloth', trim=None, rows=0, pouches=0, mags=False, collar=False, shoulders=0, groin=False, plate=False, thick=2.6, tag=None, quilt=False, edge=None):
    m = cloth(col, tex)
    dk = cloth(tuple(c * 0.55 for c in (trim or col)), 'cloth')
    f, b = body_bend(), body_bend(False)
    kw = dict(cuts=10)
    # 前後兩片：下面方、上面收窄
    def panel(bd, k=1):
        def shape(p):
            t = max(0, (p.z - 6) / 16)
            return bd(Vector((p.x * (1 - 0.34 * t ** 1.4), p.y, p.z)))
        box(30, thick, 40, m, 0.7, (0, -thick / 2 * k, 0), bend=shape, **kw)
        return shape
    pf = panel(f)
    panel(b)
    for s in (-1, 1):  # 腰側
        box(13, thick * 0.8, 17, dk, 0.5, (s * 22.5, -0.8, -10), bend=f, **kw)
        box(13, thick * 0.8, 17, dk, 0.5, (s * 22.5, -0.8, -10), bend=b, **kw)
        for z in (-15, -10, -5):
            box(11, 0.35, 2.2, m, 0.1, (s * 22.5, -thick * 0.8 - 0.7, z), bend=f, **kw)
        # 肩帶
        x = 7.2
        wire([(s * x, -12.4, 17), (s * (x + 0.4), -10.5, 22.5), (s * (x + 0.8), -4, 25.5), (s * (x + 0.8), 4, 25.5), (s * (x + 0.4), 10.5, 22.5), (s * x, 12.4, 17)], 0, m, flat=(5.6, 1.6))
        wire([(s * x, -13.4, 15), (s * (x + 0.4), -11.3, 22.9), (s * (x + 0.8), -5, 26.4)], 0, dk, flat=(3, 0.5))
        if shoulders:
            ball(1, m, (s * (13.5 + shoulders), 0, 18.5), (3.2 + shoulders, 8.5 + shoulders, 9 + shoulders), rot=(0, s * 24, 0))
            box(0.9, 9 + shoulders, 7 + shoulders, dk, 0.4, (s * (15.4 + shoulders * 1.9), 0, 17.5), (0, s * 24, 0), cuts=3, puff=0.2)
    for i in range(rows):  # 織帶
        z = 6 - i * 4.4
        box(26, 0.35, 2.3, dk, 0.1, (0, -thick - 0.15, z), bend=f, **kw)
        for x in range(-4, 5):
            box(0.4, 0.5, 2.5, m, 0.08, (x * 3.1, -thick - 0.3, z), bend=f)
    if quilt:
        for x in range(-5, 6):
            box(0.25, 0.3, 36, dk, 0.05, (x * 2.6, -thick - 0.02, -1), bend=pf, cuts=6)
    if plate:
        box(24, 1.2, 25, cloth(tuple(c * 0.8 for c in col), tex), 0.8, (0, -thick - 0.6, 4), bend=pf, **kw)
    y0 = -thick - (1.2 if plate else 0)
    for i in range(pouches):
        x = (i - (pouches - 1) / 2) * 8.1
        box(7.2, 3.4, 11, m, 0.6, (x, y0 - 1.6, -11.5), bend=f, cuts=4)
        box(7.5, 3.8, 4, dk if not mags else m, 0.5, (x, y0 - 1.6, -7.2), bend=f, cuts=4)
        if mags:
            box(5.6, 2.2, 5, poly((0.03, 0.03, 0.035)), 0.3, (x, y0 - 1.5, -4.3), bend=f, cuts=3)
        box(2, 0.5, 1.4, poly((0.02, 0.02, 0.02)), 0.15, (x, y0 - 3.7, -8.6), bend=f)
    if collar:
        ring(8.4, 1.5, m, (0, 0, 25), sc=(1.05, 1.0, 2.9), a0=-245, a1=65)
    if groin:
        box(15, 2.2, 13, m, 0.7, (0, -1.6, -26), bend=f, **kw)
        for z in (-24, -28):
            box(13, 0.35, 2.2, dk, 0.1, (0, -2.9, z), bend=f, **kw)
    if tag:
        s, c, z, size = tag
        w = len(s) * size * 1.25
        box(w, 0.3, size * 1.6, mat((0.02, 0.025, 0.04), 0.7), 0.1, (0, y0 - 0.2, z), bend=pf, cuts=8)
        text(s, size, mat(c, 0.6), (0, y0 - 0.42, z), bend=pf)
    if edge:
        for z in (-19.5,):
            box(29, 0.5, 1.2, mat(edge, 0.8), 0.1, (0, -thick - 0.2, z), bend=f, **kw)
    return pf


V = dict(az=24, el=12)
ITEMS['armor_cloth'] = (lambda: vest((0.62, 0.56, 0.44), quilt=True, thick=1.8, pouches=1), V)
ITEMS['armor_police'] = (lambda: vest((0.045, 0.055, 0.085), pouches=2, tag=('警察', (0.85, 0.86, 0.88), 8.5, 5.4), thick=2.4), V)
ITEMS['armor_military'] = (lambda: vest((1.1, 1.05, 0.9), 'camo', trim=(0.3, 0.3, 0.2), rows=3, pouches=2, mags=True), V)
ITEMS['armor_heavy'] = (lambda: vest((0.3, 0.32, 0.2), rows=3, pouches=3, collar=True, shoulders=1, groin=True, thick=3.4), V)
ITEMS['armor_assault'] = (lambda: vest((0.56, 0.44, 0.28), trim=(0.4, 0.32, 0.2), rows=2, pouches=3, mags=True, plate=True), V)
ITEMS['armor_juggernaut'] = (lambda: vest((0.075, 0.08, 0.085), rows=1, pouches=4, collar=True, shoulders=2.6, groin=True, plate=True, thick=4.6, edge=(0.45, 0.05, 0.03)), V)


# ---------- 頭盔 ----------
def dome(m, rim, k=(11.2, 13.2, 12.4), n=96, rows=40, solid=0.7, warp=None):
    # rim(角度)：邊緣有多低（0 是頭頂、1 是赤道），角度 0 是正面
    v, f = [], []
    for j in range(rows + 1):
        for i in range(n):
            a = i / n * 2 * math.pi
            t = j / rows * rim(a) * math.pi / 2
            p = Vector((k[0] * math.sin(a) * math.sin(t), -k[1] * math.cos(a) * math.sin(t), k[2] * math.cos(t)))
            v.append(warp(p, a) if warp else p)
    for j in range(rows):
        for i in range(n):
            f.append((j * n + i, j * n + (i + 1) % n, (j + 1) * n + (i + 1) % n, (j + 1) * n + i))
    me = mesh(v, f)
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me)
    bm.free()
    o = add(me, m, solid=solid, bevel=0)
    return o


def army_rim(a):
    c = math.cos(a)
    side = abs(math.sin(a)) ** 3
    return 0.98 + 0.27 * side + (0.2 * max(0, -c) ** 2)


def straps():
    m = cloth((0.12, 0.12, 0.1))
    for s in (-1, 1):
        wire([(s * 10.4, -4, -2), (s * 9.5, -5, -9), (s * 4, -8, -14.5), (0, -8.6, -15.4)], 0, m, flat=(1.8, 0.3))
        wire([(s * 10, 5, -3), (s * 9.2, -1, -8), (s * 8.6, -5.4, -10.6)], 0, m, flat=(1.6, 0.3))
    box(4.5, 1.4, 1.8, poly((0.03, 0.03, 0.03)), 0.3, (0, -8.8, -15.4))


H = dict(az=36, el=12)


@item('helmet_hard', az=36, el=18)
def _():
    m = mat((0.85, 0.5, 0.03), 0.32, dirt=0.35, ds=0.35, grain=0.03, gs=2, coat=0.3)
    def rib(p, a):
        k = max(0, 1 - abs(p.x) / 1.5)
        q = max(0, 1 - abs(abs(p.x) - 4.4) / 0.9)
        return p + p.normalized() * (0.85 * min(1, k * 2.5) + 0.4 * min(1, q * 2)) * min(1, max(0, p.z) / 3)
    dome(m, lambda a: 1.0, (11.4, 13.4, 13), n=200, rows=50, warp=rib)
    v, f = [], []
    n = 96
    for i in range(n):  # 帽簷
        a = i / n * 2 * math.pi
        w = 1.0 + 4.6 * max(0, math.cos(a)) ** 1.6
        for r, z in ((0, 0.15), (w, -0.25 - 0.5 * max(0, math.cos(a)))):
            v.append(((11.2 + r) * math.sin(a), -(13.2 + r) * math.cos(a), z))
    for i in range(n):
        q = (i + 1) % n
        f.append((i * 2, q * 2, q * 2 + 1, i * 2 + 1))
    add(mesh(v, f), m, solid=0.6)
    text('林場', 3.2, mat((0.05, 0.12, 0.06), 0.6), (0, -12.2, 5.2), (62, 0, 0), 0.25)


@item('helmet_police', **H)
def _():
    dome(mat((0.02, 0.028, 0.055), 0.22, dirt=0.3, ds=0.4, coat=0.7), army_rim)
    ring(1, 0.028, dark(), (0, 0, -0.2), sc=(11.5, 13.5, 9))
    text('POLICE', 3.3, mat((0.85, 0.86, 0.88), 0.5), (0, -13.25, 4.2), (72, 0, 0), 0.12)
    for s in (-1, 1):
        cyl(1.6, 1, steel(0.3), 0.15, (s * 11.4, -2, 1), (0, 90, 0))
    v = dome(mat((0.75, 0.82, 0.88), 0.03, glass=0.96, dirt=0.05), lambda a: 1.0, (12.2, 15.6, 9), solid=0.25)
    # 面罩掀起來：只留前面那一塊
    bm = bmesh.new()
    bm.from_mesh(v.data)
    bmesh.ops.delete(bm, geom=[q for q in bm.verts if q.co.y > -4.5 or q.co.z > 7.2], context='VERTS')
    bm.to_mesh(v.data)
    bm.free()
    put(v, rot=(-34, 0, 0), at=(0, 1.0, 5.6))
    straps()


def nvg_mount():
    box(4.2, 1.2, 4.6, dark(0.04), 0.25, (0, -13.2, 4.4), (-18, 0, 0))
    box(2.2, 1.0, 2.4, steel(0.12), 0.2, (0, -13.9, 4.6), (-18, 0, 0))


@item('helmet_military', **H)
def _():
    dome(cloth((1.1, 1.05, 0.9), 'camo', 0.06), army_rim, warp=lambda p, a: p + noise.noise_vector(p * 0.45) * 0.22)
    ring(1, 0.09, cloth((0.24, 0.24, 0.16)), (0, 0, 3.4), sc=(11.1, 13.1, 9), flat=0.9)
    nvg_mount()
    for s in (-1, 1):
        box(0.9, 9, 2, dark(0.05), 0.2, (s * 11.6, 0, 0.6))
    straps()


@item('helmet_visor', **H)
def _():
    m = mat((0.07, 0.085, 0.06), 0.55, 0.1, dirt=0.4, ds=0.4, grain=0.08, gs=6)
    dome(m, lambda a: army_rim(a) + 0.03, (11.8, 13.6, 12.8), solid=1)
    v = dome(mat((0.06, 0.07, 0.065), 0.42, 0.3, dirt=0.4), lambda a: 1.75, (12.6, 15.4, 14.5), solid=1.1, rows=60)
    bm = bmesh.new()
    bm.from_mesh(v.data)
    bmesh.ops.delete(bm, geom=[q for q in bm.verts if q.co.y > -3.4 or q.co.z > 4.4 or (abs(q.co.x) < 8.6 and -3.6 < q.co.z < 1.8)], context='VERTS')
    bm.to_mesh(v.data)
    bm.free()
    g = dome(mat((0.12, 0.2, 0.16), 0.04, glass=0.75, dirt=0.05, coat=1), lambda a: 1.4, (12.2, 15.0, 14.1), solid=0.6, rows=60)
    bm = bmesh.new()
    bm.from_mesh(g.data)
    bmesh.ops.delete(bm, geom=[q for q in bm.verts if q.co.y > -5 or q.co.z > 3 or q.co.z < -5], context='VERTS')
    bm.to_mesh(g.data)
    bm.free()
    for s in (-1, 1):
        cyl(2.2, 1.4, steel(0.2), 0.2, (s * 12.4, -2.6, 1.4), (0, 90, 0))
        cyl(0.8, 2.0, steel(0.45), 0.1, (s * 12.5, -2.6, 1.4), (0, 90, 0))


# ---------- 背包 ----------
def pack(w, d, h, col, tex='cloth', trim=None, pocket=1, sides=True, molle=0, lid=True, buckle=None, roll=False):
    m, dk = cloth(col, tex, 0.06), cloth(trim or tuple(c * 0.5 for c in col), 'cloth')
    bk = buckle or poly((0.03, 0.03, 0.03))
    box(w, d, h, m, at=(0, 0, 0), cuts=5, puff=0.13, wob=0.8)
    if lid:
        box(w * 1.03, d * 1.12, h * 0.22, m, at=(0, -0.3, h * 0.47), cuts=4, puff=0.22, wob=0.5, seed=2)
        for s in (-1, 1):
            wire([(s * w * 0.25, -d * 0.64, h * 0.45), (s * w * 0.25, -d * 0.69, h * 0.3), (s * w * 0.25, -d * 0.66, h * 0.1)], 0, dk, flat=(2.2, 0.35))
            box(3.2, 1.1, 2.6, bk, 0.3, (s * w * 0.25, -d * 0.72, h * 0.27))
    if pocket:
        ph = h * 0.42
        box(w * 0.78, d * 0.45, ph, m, at=(0, -d * 0.62, -h * 0.2), cuts=4, puff=0.16, wob=0.5, seed=4)
        wire([(-w * 0.35, -d * 0.72, -h * 0.2 + ph * 0.42), (0, -d * 0.93, -h * 0.2 + ph * 0.38), (w * 0.35, -d * 0.72, -h * 0.2 + ph * 0.42)], 0.35, dk)
        cyl(0.35, 2.6, bk, 0.1, (w * 0.12, -d * 0.93, -h * 0.2 + ph * 0.3))
    for i in range(molle):
        z = -h * 0.08 - i * 4.4
        wire([(-w * 0.36, -d * 0.8, z), (0, -d * 0.93, z), (w * 0.36, -d * 0.8, z)], 0, dk, flat=(0.35, 2.2))
        for x in range(-3, 4):
            box(0.4, 0.5, 2.4, m, 0.08, (x * w * 0.1, -d * (0.93 - 0.0035 * x * x * 4) - 0.1, z))
    if sides:
        for s in (-1, 1):
            box(d * 0.42, d * 0.75, h * 0.5, m, at=(s * w * 0.56, 0, -h * 0.18), cuts=4, puff=0.18, wob=0.5, seed=6 + s)
            wire([(s * w * 0.62, -d * 0.42, -h * 0.02), (s * w * 0.78, 0, -h * 0.0), (s * w * 0.62, d * 0.4, -h * 0.02)], 0, dk, flat=(0.35, 2))
    for s in (-1, 1):  # 背帶
        wire([(s * w * 0.2, d * 0.5, h * 0.45), (s * w * 0.36, d * 1.05, h * 0.25), (s * w * 0.42, d * 1.05, -h * 0.15), (s * w * 0.4, d * 0.5, -h * 0.42)], 0, dk, flat=(5, 1.1))
    wire([(-3, d * 0.3, h * 0.55), (-2, d * 0.3, h * 0.68), (2, d * 0.3, h * 0.68), (3, d * 0.3, h * 0.55)], 0, dk, flat=(1.8, 0.5))
    if roll:
        cyl(4.8, w * 1.15, cloth((0.2, 0.28, 0.3)), 0.8, (0, -1, -h * 0.62), (0, 90, 0))
        for s in (-1, 1):
            ring(4.95, 0.5, dk, (s * w * 0.3, -1, -h * 0.62), (0, 90, 0))
            cyl(3.4, 0.1, cloth((0.1, 0.14, 0.15)), 0, (s * w * 0.58, -1, -h * 0.62), (0, 90, 0))


B = dict(az=30, el=12)
ITEMS['bag_small'] = (lambda: pack(26, 12, 34, (0.36, 0.2, 0.12), sides=False, lid=False), B)
ITEMS['bag_hiking'] = (lambda: pack(30, 16, 48, (0.42, 0.07, 0.03), trim=(0.07, 0.07, 0.08), roll=True), B)
ITEMS['bag_military'] = (lambda: pack(34, 18, 50, (1.05, 1.0, 0.85), 'camo', trim=(0.22, 0.22, 0.14), molle=3), B)
ITEMS['bag_gold'] = (lambda: pack(36, 20, 52, (0.62, 0.4, 0.09), trim=(0.05, 0.045, 0.04), molle=3, buckle=GOLD(0.25)), B)


# ---------- 醫療 ----------
WHITE = (0.86, 0.85, 0.81)
RED = (0.55, 0.02, 0.018)


@item('med_bandage', az=34, el=34)
def _():
    m = cloth((1.5, 1.45, 1.32), 'cloth', 0.35, dirt=0.12)
    v = []
    n = 420
    # 一圈一圈捲起來，尾巴拉出來
    pts = [((0.9 + 2.9 * i / n) * math.cos(i / n * 9 * 2 * math.pi), (0.9 + 2.9 * i / n) * math.sin(i / n * 9 * 2 * math.pi)) for i in range(n)]
    x, y = pts[-1]
    pts += [(x + 0.05 * i, y - 0.25 * i - 0.012 * i * i) for i in range(1, 22)]
    f = []
    for a, b in pts:
        v += [(a, b, -2.6), (a, b, 2.6)]
    for i in range(len(pts) - 1):
        f.append((i * 2, i * 2 + 2, i * 2 + 3, i * 2 + 1))
    me = bpy.data.meshes.new('b')
    me.from_pydata(v, [], f)
    put(add(me, m, solid=0.2), rot=(0, 0, 60))


@item('med_bandage_rough', az=30, el=26)
def _():
    m = cloth((0.95, 0.82, 0.6), 'cloth', 0.3, dirt=0.45, ds=0.5)
    r = random.Random(1)
    for i in range(9):  # 撕成條的布隨手捲起來，每一圈都不一樣寬
        q = 1.0 + i * 0.36
        h = 2.6 + r.uniform(-0.5, 0.5)
        lathe([(q, -h), (q + 0.12, -h * 1.02), (q + 0.12, h), (q, h * 1.02), (q, -h)], m, 72, (r.uniform(-0.06, 0.06), r.uniform(-0.06, 0.06), r.uniform(-0.3, 0.3)), warp=lambda p, a, k=i: Vector((p.x * (1 + 0.03 * math.sin(a * 3 + k)), p.y * (1 + 0.03 * math.cos(a * 2 + k)), p.z + 0.16 * math.sin(a * 5 + k * 2))))
    for i in range(3):
        x = 3.6 + i * 1.5
        wire([(3.2, -2.2 - i * 0.2, 0.4 - i), (x + 0.6, -3.2, -0.8 - i * 0.5), (x + 2, -3.4 - i * 0.6, -2.3 - i * 0.3), (x + 3.2, -4.2, -2.5)], 0, m, flat=(0.12, 1.5))
    k = cloth((0.4, 0.34, 0.25))
    ring(4.25, 0.2, k, (0, 0, 0.3))
    ball(0.42, k, (0.8, -4.3, 0.3), wob=0.1)


def pouch(w, d, h, col, tex='cloth'):
    m = cloth(col, tex, 0.08)
    box(w, d, h, m, at=(0, 0, 0), cuts=5, puff=0.13, wob=0.4)
    wire([(-w * 0.5, -d * 0.1, h * 0.25), (-w * 0.3, -d * 0.62, h * 0.3), (w * 0.3, -d * 0.62, h * 0.3), (w * 0.5, -d * 0.1, h * 0.25)], 0.22, poly((0.02, 0.02, 0.02)))
    cyl(0.22, 1.8, steel(0.5), 0.05, (w * 0.3, -d * 0.66, h * 0.22))
    wire([(-3, 0, h * 0.5), (-2.4, 0, h * 0.66), (2.4, 0, h * 0.66), (3, 0, h * 0.5)], 0, cloth((0.05, 0.05, 0.05)), flat=(1.6, 0.4))


@item('med_firstaid', az=24, el=16)
def _():
    pouch(20, 7.5, 14.5, (0.62, 0.035, 0.03))
    cross(5.8, mat((0.88, 0.88, 0.86), 0.7), (0, -4.62, -0.9), (-2, 0, 0), 0.25)


@item('med_military', az=28, el=24)
def _():
    haven(kit.HAVEN, 'medical_box')


@item('med_surgery', az=20, el=44)
def _():
    g = cloth((0.1, 0.34, 0.33), dirt=0.15)
    box(30, 21, 0.6, g, 0.2, wob=0.7, cuts=12)
    box(30, 5, 0.8, g, 0.2, (0, -9.4, 0.8), wob=0.5, cuts=10)
    s = lambda: steel(0.7, 0.16, dirt=0.15)
    def flat(o, x, a=0): return move(o, (x, 1, 1.1), (90 - 180, 0, a))
    # 手術刀、鑷子、剪刀、止血鉗
    flat([poly2([(-0.5, -8), (0.5, -8), (0.45, 3), (-0.45, 3)], 0.4, s(), 0.08), poly2([(-0.45, 3), (0.35, 3), (0.5, 5), (-0.1, 8), (-0.45, 5)], 0.12, s(), 0.02)], -11)
    flat([wire([(-0.1, 0, 8), (-0.9, 0, 0), (-0.15, 0, -8)], 0, s(), flat=(0.7, 0.18)), wire([(0.1, 0, 8), (0.9, 0, 0), (0.15, 0, -8)], 0, s(), flat=(0.7, 0.18))], -6.5)
    for x, k in ((0, 1), (7.5, 0.95)):
        o = []
        for q in (-1, 1):
            o += [ring(1.35, 0.3, s(), (q * 2.0 * k, 0, 6.6), (90, 0, 0)), wire([(q * 1.7 * k, 0, 5.3), (q * 0.8, 0, 2), (-q * 0.25, 0, -1), (-q * 0.35, 0, -4), (-q * 0.08, 0, -8.4)], 0, s(), flat=(0.95, 0.35))]
        o.append(cyl(0.45, 0.8, s(), 0.05, (0, 0, -0.6), (90, 0, 0)))
        flat(o, x)
    ring(1.8, 0.09, mat((0.05, 0.08, 0.3), 0.4), (12.4, 3.6, 1.0))
    box(4.2, 5, 0.5, paper(WHITE), 0.1, (12.2, -3, 1.0))
    cross(1.8, mat(RED, 0.6), (12.2, -3, 1.3), (90, 0, 0), 0.1)


@item('med_splint', az=26, el=22, roll=28)
def _():
    for s in (-1, 1):
        box(3.6, 1.0, 34, WOOD((1.25, 1.0, 0.72)), 0.25, (s * 2.7, 0, 0))
    m = cloth((1.45, 1.4, 1.25), 'cloth', 0.3, dirt=0.15)
    for z in (-10.5, -9, 9, 10.5):
        box(10, 2.0, 1.9, m, 0.5, (0, 0, z), (0, (z * 7) % 9 - 4, 0), wob=0.15, cuts=3)
    box(2.4, 1.2, 1.6, m, 0.4, (1.5, -1.4, 9.8), (0, 20, 0))


@item('med_energy', az=22, el=14)
def _():
    al = steel(0.75, 0.2, dirt=0.15)
    lathe([(2.0, -6.7), (2.35, -6.5), (2.65, -6.0), (2.65, 5.6), (2.25, 6.45), (2.3, 6.6), (2.15, 6.62), (2.1, 6.35), (0, 6.35)], al, 64)
    def d(g, im):
        W, H = im.size
        g.rectangle((0, 0, W, H), fill=(18, 40, 90))
        for k in range(5):
            g.polygon([(k * 260 - 60, H), (k * 260 + 60, H), (k * 260 + 190, 0), (k * 260 + 70, 0)], fill=(24, 62, 140))
        g.polygon([(W / 2 + 40, 60), (W / 2 - 80, 290), (W / 2 - 5, 290), (W / 2 - 45, 480), (W / 2 + 90, 220), (W / 2 + 12, 220)], fill=(250, 205, 40))
        mid(g, W / 2, 545, '提神', 90, (245, 245, 245))
        mid(g, W / 2, 625, '能量飲料', 44, (250, 205, 40))
    wrap(2.67, -5.95, 5.55, label('energy', 1000, 690, d, None, 0), rough=0.22, metal=0.6, coat=0.6)
    ring(0.5, 0.09, al, (0, -0.5, 6.5), sc=(1, 1.5, 1))


def injector(col, name, cap=None, dose=(0.8, 0.8, 0.75)):
    def go():
        body = poly(col, 0.35, coat=0.3)
        o = [lathe([(1.0, -7), (1.2, -6.8), (1.2, 4.2), (1.0, 4.5)], body, 48, bevel=0.05)]
        o.append(lathe([(0.95, 4.4), (1.05, 4.6), (1.05, 7.4), (0.85, 7.8), (0, 7.8)], poly(cap or col, 0.4), 48, bevel=0.05))
        for k in range(12):
            a = k / 12 * 2 * math.pi
            o.append(cyl(0.09, 2.4, poly(cap or col), 0, (1.06 * math.cos(a), 1.06 * math.sin(a), 6), n=8))
        o.append(cyl(0.7, 1.0, steel(0.4), 0.1, (0, 0, -7.4)))
        def d(g, im):
            W, H = im.size
            g.rectangle((0, 0, W, H), fill=(236, 233, 224))
            q = tuple(int(255 * min(1, c ** 0.45)) for c in col)
            g.rectangle((0, 0, 70, H), fill=q)
            g.rectangle((W - 40, 0, W, H), fill=q)
            im2 = Image.new('RGBA', (H, W), (0, 0, 0, 0))
            e = ImageDraw.Draw(im2)
            mid(e, H / 2, W * 0.45, name, 118, (25, 25, 28))
            mid(e, H / 2, W * 0.72, '肌肉注射・單次使用', 42, (90, 90, 90))
            im.alpha_composite(im2.rotate(90, expand=True).resize((W, H)))
        o.append(wrap(1.21, -5.6, 2.6, label('inj_' + name, 420, 900, d, None, 0.3), -120, 120, rough=0.5))
        # 透明窗
        o.append(cyl(1.215, 0.9, mat(dose, 0.05, coat=1), 0.02, (0, 0, 3.4)))
        return o
    return go


for id_, a in {
    'med_regen': ((0.05, 0.3, 0.1), '再生針'), 'med_morphine': ((0.25, 0.1, 0.38), '鎮痛針'), 'med_adrenaline': ((0.6, 0.04, 0.03), '腎上腺素', (0.6, 0.45, 0.05)),
    'med_guard': ((0.05, 0.16, 0.45), '護體針'), 'med_focus': ((0.65, 0.42, 0.03), '專注針'), 'med_undying': ((0.02, 0.02, 0.025), '續命針', (0.75, 0.5, 0.12)),
}.items():
    ITEMS[id_] = (injector(*a), dict(az=6, el=6, roll=-38))


# ---------- 維修 ----------
@item('repair_armor', az=26, el=34)
def _():
    for i, (a, c) in enumerate(((4, (0.32, 0.3, 0.17)), (-7, (0.25, 0.25, 0.14)), (3, (0.36, 0.33, 0.2)))):
        box(17, 13, 0.8, cloth(c), 0.2, (0, 0, i * 0.85), (0, 0, a), wob=0.3, cuts=8)
    m = cloth((0.7, 0.68, 0.6))
    cyl(2, 2.6, poly((0.4, 0.2, 0.08)), 0.2, (4, -2.5, 3.6), (0, 78, 30))
    ring(1.7, 0.32, cloth((0.05, 0.05, 0.05)), (4, -2.5, 3.6), (0, 78, 30), (1, 1, 3))
    wire([(-6, -3, 2.9), (-2, 3, 2.9), (1, 2, 3.1)], 0.1, steel(0.75, 0.15))
    ring(0.2, 0.06, steel(0.75, 0.15), (-6.1, -3.2, 2.9))


@item('repair_helmet', az=24, el=26)
def _():
    # 樹脂兩管、刮刀、砂紙
    for x, c, n in ((-3.2, (0.75, 0.74, 0.7), 'A'), (0.8, (0.08, 0.08, 0.09), 'B')):
        o = [lathe([(1.35, -5), (1.5, -4.6), (1.5, 3.6), (0.7, 4.6), (0.7, 5)], poly(c, 0.4), 48), lathe([(0.9, 5), (0.9, 6.6), (0.5, 8.6), (0.3, 8.6)], poly((0.6, 0.08, 0.04)), 32)]
        def d(g, im, n=n):
            mid(g, 200, 130, n, 170, (170, 40, 25))
            mid(g, 200, 290, '修補樹脂', 64, (40, 40, 40))
        o.append(wrap(1.52, -3.8, 2.8, label('resin' + n, 400, 400, d), -75, 75))
        move(o, (x, 0, 0), (0, 0, 0))
    box(6.5, 0.7, 9, mat((0.35, 0.2, 0.1), 0.95, grain=0.5, gs=9), 0.1, (6.2, 0.6, -0.6), (6, 0, 0))
    move([box(1.5, 0.5, 8, WOOD(), 0.2, (0, 0, -3)), poly2([(-1.2, 1), (1.2, 1), (1.7, 6), (-1.7, 6)], 0.12, steel(0.6, 0.25), 0.02)], (5.8, -1.4, -0.6), (0, 14, 0))


def toolcase(col, inside):
    m = poly(col, 0.55, dirt=0.3)
    box(32, 22, 6, m, 0.9, (0, 0, 0))
    box(29.5, 19.5, 0.6, mat((0.025, 0.025, 0.028), 0.95, grain=0.4, gs=5), 0.1, (0, 0, 2.9))
    move([box(32, 22, 4, m, 0.9), box(29.5, 19.5, 0.6, mat((0.03, 0.03, 0.033), 0.95, grain=0.4, gs=5), 0.1, (0, 0, -1.9))], (0, 13.3, 13.2), (76, 0, 0))
    for s in (-1, 1):
        box(3, 1, 3, steel(0.4), 0.2, (s * 9, -11.2, 1.8))
    wire([(-4, -11, 0), (-4, -13, 0), (4, -13, 0), (4, -11, 0)], 0.6, poly((0.02, 0.02, 0.02)), smooth=False)
    inside()


@item('repair_armor_mil', az=22, el=34)
def _():
    def put_():
        for x, a in ((-8, 0), (0.5, 0)):  # 新的陶瓷插板
            box(7.6, 11, 1.4, mat((0.6, 0.58, 0.5), 0.5, grain=0.05, dirt=0.2), 1.0, (x, 0, 3.6), (0, 0, a))
            text('IV', 2.6, mat((0.1, 0.1, 0.1), 0.7), (x, 0, 4.32), (0, 0, 0), 0.02)
        cyl(1.6, 8, cloth((0.3, 0.3, 0.18)), 0.2, (9.8, 3.6, 4), (0, 90, 0))
        box(8, 3, 1.2, poly((0.5, 0.05, 0.03)), 0.4, (9.8, -2.6, 3.6))
        box(4, 1.0, 0.6, steel(0.6), 0.1, (9.8, -5.6, 3.4))
    toolcase((0.13, 0.14, 0.07), put_)


@item('repair_helmet_mil', az=22, el=34)
def _():
    def put_():
        for i in range(4):
            x = -11 + i * 3.4
            cyl(0.7, 7, poly((0.55, 0.06, 0.03)), 0.2, (x, -2.6, 3.6), (90, 0, 0))
            cyl(0.22, 6, steel(0.7), 0.02, (x, 3.6, 3.6), (90, 0, 0))
        box(9, 7, 1, cloth((1.1, 1.05, 0.9), 'camo'), 0.3, (8, 4.6, 3.5), wob=0.2, cuts=5)
        lathe([(1.6, -2), (1.7, -1.8), (1.7, 1.6), (1.2, 2), (1.2, 2.6)], poly((0.7, 0.68, 0.6)), 40, (5, -4, 3.9), (0, 90, 0))
        ring(1.8, 0.5, dark(), (11, -4, 3.6))
        ring(1.8, 0.45, poly((0.1, 0.1, 0.1)), (11, -4, 4.2))
    toolcase((0.055, 0.06, 0.065), put_)


# ---------- 貴重品 ----------
@item('loot_gabenbox', az=24, el=24)
def _():
    # G胖的私密箱箱：紫紅色的小鐵箱，金色包邊、一顆愛心鎖
    body = mat((0.26, 0.04, 0.13), 0.45, 0.2, dirt=0.4, ds=1.5)
    lid = mat((0.4, 0.07, 0.2), 0.45, 0.2, dirt=0.3, ds=1.5)
    g = mat((0.78, 0.5, 0.12), 0.3, 1, dirt=0.3, ds=2)
    box(15, 10, 7, body, 0.35, (0, 0, 3.5))
    box(15.4, 10.4, 3, lid, 0.7, (0, 0, 8.7))
    for x in (-5.6, 5.6):
        box(1.3, 10.7, 7.2, g, 0.12, (x, 0, 3.6))
        box(1.3, 10.9, 3.3, g, 0.2, (x, 0, 8.8))
        for z in (1.2, 5.6, 8.8):
            ball(0.34, dark(0.08), (x, -5.45, z))
    box(15.6, 10.6, 0.5, g, 0.12, (0, 0, 7.05))
    # 愛心鎖
    pts = []
    for i in range(40):
        t = i / 40 * math.tau
        pts.append((16 * math.sin(t) ** 3 * 0.125, (13 * math.cos(t) - 5 * math.cos(2 * t) - 2 * math.cos(3 * t) - math.cos(4 * t)) * 0.125))
    poly2(pts, 0.9, mat((0.75, 0.06, 0.1), 0.3, 0.3, dirt=0.15), 0.15, (0, -5.9, 6.5), (90, 0, 0))
    ball(0.42, dark(0.03), (0, -6.45, 6.7))
    box(0.36, 0.3, 1.1, dark(0.03), 0.05, (0, -6.4, 6.0))
    text('G', 3.6, g, (0, -1, 10.25), (0, 0, 0), 0.25)
    wire([(-3.5, 0, 10.1), (-3.3, 0, 11.6), (3.3, 0, 11.6), (3.5, 0, 10.1)], 0.3, g)


@item('loot_coins', az=20, el=34)
def _():
    r = random.Random(4)
    def coin(R, m):
        o = [lathe([(R - 0.06, -0.1), (R, -0.06), (R, 0.06), (R - 0.06, 0.1), (R * 0.88, 0.1), (R * 0.86, 0.06), (0, 0.06)], m, 48)]
        o.append(text(r.choice(['壹', '伍', '拾']), R * 1.0, m, (0, 0, 0.06), (0, 0, 0), 0.03))
        o.append(ring(R * 0.72, 0.025, m, (0, 0, 0.07)))
        return o
    ms = [mat((0.42, 0.26, 0.13), 0.42, 1, dirt=0.6, ds=2.5), mat((0.5, 0.48, 0.42), 0.4, 1, dirt=0.6, ds=2.5), mat((0.5, 0.36, 0.15), 0.4, 1, dirt=0.6, ds=2.5)]
    for x, y, n in ((-1.6, 0.8, 7), (1.3, 1.1, 5), (0.2, -1.5, 3)):
        for i in range(n):
            move(coin(1.25, r.choice(ms)), (x + r.uniform(-0.08, 0.08), y + r.uniform(-0.08, 0.08), i * 0.21), (0, 0, r.uniform(-60, 60)))
    move(coin(1.35, ms[1]), (-1.5, -1.6, 1.1), (62, 0, -30))
    move(coin(1.2, ms[0]), (3.0, -1.2, 0.1), (4, 6, 20))


@item('loot_can', az=4, el=18)
def _():
    al = steel(0.55, 0.3, dirt=0.5)
    lathe([(3.6, -5.4), (3.8, -5.3), (3.8, -5.0), (3.65, -4.9), (3.65, 4.9), (3.8, 5.0), (3.8, 5.3), (3.6, 5.4), (3.5, 5.05), (2.6, 5.0), (2.5, 5.1), (0, 5.1)], al, 72)
    def d(g, im):
        W, H = im.size
        g.rectangle((0, 0, W, H), fill=(150, 30, 22))
        g.rectangle((0, H * 0.62, W, H), fill=(222, 200, 150))
        g.ellipse((W / 2 - 150, H * 0.36, W / 2 + 150, H * 0.9), fill=(205, 130, 60))
        for k in range(26):
            x, y = W / 2 + 105 * math.cos(k * 2.4) * (k / 26) ** 0.5, H * 0.63 + 95 * math.sin(k * 2.4) * (k / 26) ** 0.5
            g.ellipse((x - 26, y - 16, x + 26, y + 16), fill=(178, 90, 40), outline=(120, 55, 25), width=3)
        mid(g, W / 2, H * 0.19, '茄汁豆', 130, (250, 235, 200))
        mid(g, W / 2, H * 0.94, '淨重 400 公克', 34, (60, 40, 30))
    wrap(3.68, -4.7, 4.7, label('can', 1300, 540, d, None, 2.5), rough=0.6, coat=0)
    ring(0.75, 0.12, al, (0, -1.6, 5.25), sc=(1, 1.3, 1))


@item('loot_cigs', az=-28, el=26)
def _():
    haven(kit.HAVEN, 'cigarette_pack')


@item('loot_lighter', az=30, el=18)
def _():
    haven(kit.HAVEN, 'vintage_lighter')


@item('loot_liquor', az=5, el=10)
def _():
    g = mat((0.9, 0.97, 0.94), 0.02, glass=1, dirt=0)
    lathe([(0, -11), (3.7, -11), (4.0, -10.6), (4.0, 3), (3.6, 5), (1.6, 7.2), (1.4, 8), (1.4, 10.4)], g, 72)
    lathe([(0, -10.5), (3.65, -10.5), (3.65, 1.8), (0, 1.8)], mat((0.97, 0.99, 1), 0.0, glass=1, dirt=0), 64)
    lathe([(1.65, 9.2), (1.7, 9.4), (1.7, 11.8), (1.5, 12), (0, 12)], mat((0.55, 0.04, 0.03), 0.3, 0.7), 48)
    def d(g, im):
        W, H = im.size
        g.rectangle((0, 0, W, H), fill=(196, 30, 22))
        g.rectangle((22, 22, W - 22, H - 22), outline=(235, 190, 90), width=8)
        mid(g, W / 2, 190, '高粱', 215, (245, 215, 130))
        mid(g, W / 2, 400, '酒', 200, (245, 215, 130))
        mid(g, W / 2, 575, '58 度', 86, (250, 240, 220))
    wrap(4.05, -8.8, 1.6, label('liquor', 620, 680, d, None, 0.8), -78, 78, rough=0.6)


@item('loot_spoon', az=8, el=14, roll=-42)
def _():
    m = SILVER(0.14)
    v, f, n = [], [], 28
    prof = lambda t: (0.55 + 0.35 * abs(t - 0.05) ** 1.5) if t < 0.62 else 0.42 + 1.75 * math.sin(min(1, (t - 0.62) / 0.38) * math.pi) ** 0.62 * (1 if t < 1 else 0)
    N = 90
    for i in range(N + 1):
        t = i / N
        w = max(0.02, prof(t) if t < 0.995 else 0.05)
        if t < 0.05:
            w *= math.sin(t / 0.05 * math.pi / 2)
        cup = math.sin(min(1, max(0, (t - 0.64) / 0.36)) * math.pi)
        for j in range(n + 1):
            x = (j / n * 2 - 1)
            v.append((x * w, 0.9 * cup * (1 - x * x) - 0.8 * math.sin(t * 2.6), -8 + 17 * t))
    for i in range(N):
        for j in range(n):
            a = i * (n + 1) + j
            f.append((a, a + 1, a + n + 2, a + n + 1))
    add(mesh(v, f), m, solid=0.16)
    text('陳', 0.75, dark(0.05), (0, 0.42, -7.0), (90, 0, 0), 0.02)


@item('loot_record', az=16, el=12)
def _():
    def d(g, im):
        W, H = im.size
        for y in range(H):
            k = y / H
            g.line((0, y, W, y), fill=(int(200 - 90 * k), int(120 - 60 * k), int(70 - 20 * k)))
        g.ellipse((120, 130, 440, 450), fill=(238, 196, 120))
        g.ellipse((230, 190, 370, 360), fill=(60, 36, 34))
        g.polygon([(170, H), (215, 395), (385, 395), (430, H)], fill=(60, 36, 34))
        g.ellipse((255, 225, 345, 345), fill=(222, 170, 130))
        g.pieslice((235, 190, 365, 330), 180, 360, fill=(40, 24, 24))
        mid(g, W / 2, 62, '山中夜雨', 84, (250, 236, 205))
        mid(g, W / 2, H - 34, '懷念老歌精選', 40, (250, 236, 205))
    box(31, 0.5, 31, paper((0.5, 0.42, 0.3)), 0.05)
    sheet(30.8, 30.8, label('record', 560, 560, d, None, 3), (0, -0.27, 0), rough=0.45, coat=0.15)
    v = mat((0.012, 0.012, 0.014), 0.22, dirt=0.1, coat=0.6)
    o = [cyl(15, 0.2, v, 0.04, n=128), cyl(5, 0.24, paper((0.6, 0.08, 0.04)), 0.02), cyl(0.4, 0.26, dark(), 0)]
    o += [ring(R / 10, 0.022, v, (0, 0, 0.1), n=160) for R in range(58, 146, 5)]
    move(o, (9.5, 0.6, 1.2), (90, 0, 0))


@item('loot_stamps', az=18, el=40)
def _():
    box(19, 24, 1.8, paper((0.88, 0.84, 0.72)), 0.1, (0.3, 0, 0))
    for z in (-1.05, 1.05):
        box(20, 25, 0.4, LEATHER((0.35, 0.12, 0.1)), 0.15, (0, 0, z))
    cyl(1.25, 25, LEATHER((0.35, 0.12, 0.1)), 0.2, (-9.8, 0, 0), (90, 0, 0))
    text('郵票', 3.6, GOLD(0.3), (0.5, 7.5, 1.3), (0, 0, 0), 0.03)
    r = random.Random(2)
    for i, (x, y, c, s) in enumerate(((-4.5, -1.5, (150, 45, 35), '玉山'), (1.2, -3.5, (40, 80, 130), '鐵道'), (6.0, -0.2, (50, 110, 65), '林場'), (-3.2, -8, (150, 110, 40), '帝雉'), (3.6, -9, (110, 60, 120), '蘭花'))):
        def d(g, im, c=c, s=s):
            W, H = im.size
            g.rectangle((22, 22, W - 22, H - 22), fill=c)
            g.polygon([(22, H - 70), (110, 120), (170, 190), (230, 90), (W - 22, H - 70), (W - 22, H - 22), (22, H - 22)], fill=tuple(int(q * 0.6) for q in c))
            g.ellipse((W - 95, 45, W - 45, 95), fill=(240, 215, 150))
            mid(g, W / 2, H - 45, s, 44, (250, 245, 230))
            for k in range(0, W, 26):
                for yy in (0, H):
                    g.ellipse((k - 8, yy - 8, k + 8, yy + 8), fill=(0, 0, 0, 0))
            for k in range(0, H, 26):
                for xx in (0, W):
                    g.ellipse((xx - 8, k - 8, xx + 8, k + 8), fill=(0, 0, 0, 0))
        sheet(4.6, 5.6, label(f'stamp{i}', 320, 390, d, (240, 236, 224), 0.3), (x, y, 1.33 + i * 0.03), (-90, 0, r.uniform(-18, 18)))


@item('loot_pocketwatch', az=0, el=62)
def _():
    haven(kit.HAVEN, 'vintage_pocket_watch')


@item('loot_camera', az=28, el=20)
def _():
    haven(kit.HAVEN, 'Camera_01', lambda n: 'strap' not in n.lower())


@item('loot_medal', az=10, el=10)
def _():
    m = SILVER(0.24)
    lathe([(0, -0.25), (3.3, -0.25), (3.5, -0.1), (3.5, 0.1), (3.3, 0.25), (3.0, 0.25), (2.9, 0.12), (0, 0.12)], m, 96, (0, 0, -4), (90, 0, 0))
    o = [poly2([((2.0 if k % 2 == 0 else 0.85) * math.sin(k * math.pi / 5), (2.0 if k % 2 == 0 else 0.85) * math.cos(k * math.pi / 5)) for k in range(10)], 0.3, m, 0.06)]
    move(o, (0, -0.2, -3.7))
    text('冠軍', 0.95, m, (0, -0.2, -6.15), (90, 0, 0), 0.06)
    ring(0.55, 0.12, m, (0, 0, -0.1), (90, 0, 0))
    for x, c in ((-1.15, (0.05, 0.1, 0.42)), (0, (0.85, 0.85, 0.82)), (1.15, (0.55, 0.03, 0.03))):
        for s in (-1, 1):
            q = cloth(c, ts=0.4, dirt=0.15)
            wire([(s * 0.2 + x * 0.55, s * 0.1, 0.1), (s * 1.9 + x * 0.9, s * 0.2, 4), (s * 3.0 + x, s * 0.35, 7.6)], 0, q, flat=(1.15, 0.12))


def band(m, stone=False):
    lathe([(0.86, -0.28), (1.0, -0.32), (1.06, -0.2), (1.08, 0), (1.06, 0.2), (1.0, 0.32), (0.86, 0.28), (0.84, 0), (0.86, -0.28)], m, 128, rot=(90, 0, 0))


@item('loot_ring', az=30, el=26)
def _():
    band(GOLD(0.12))
    text('永遠', 0.34, mat((0.25, 0.14, 0.03), 0.5, 1), (0, 0, 0.85), (0, 180, 0), 0.01)


@item('loot_diamond', az=26, el=24)
def _():
    band(mat((0.85, 0.85, 0.86), 0.08, 1, dirt=0.05))
    for k in range(6):
        a = k * math.pi / 3
        wire([(0.18 * math.cos(a), 0.18 * math.sin(a), 1.0), (0.4 * math.cos(a), 0.4 * math.sin(a), 1.35), (0.47 * math.cos(a), 0.47 * math.sin(a), 1.62)], 0.045, mat((0.85, 0.85, 0.86), 0.08, 1, dirt=0.05))
    d = mat((1, 1, 1), 0.0, glass=1, dirt=0)
    d.node_tree.nodes['Principled BSDF'].inputs['IOR'].default_value = 2.2
    o = lathe([(0, 1.02), (0.52, 1.52), (0.52, 1.56), (0.3, 1.74), (0, 1.74)], d, 12)
    for p in o.data.polygons:
        p.use_smooth = False
    # 桌面反射用的亮片，鑽石才會閃
    o = lathe([(0, 1.12), (0.4, 1.5)], mat((0.8, 0.88, 1), 0.02, 1, dirt=0), 8)
    for p in o.data.polygons:
        p.use_smooth = False


@item('loot_bracelet', az=24, el=38)
def _():
    j = mat((0.1, 0.42, 0.2), 0.1, sss=0.8, coat=1, dirt=0.55, ds=0.35)
    ring(3.4, 0.72, j)


@item('loot_drive', az=28, el=30)
def _():
    m = mat((0.03, 0.032, 0.036), 0.4, 0.7, dirt=0.25)
    box(8, 12, 1.6, m, 0.35)
    for i in range(9):
        box(6.6, 0.35, 0.2, m, 0.05, (0, 4.6 - i * 0.7, 0.85))
    def d(g, im):
        mid(g, 250, 70, '加密', 92, (190, 35, 25))
        mid(g, 250, 160, 'AES-256', 58, (40, 40, 40))
        for k in range(38):
            g.rectangle((50 + k * 10.5, 205, 50 + k * 10.5 + (3 if k % 3 else 6), 262), fill=(20, 20, 20))
    sheet(5.6, 3.2, label('drive', 500, 286, d), (0, -3.6, 0.82), (-90, 0, 0))
    ball(0.16, mat((0.1, 1, 0.3), 0.3, glow=12), (3.2, 5.4, 0.82))
    box(2.2, 1.4, 0.7, steel(0.6), 0.1, (0, -6.4, 0))


@item('loot_goldbar', az=30, el=28)
def _():
    m = GOLD(0.22)
    def bar(p): return (p.x * (1 - 0.13 * (p.z + 1)), p.y * (1 - 0.06 * (p.z + 1)), p.z)
    o = box(11, 5.2, 2.4, m, 0)
    for v in o.data.vertices:
        k = 1 - (v.co.z / 2.4 + 0.5) * 0.22
        v.co.x *= 1 - (1 - k) * 0.5
        v.co.y *= k
    q = o.modifiers.new('b', 'BEVEL')
    q.width, q.segments = 0.22, 4
    text('999.9', 1.35, m, (0, 0.6, 1.2), (0, 0, 0), 0.05)
    text('純金 1000g', 0.85, m, (0, -0.8, 1.2), (0, 0, 0), 0.05)


@item('loot_vase', az=10, el=10)
def _():
    haven(kit.HAVEN, 'antique_ceramic_vase_01')


@item('loot_jade', az=12, el=10)
def _():
    j = mat((0.32, 0.55, 0.4), 0.12, sss=0.9, coat=1, dirt=0.5, ds=0.6)
    lathe([(0.8, -0.35), (3.1, -0.35), (3.3, 0), (3.1, 0.35), (0.8, 0.35), (0.7, 0), (0.8, -0.35)], j, 96, rot=(90, 0, 0), bevel=0.06)
    for k in range(3):  # 刻的紋路
        ring(1.95, 0.16, j, (0, -0.33, 0), (90, 0, 0), a0=k * 120, a1=k * 120 + 86)
        a = (k * 120 + 100) * D2R
        ball(0.27, j, (1.95 * math.cos(a), -0.33, 1.95 * math.sin(a)))
    c = cloth((0.6, 0.05, 0.03), dirt=0.1)
    wire([(0.1, 0, 2.6), (0.9, 0.3, 4.5), (0.2, 0, 6.6), (-0.2, 0, 6.6), (-0.9, -0.3, 4.5), (-0.1, 0, 2.6)], 0.14, c)
    ball(0.4, c, (0, 0, 3.7))
    ball(0.42, c, (0, 0, -3.8))
    for k in range(16):
        wire([(0, 0, -3.9), (0.45 * math.cos(k), 0.45 * math.sin(k), -5.2), (0.55 * math.cos(k), 0.55 * math.sin(k), -8)], 0.05, c)


@item('loot_goldore', az=24, el=20)
def _():
    g = mat((0.25, 0.23, 0.21), 0.85, grain=0.8, gs=1.2, dirt=0.5, ds=0.6)
    t = g.node_tree
    b = t.nodes['Principled BSDF']
    n = t.nodes.new('ShaderNodeTexNoise')
    n.inputs['Scale'].default_value = 0.28
    n.inputs['Detail'].default_value = 7
    n.inputs['Distortion'].default_value = 1.4
    co = t.nodes.new('ShaderNodeTexCoord')
    t.links.new(co.outputs['Object'], n.inputs['Vector'])
    r = t.nodes.new('ShaderNodeValToRGB')  # 礦脈：雜訊剛好在中間的地方
    e = r.color_ramp.elements
    e[0].position, e[1].position = 0.455, 0.545
    e[0].color = e[1].color = (0, 0, 0, 1)
    for p in (0.48, 0.52):
        e.new(p).color = (1, 1, 1, 1)
    t.links.new(n.outputs[0], r.inputs[0])
    au = GOLD(0.25).node_tree and t.nodes.new('ShaderNodeBsdfPrincipled')
    au.inputs['Base Color'].default_value = (0.95, 0.6, 0.14, 1)
    au.inputs['Metallic'].default_value = 1
    au.inputs['Roughness'].default_value = 0.28
    mx = t.nodes.new('ShaderNodeMixShader')
    t.links.new(r.outputs[0], mx.inputs[0])
    t.links.new(b.outputs[0], mx.inputs[1])
    t.links.new(au.outputs[0], mx.inputs[2])
    t.links.new(mx.outputs[0], next(q for q in t.nodes if q.type == 'OUTPUT_MATERIAL').inputs[0])
    ball(4, g, sc=(1.25, 0.95, 0.9), wob=1.5, ws=0.3, seed=3)
    ball(1.6, g, (4.6, -2.6, -2.4), wob=0.7, ws=0.7, seed=9)


@item('loot_ingot', az=16, el=22)
def _():
    m = GOLD(0.16)
    def boat(p, a):
        k = abs(math.cos(a)) ** 2.2
        z = p.z + (3.1 * k if p.z > 0 else 0.5 * k)
        return Vector((p.x * 1.75, p.y * 0.95, z))
    lathe([(0, -1.6), (1.9, -1.6), (2.4, -1.2), (3.1, 0.6), (3.25, 1.5), (3.0, 1.7), (2.3, 1.0), (0, 0.9)], m, 128, warp=boat)
    ball(1.9, m, (0, 0, 1.0), (1.15, 0.9, 1.0))
    text('福', 1.6, m, (0, -2.62, -0.1), (68, 0, 0), 0.08)


@item('loot_phone', az=20, el=20, roll=-10)
def _():
    box(7, 0.8, 14.6, mat((0.03, 0.03, 0.034), 0.3, 0.8), 0.35)
    def d(g, im):
        W, H = im.size
        for y in range(H):
            k = y / H
            g.line((0, y, W, y), fill=(int(16 + 30 * k), int(44 + 50 * k), int(60 + 40 * k)))
        g.polygon([(0, H), (0, 640), (120, 520), (230, 640), (340, 470), (W, 620), (W, H)], fill=(12, 28, 26))
        mid(g, W / 2, 190, '03:17', 130, (240, 245, 245))
        mid(g, W / 2, 285, '無服務', 38, (200, 210, 210))
        r = random.Random(5)
        for k in range(15):  # 裂痕
            a = r.uniform(0, 6.28)
            x, y = 330, 330
            for _ in range(7):
                nx, ny = x + math.cos(a) * 60, y + math.sin(a) * 60
                g.line((x, y, nx, ny), fill=(225, 235, 235), width=2)
                x, y = nx, ny
                a += r.uniform(-0.45, 0.45)
    sheet(6.5, 14, label('phone', 450, 970, d, None, 0), (0, -0.41, 0), rough=0.08, coat=1, glow=0.9)


@item('loot_laptop', az=28, el=26)
def _():
    haven(kit.HAVEN, 'classic_laptop')


@item('loot_luxwatch', az=16, el=22)
def _():
    s, g = steel(0.72, 0.16, dirt=0.1), GOLD(0.14)
    lathe([(0, -0.55), (1.95, -0.55), (2.15, -0.3), (2.15, 0.3), (2.0, 0.45)], s, 96, rot=(90, 0, 0), bevel=0.03)
    lathe([(1.62, 0.42), (2.05, 0.42), (2.0, 0.66), (1.68, 0.7), (1.62, 0.42)], g, 60, rot=(90, 0, 0), warp=lambda p, a: Vector((p.x * (1 + 0.012 * math.sin(a * 60)), p.y * (1 + 0.012 * math.sin(a * 60)), p.z)))
    cyl(1.66, 0.1, mat((0.01, 0.035, 0.09), 0.25, 0.6, dirt=0.05), 0, (0, -0.42, 0), (90, 0, 0), n=96)
    for k in range(12):
        a = k * math.pi / 6
        box(0.1, 0.08, 0.32 if k % 3 else 0.42, g, 0.02, (1.34 * math.sin(a), -0.5, 1.34 * math.cos(a)), (0, k * 30, 0))
    for L, w, a in ((0.8, 0.13, 305), (1.15, 0.09, 60), (1.25, 0.03, 200)):
        q = a * D2R
        box(w, 0.05, L, g, 0.01, (L / 2 * math.sin(q), -0.53, L / 2 * math.cos(q)), (0, a, 0))
    cyl(1.62, 0.06, mat((1, 1, 1), 0.0, glass=1, dirt=0), 0, (0, -0.66, 0), (90, 0, 0), n=96)
    cyl(0.28, 0.5, g, 0.05, (2.35, 0, 0), (0, 90, 0))
    for sgn in (1, -1):  # 錶帶：一節一節繞到後面
        for i in range(11):
            a = (30 + i * 13.6) * D2R
            R = 3.1
            y, z = R - 0.3 - R * math.cos(a), R * math.sin(a) * 1.06
            for x, w, m in ((-0.95, 0.66, s), (0, 1.1, g), (0.95, 0.66, s)):
                k = 1 - 0.018 * i
                box(w * k, 0.36, 0.66, m, 0.09, (x * k, y, sgn * z), (-sgn * math.degrees(a), 0, 0))


@item('loot_jewelry', az=22, el=30)
def _():
    v = mat((0.3, 0.02, 0.05), 0.95, grain=0.3, gs=9, dirt=0.3)
    box(15, 11, 4.4, LEATHER((0.35, 0.1, 0.12)), 0.5)
    box(13.8, 9.8, 0.6, v, 0.2, (0, 0, 2.2))
    move([box(15, 11, 2.4, LEATHER((0.35, 0.1, 0.12)), 0.5), box(13.8, 9.8, 0.4, v, 0.15, (0, 0, -1.15))], (0, 6.6, 7.4), (74, 0, 0))
    r = 0.42
    pearl = mat((0.88, 0.84, 0.76), 0.14, coat=1, dirt=0.03)
    for i in range(30):
        a = i / 30 * 2 * math.pi
        ball(r, pearl, (3.9 * math.cos(a) - 1.2, 2.9 * math.sin(a), 2.95))
    for x in (4.6, 5.9):
        ring(0.55, 0.09, GOLD(0.12), (x, -1.6, 2.75), (12, 0, 20))
        ball(0.36, mat((0.02, 0.3, 0.12), 0.02, glass=0.6, coat=1, dirt=0), (x, -2.4, 2.85))
    ball(0.75, mat((0.5, 0.01, 0.02), 0.02, glass=0.6, coat=1, dirt=0), (-1.2, -2.9, 3.0), (1, 1.2, 0.6))
    ring(0.86, 0.13, GOLD(0.12), (-1.2, -2.9, 2.9), sc=(1, 1.2, 1))


@item('loot_art', az=26, el=30, roll=18)
def _():
    c = mat((0.6, 0.52, 0.38), 0.9, tex='cloth', ts=0.16)
    for R in (3.1, 2.8, 2.5, 2.2):
        lathe([(R, -17), (R, 17)], c, 72, cap=False)
    def d(g, im):
        W, H = im.size
        for y in range(H):
            k = y / H
            g.line((0, y, W, y), fill=(int(205 - 80 * k), int(170 - 50 * k), int(110 - 20 * k)))
        r = random.Random(8)
        for k in range(5):
            c = (int(120 - 22 * k), int(120 - 14 * k), int(95 - 16 * k))
            pts = [(0, H)] + [(x, H * (0.35 + 0.12 * k) + r.uniform(-34, 34)) for x in range(0, W + 1, 60)] + [(W, H)]
            g.polygon(pts, fill=c)
        for k in range(60):
            x, y, h = r.uniform(0, W), r.uniform(H * 0.62, H), r.uniform(60, 130)
            g.polygon([(x, y - h), (x - h * 0.24, y), (x + h * 0.24, y)], fill=(int(r.uniform(28, 50)), int(r.uniform(52, 76)), 40))
        im.paste(im.filter(ImageFilter.ModeFilter(7)))
    p = label('art', 900, 560, d, None, 0)
    wrap(3.16, -16, 16, p, -110, 110, rough=0.35, coat=0.3)
    for z in (-10, 10):
        ring(3.25, 0.22, cloth((0.55, 0.06, 0.04)), (0, 0, z))


@item('loot_bearbile', az=14, el=12)
def _():
    ball(3.4, mat((0.09, 0.12, 0.03), 0.16, sss=0.5, coat=1, dirt=0.6, ds=0.5), (0, 0, -1.6), (0.92, 0.85, 1.35), wob=0.35, ws=0.4)
    lathe([(0.9, 0), (0.55, 1.6), (0.7, 3.2)], mat((0.3, 0.12, 0.08), 0.3, sss=0.4, coat=0.6), 32, (0, 0, 2.4))
    ring(0.75, 0.22, cloth((0.7, 0.62, 0.45)), (0, 0, 4.2))
    wire([(0.6, -0.4, 4.2), (1.8, -0.8, 4.8), (2.4, -0.6, 3.6)], 0.14, cloth((0.7, 0.62, 0.45)))


# ---------- 材料 ----------
def screw(L=4, nut=False):
    m = mat(random.choice([(0.4, 0.3, 0.22), (0.42, 0.4, 0.38), (0.36, 0.2, 0.1)]), 0.5, 1, dirt=0.6, ds=1.6)
    o = [lathe([(0.95, 0), (0.95, 0.65)], m, 6, bevel=0.08)]
    prof = []
    for i in range(int(L / 0.16)):
        prof += [(0.4, 0.65 + i * 0.16), (0.5, 0.73 + i * 0.16)]
    o.append(lathe(prof, m, 24))
    return o


@item('loot_screws', az=20, el=34)
def _():
    random.seed(3)
    r = random.Random(3)
    for i in range(13):
        a = i * 2.4
        q = 0.75 * i ** 0.62
        move(screw(r.uniform(2.6, 4.6)), (q * math.cos(a), q * math.sin(a), 0.6 + max(0, 2.4 - q) * 0.7), (r.uniform(70, 100), r.uniform(-14, 14), r.uniform(0, 360)))
    for x, y, z, a in ((3.4, -3.2, 0.5, 8), (-3.7, -3.0, 0.5, 20), (0.3, -4.4, 0.5, 40)):
        m = mat((0.45, 0.4, 0.34), 0.45, 1, dirt=0.6, ds=1.6)
        o = lathe([(0.55, -0.4), (1.1, -0.4), (1.1, 0.4), (0.55, 0.4), (0.55, -0.4)], m, 6, (x, y, z), (r.uniform(-9, 9), 0, a), bevel=0.06)


@item('loot_tape', az=30, el=30)
def _():
    m = mat((0.32, 0.33, 0.34), 0.35, 0.35, dirt=0.25, grain=0.12, gs=8)
    lathe([(3.9, -2.4), (5.6, -2.4), (5.6, 2.4), (3.9, 2.4), (3.9, -2.4)], m, 96, rot=(80, 0, 0), bevel=0.06)
    lathe([(3.8, -2.45), (3.95, -2.45), (3.95, 2.45), (3.8, 2.45), (3.8, -2.45)], paper((0.55, 0.4, 0.25)), 96, rot=(80, 0, 0))
    for R in (4.3, 4.7, 5.1):
        ring(R, 0.02, mat((0.1, 0.1, 0.1), 0.6), (0, -2.4, 0.42), (80, 0, 0))
    box(0.15, 4.7, 4.2, m, 0.03, (5.6, 0, -2.0), (10, 6, 0))


@item('loot_battery', az=22, el=20)
def _():
    def one():
        o = [lathe([(1.4, -2.9), (1.62, -2.7), (1.62, 2.6), (1.4, 2.8), (0.6, 2.8), (0.6, 3.15), (0, 3.15)], steel(0.6, 0.25), 56, bevel=0.03)]
        def d(g, im):
            W, H = im.size
            g.rectangle((0, 0, W, H), fill=(28, 28, 30))
            g.rectangle((0, 0, W, 150), fill=(196, 116, 40))
            mid(g, W / 2, 290, '強力', 130, (235, 235, 230))
            mid(g, W / 2, 420, '1.5V', 90, (196, 116, 40))
            for x in (W * 0.1, W * 0.9):
                mid(g, x, 75, '＋', 90, (30, 30, 30))
        o.append(wrap(1.64, -2.6, 2.5, label('battery', 1000, 500, d, None, 2), rough=0.35, coat=0.4))
        return o
    move(one(), (-1.8, 0.7, 0), (0, 0, -8))
    move(one(), (1.8, 0.9, 0), (0, 0, 18))
    move(one(), (0.2, -2.4, -1.3), (0, 90, 8))


@item('loot_radio', az=24, el=36)
def _():
    haven(kit.HAVEN, 'circuit_board')


def pelt(col, long):
    # 毛皮：四隻腳攤平的形狀長滿毛（毛的長度不跟著縮放，所以直接做成差不多一公尺大）
    n, R = 72, 14
    pts = []
    for i in range(n):
        a = i / n * 2 * math.pi
        r = 0.34 + 0.2 * max(0, math.cos(4 * a + math.pi)) ** 1.6 + 0.1 * max(0, math.cos(a - math.pi / 2)) ** 14 + 0.008 * math.sin(a * 13)
        pts.append((r * math.cos(a) * 0.86, r * math.sin(a)))
    v, f = [(0, 0, 0.03)], []
    for j in range(1, R + 1):
        for x, y in pts:
            k = j / R
            v.append((x * k, y * k, 0.03 * math.cos(k * 1.5) + 0.02 * math.sin(x * k * 17) * k + 0.015 * math.sin(y * k * 13)))
    for i in range(n):
        f.append((0, 1 + i, 1 + (i + 1) % n))
    for j in range(R - 1):
        for i in range(n):
            a, b = 1 + j * n + i, 1 + j * n + (i + 1) % n
            f.append((a, a + n, b + n, b))
    m = mat(col, 0.55, dirt=0.75, ds=9)
    o = add(mesh(v, f), m)
    if o.data.polygons[0].normal.z < 0:
        o.data.flip_normals()
    bpy.context.view_layer.objects.active = o
    o.modifiers.new('h', 'PARTICLE_SYSTEM')
    p = o.particle_systems[0].settings
    p.type = 'HAIR'
    p.count = 14000
    p.use_advanced_hair = True
    p.hair_length = long
    p.normal_factor = 0.012
    p.object_align_factor = (0, -0.03, 0)
    p.factor_random = 0.008
    p.child_type = 'INTERPOLATED'
    p.child_percent = p.rendered_child_count = 5
    p.root_radius, p.tip_radius, p.radius_scale = 0.35, 0.05, 0.004


ITEMS['loot_hide'] = (lambda: pelt((0.16, 0.1, 0.055), 0.05), dict(az=10, el=52, roll=-14, pad=0.09))
ITEMS['loot_bearpelt'] = (lambda: pelt((0.035, 0.022, 0.015), 0.085), dict(az=10, el=52, roll=-14, pad=0.12))


@item('loot_powder', az=6, el=18)
def _():
    m = mat((0.1, 0.13, 0.08), 0.45, 0.5, dirt=0.5, ds=0.5)
    lathe([(4.6, -7), (4.8, -6.8), (4.8, 5.6), (4.5, 6.2), (3.0, 6.9), (3.0, 7.2)], m, 72)
    lathe([(3.3, 7.1), (3.35, 7.3), (3.35, 9), (3.1, 9.2), (0, 9.2)], poly((0.5, 0.05, 0.03)), 48, bevel=0.05)
    def d(g, im):
        W, H = im.size
        g.rectangle((0, 0, W, 90), fill=(190, 45, 25))
        mid(g, W / 2, 45, '危險　易燃', 60, (250, 240, 220))
        mid(g, W / 2, 200, '無煙火藥', 118, (30, 30, 30))
        mid(g, W / 2, 310, '500 公克', 54, (80, 70, 60))
        g.polygon([(W / 2, 350), (W / 2 - 60, 460), (W / 2 + 60, 460)], outline=(190, 45, 25), width=10)
        mid(g, W / 2, 428, '！', 60, (190, 45, 25))
    wrap(4.84, -5.8, 4.4, label('powder', 620, 480, d, (225, 214, 186), 2), -88, 88, rough=0.8)


@item('loot_core', az=24, el=40)
def _():
    box(10, 7, 2.2, poly((0.05, 0.055, 0.06)), 0.4)
    box(9.2, 6.2, 0.5, mat((0.02, 0.02, 0.022), 0.95, grain=0.5, gs=6), 0.1, (0, 0, 1.0))
    t = steel(0.3, 0.16, dirt=0.1)
    for i in range(7):
        for j in range(2):
            lathe([(0.42, -1.2), (0.45, -1.1), (0.45, 0.7), (0.25, 1.4), (0, 1.75)], t, 32, (-3.7 + i * 1.23, 1.5 - j * 2.9, 1.5), (-90, 0, 0))


@item('loot_cloth', az=26, el=30)
def _():
    for i in range(6):
        box(14 - i * 0.15, 10, 0.95, cloth((1.55, 1.5, 1.38), dirt=0.12), 0.42, (0, 0.05 * i, i * 0.93), (0, 0, (i * 37) % 5 - 2), wob=0.28, cuts=8, seed=i)
    m = cloth((0.35, 0.45, 0.6), dirt=0.1)
    box(14.1, 0.5, 0.5, m, 0.1, (0, -5.0, 2.7))


@item('loot_alcohol', az=5, el=12)
def _():
    p = mat((0.75, 0.85, 0.95), 0.12, glass=0.85, dirt=0)
    lathe([(0, -8), (3.6, -8), (3.9, -7.6), (3.9, 4), (3.4, 5.6), (1.5, 7), (1.5, 8)], p, 72)
    lathe([(0, -7.6), (3.55, -7.6), (3.55, 2.4), (0, 2.4)], mat((0.7, 0.86, 1), 0, glass=1, dirt=0), 60)
    lathe([(1.75, 7.2), (1.8, 7.4), (1.8, 9.6), (1.6, 9.8), (0, 9.8)], poly((0.05, 0.2, 0.55)), 48, bevel=0.04)
    def d(g, im):
        W, H = im.size
        g.rectangle((0, 0, W, 120), fill=(25, 80, 160))
        mid(g, W / 2, 60, '藥用', 78, (250, 250, 250))
        mid(g, W / 2, 235, '酒精', 170, (25, 80, 160))
        mid(g, W / 2, 385, '75%', 120, (200, 40, 30))
        mid(g, W / 2, 485, '外用・禁止飲用', 46, (60, 60, 60))
    wrap(3.94, -6.4, 3.2, label('alcohol', 620, 530, d, (240, 240, 236), 0.5), -88, 88, rough=0.5)


@item('loot_herb', az=20, el=16, roll=24)
def _():
    r = random.Random(6)
    for i in range(46):
        a, q = r.uniform(0, 6.28), r.uniform(0.2, 1)
        x, y = q * math.cos(a), q * math.sin(a) * 0.7
        g = mat(random.Random(i).choice([(0.13, 0.2, 0.045), (0.2, 0.24, 0.07), (0.28, 0.24, 0.09)]), 0.75, dirt=0.4)
        top = (x * 4.6 + r.uniform(-0.6, 0.6), y * 3.6, r.uniform(7, 11))
        wire([(x * 1.4, y * 1.2, -9 + r.uniform(-1, 1)), (x * 0.9, y * 0.8, -2), (x * 2.2, y * 1.8, 4), top], 0.11, g)
        for k in range(6):
            t = 0.2 + k * 0.14
            c = Vector((x * (1.2 + 3.4 * t), y * (1 + 2.7 * t), 1 + t * 9))
            L, w = r.uniform(1.5, 2.6), r.uniform(0.35, 0.6)
            v = [(0, 0, 0), (w, 0.12, L * 0.4), (0, 0.3, L), (-w, 0.12, L * 0.4)]
            put(add(mesh(v, [(0, 1, 2, 3)]), g), c, (r.uniform(-60, 60), r.uniform(-70, 70), r.uniform(0, 360)))
    s = cloth((0.75, 0.62, 0.42))
    for z in (-2.6, -2.2, -1.8, -1.4):
        ring(1.12, 0.22, s, (0, 0, z), sc=(1, 0.88, 1))
    wire([(1, -0.8, -2), (2.4, -1.6, -1.6), (2.7, -1.2, -4)], 0.18, s)


@item('loot_chem', az=18, el=16)
def _():
    g = mat((0.32, 0.13, 0.03), 0.03, glass=0.95, dirt=0)
    lathe([(0, -6), (3.6, -6), (4, -5.6), (4, 3), (3.4, 4.4), (2.8, 4.8), (2.8, 5.6)], g, 72)
    lathe([(0, -5.6), (3.6, -5.6), (3.6, 0.6), (2, 1.2), (0, 1.5)], mat((0.8, 0.78, 0.7), 0.95, grain=0.7, gs=3, dirt=0.05), 64)
    lathe([(3.1, 5), (3.2, 5.2), (3.2, 7.2), (3.0, 7.4), (0, 7.4)], poly((0.03, 0.03, 0.035)), 60, bevel=0.05)
    def d(g, im):
        g.rectangle((14, 14, 406, 246), outline=(60, 60, 60), width=5)
        for y in (80, 140, 200):
            g.line((50, y, 370, y), fill=(120, 120, 120), width=3)
    wrap(4.04, -4.2, 0.6, label('chem', 420, 260, d, (222, 212, 184), 3), -62, 62, rough=0.85)


@item('loot_gland', az=16, el=20)
def _():
    m = mat((0.12, 0.42, 0.1), 0.15, sss=0.6, coat=1, dirt=0.6, ds=0.6, glow=0.25)
    for x, y, z, r in ((0, 0, 0, 3), (2.6, -0.6, 0.8, 2), (-2.4, 0.3, 1.0, 1.9), (0.6, -1.4, 2.6, 1.6), (-1.4, -1.2, -2.0, 1.7)):
        ball(r, m, (x, y, z), wob=0.4, ws=0.6, seed=x)
    for k in range(5):
        wire([(k - 2, 0, 2.5), (k * 1.5 - 3, -0.4, 5), (k * 1.7 - 3.4, 0.5, 6.4)], 0.28, mat((0.4, 0.06, 0.05), 0.2, coat=1, sss=0.4), taper=lambda t: 1 - 0.7 * t)


@item('loot_mycel', az=20, el=24)
def _():
    r = random.Random(7)
    ball(4, mat((0.07, 0.055, 0.045), 0.95, grain=0.8, gs=2), (0, 0, -1.6), (1.2, 1, 0.45), wob=0.8, ws=0.4)
    m = mat((0.25, 0.9, 0.45), 0.4, sss=0.5, glow=0.9, dirt=0.2)
    for i in range(34):
        a, q = r.uniform(0, 6.28), 3.6 * r.random() ** 0.6
        x, y, h = q * math.cos(a) * 1.1, q * math.sin(a), r.uniform(1.6, 5) * (1.15 - q / 5)
        wire([(x, y, -1), (x * 1.08, y * 1.05, h * 0.5), (x * 1.2 + r.uniform(-0.3, 0.3), y * 1.1, h)], 0.13, m)
        lathe([(0.75, 0), (0.7, 0.12), (0.4, 0.4), (0, 0.5)], m, 24, (x * 1.2, y * 1.1, h), sc=r.uniform(0.5, 1.1))


@item('loot_chip', az=26, el=44)
def _():
    box(8, 8, 0.5, mat((0.02, 0.12, 0.06), 0.4, coat=0.4), 0.06)
    box(5, 5, 0.6, steel(0.55, 0.3, dirt=0.15), 0.15, (0, 0, 0.5))
    text('MX-77', 0.95, dark(0.05), (0, 0.4, 0.81), (0, 0, 0), 0.005)
    text('軍規', 0.8, dark(0.05), (0, -0.9, 0.81), (0, 0, 0), 0.005)
    g = GOLD(0.2)
    for i in range(14):
        for s in (-1, 1):
            box(0.28, 0.9, 0.12, g, 0.02, (-3.4 + i * 0.52, s * 3.6, 0.28))
            box(0.9, 0.28, 0.12, g, 0.02, (s * 3.6, -3.4 + i * 0.52, 0.27)) if 2 < i < 11 else None


@item('loot_mistheart', az=18, el=10)
def _():
    m = mat((0.07, 0.1, 0.14), 0.14, sss=0.35, coat=1, dirt=0.75, ds=0.5, grain=0.25, gs=0.9)
    ball(4, m, (0, 0, 0), (0.95, 0.8, 1.15), wob=0.8, ws=0.32, seed=2)
    ball(2.4, m, (1.8, -0.4, 2.2), (1, 0.9, 1), wob=0.5, ws=0.5, seed=5)
    ball(2.3, mat((0.55, 0.85, 1), 0.3, glow=0.9, dirt=0.7, ds=0.5), (-0.5, -1.35, 0.1), (1, 0.8, 1.2), wob=0.6, ws=0.6)
    t = mat((0.2, 0.22, 0.27), 0.18, sss=0.3, coat=1)
    for pts in ([(0.4, 0, 3.6), (0.2, 0, 5.6), (-1.6, 0, 7.2)], [(2, 0, 3.8), (2.9, 0, 5.6), (4.4, 0, 6.2)], [(-1.8, 0, 2.8), (-3.2, 0, 4.4), (-4.6, 0, 4.4)]):
        wire(pts, 0.95, t, taper=lambda q: 1 - 0.25 * q)
    for k in range(7):  # 發光的血管
        a = k * 0.9
        wire([(-0.5 + 2.0 * math.cos(a), -2.6, 0.1 + 2.2 * math.sin(a)), (-0.4 + 3.0 * math.cos(a + 0.3), -2.5, 3.2 * math.sin(a + 0.3)), (3.6 * math.cos(a + 0.2), -1.3, 4.2 * math.sin(a + 0.2))], 0.13, mat((0.35, 0.7, 1), 0.3, glow=1.3), taper=lambda q: 1 - 0.8 * q)


# ---------- 鑰匙 ----------
def key(tag, col, m, old=False, card=False):
    def go():
        if card:
            box(8.6, 0.25, 5.4, poly((0.75, 0.76, 0.76), 0.3), 0.1)
            def d(g, im):
                W, H = im.size
                g.rectangle((0, 0, W, 110), fill=(20, 60, 120))
                mid(g, W / 2, 55, '門禁卡', 70, (245, 245, 245))
                mid(g, W * 0.62, 240, tag, 120, (30, 30, 30))
                g.rectangle((50, 170, 170, 290), fill=(200, 165, 70))
                for k in range(3):
                    g.line((50, 200 + k * 30, 170, 200 + k * 30), fill=(120, 90, 30), width=4)
            sheet(8.4, 5.2, label('key_' + tag, 680, 420, d, (236, 236, 230), 1), (0, -0.14, 0), rough=0.3, coat=0.4)
            ring(1.6, 0.13, steel(0.6), (-3.4, 0, 3.8), (90, 0, 0))
            return
        k = m()
        if old:  # 老式的長鑰匙
            ring(1.7, 0.36, k, (0, 0, 5.4), (90, 0, 0), (1.15, 1, 1))
            cyl(0.42, 9.6, k, 0.06, (0, 0, -1.1))
            for z in (3.3, 2.6, -4.2):
                ring(0.5, 0.2, k, (0, 0, z))
            box(2.2, 0.5, 0.8, k, 0.06, (1.2, 0, -5.4))
            box(1.6, 0.5, 0.7, k, 0.06, (0.95, 0, -4.0))
            box(0.7, 0.5, 2, k, 0.06, (0.6, 0, -4.7))
        else:
            hole = [(0.5 * math.cos(a * 0.35), 0.5 * math.sin(a * 0.35) + 5.9) for a in range(18)]
            head = [(1.9 * math.cos(a * math.pi / 14) * 1.0, 1.7 * math.sin(a * math.pi / 14) + 5) for a in range(-3, 18)]
            teeth = [(-0.6, 4.4), (-0.6, -5.2), (0, -5.9), (0.55, -5.2), (0.2, -4.6), (0.55, -4.1), (0.55, -3.6), (0.1, -3.1), (0.55, -2.5), (0.3, -2.0), (0.6, -1.5), (0.6, -0.8), (0.25, -0.3), (0.65, 0.3), (0.65, 4.4)]
            poly2(head, 0.36, k, 0.06, holes=[hole])
            poly2(teeth, 0.34, k, 0.05)
            box(0.2, 0.42, 8, mat((0.05, 0.05, 0.05), 0.6, 0.6), 0.03, (-0.15, 0, -0.9))
        ring(1.5, 0.12, steel(0.6), (0.9, 0, 7.4), (80, 0, 20))
        # 牌子
        o = [box(3.6, 0.35, 6.2, poly(col, 0.4), 0.35)]
        def d(g, im):
            W, H = im.size
            s = tag if len(tag) <= 3 else tag[:2] + '\n' + tag[2:]
            g.multiline_text((W / 2, H / 2), '\n'.join(tag) if len(tag) <= 3 else s, font=F(118 if len(tag) == 2 else 100 if len(tag) == 3 else 130), fill=(30, 28, 26), anchor='mm', align='center', spacing=6)
        o.append(sheet(2.9, 4.2, label('key_' + tag, 290, 420, d, (232, 226, 206), 1.5), (0, -0.19, -0.6)))
        o.append(cyl(0.35, 0.4, dark(), 0.02, (0, -0.02, 2.4), (90, 0, 0)))
        move(o, (3.6, -0.5, 3.8), (0, -24, 0))
    return go


K = dict(az=14, el=12)
IRON = lambda: mat((0.2, 0.18, 0.17), 0.5, 1, dirt=0.6, ds=1.2)
OLDBRASS = lambda: mat((0.42, 0.28, 0.11), 0.36, 1, dirt=0.6, ds=1.2)
for id_, a in {
    'key_radar': ('機房', (0.04, 0.16, 0.42), lambda: steel(0.6)), 'key_bunker': ('炸藥庫', (0.5, 0.05, 0.03), IRON, True), 'key_sanatorium': ('院長室', (0.55, 0.5, 0.38), OLDBRASS, True),
    'key_office': ('工頭', (0.6, 0.32, 0.03), lambda: steel(0.55)), 'key_magazine': ('火藥庫', (0.6, 0.06, 0.03), IRON, True), 'key_tunnel': ('坑道', (0.6, 0.45, 0.04), IRON),
    'key_shrine': ('偏殿', (0.35, 0.03, 0.03), OLDBRASS, True), 'key_armory': ('軍械室', (0.03, 0.04, 0.09), lambda: steel(0.65)), 'key_pharmacy': ('藥局', (0.7, 0.7, 0.66), lambda: steel(0.6)),
    'key_server': ('機房', (0, 0, 0), None, False, True), 'key_sewer': ('下水道', (0.1, 0.22, 0.12), IRON, True), 'key_subway': ('捷運', (0.03, 0.2, 0.5), lambda: steel(0.6)),
}.items():
    ITEMS[id_] = (key(*a), K)
