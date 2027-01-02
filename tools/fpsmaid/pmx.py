# 讀 MMD 的模型檔（.pmx 2.0）：頂點、面、材質、骨頭、表情。只讀要用的，剛體、關節不讀
import struct
import numpy as np


def load(path):
    b = open(path, 'rb').read()
    assert b[:4] == b'PMX ', '不是 PMX'
    o = 4

    def rd(f):
        nonlocal o
        v = struct.unpack_from('<' + f, b, o)
        o += struct.calcsize('<' + f)
        return v if len(v) > 1 else v[0]

    ver = rd('f')
    g = [rd('B') for _ in range(rd('B'))]
    enc, extra = ('utf-16-le' if g[0] == 0 else 'utf-8'), g[1]

    def text():
        nonlocal o
        n = rd('i')
        s = b[o:o + n].decode(enc, 'replace')
        o += n
        return s

    def idx(size, vert=False):
        return rd({1: 'B' if vert else 'b', 2: 'H' if vert else 'h', 4: 'i'}[size])

    vi, ti, mi, bi, moi = g[2:7]
    for _ in range(4):
        text()
    n = rd('i')
    P, N, U = np.zeros((n, 3)), np.zeros((n, 3)), np.zeros((n, 2))
    BI, BW = np.zeros((n, 4), int), np.zeros((n, 4))
    for i in range(n):
        a = rd('8f')
        P[i], N[i], U[i] = a[:3], a[3:6], a[6:8]
        if extra:
            rd(f'{4 * extra}f')
        t = rd('B')
        if t == 0:
            BI[i, 0], BW[i, 0] = idx(bi), 1
        elif t in (1, 3):
            BI[i, 0], BI[i, 1] = idx(bi), idx(bi)
            w = rd('f')
            BW[i, :2] = w, 1 - w
            if t == 3:
                rd('9f')
        else:
            BI[i] = [idx(bi) for _ in range(4)]
            BW[i] = rd('4f')
        rd('f')
    F = np.array([idx(vi, True) for _ in range(rd('i'))]).reshape(-1, 3)
    tex = [text() for _ in range(rd('i'))]
    mats = []
    for _ in range(rd('i')):
        name = text()
        text()
        rd('11f')
        rd('B')
        rd('5f')
        t = idx(ti)
        idx(ti)
        rd('B')
        if rd('B'):
            rd('B')
        else:
            idx(ti)
        text()
        mats.append((name, tex[t], rd('i') // 3))
    bones = []
    for _ in range(rd('i')):
        name = text()
        text()
        pos = rd('3f')
        par = idx(bi)
        rd('i')
        fl = rd('H')
        idx(bi) if fl & 1 else rd('3f')
        if fl & 0x300:
            idx(bi)
            rd('f')
        if fl & 0x400:
            rd('3f')
        if fl & 0x800:
            rd('6f')
        if fl & 0x2000:
            rd('i')
        if fl & 0x20:
            idx(bi)
            rd('i')
            rd('f')
            for _ in range(rd('i')):
                idx(bi)
                if rd('B'):
                    rd('6f')
        bones.append((name, pos, par))
    morphs = {}
    for _ in range(rd('i')):
        name = text()
        text()
        rd('B')
        t = rd('B')
        got = []
        for _ in range(rd('i')):
            if t == 1:
                got.append((idx(vi, True), rd('3f')))
            elif t == 0:
                idx(moi)
                rd('f')
            elif t == 2:
                idx(bi)
                rd('7f')
            elif 3 <= t <= 7:
                idx(vi, True)
                rd('4f')
            elif t == 8:
                idx(mi)
                rd('B')
                rd('28f')
            else:
                raise ValueError(f'表情的種類 {t} 沒有支援')
        if t == 1:
            morphs[name] = got
    return dict(ver=ver, P=P, N=N, U=U, BI=BI, BW=BW, F=F, mats=mats, bones=bones, morphs=morphs)
