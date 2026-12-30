# 物品圖第二步：每一種物品拍一張照（見 README 的「開發者工具」）
# 用法：python render.py <export.mjs 的資料夾> <Poly Haven 模型的資料夾> <輸出資料夾> [物品 id…]
import os, sys, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import kit
from items import ITEMS, GUNS

mesh, haven, out = sys.argv[1:4]
only = sys.argv[4:]
os.makedirs(out, exist_ok=True)
kit.MESH, kit.HAVEN, kit.OUT = mesh, haven, out


def take(name, w, h, build, cam):
    if only and name not in only:
        return
    p = f'{out}/{name}.png'
    if not only and os.path.exists(p):
        return
    t = time.time()
    kit.reset()
    kit._mats.clear()
    kit.studio(f'{haven}/studio.hdr', 1.15 if name.split('.')[0] in GUNS else 0.75)  # 槍幾乎全黑：環境光亮一點，深色的格子上才看得清楚
    build()
    kit.shoot(p, w, h, **cam)
    print(f'{name} {time.time() - t:.1f}s', flush=True)


jobs = []
for i, (id_, (build, cam)) in enumerate(ITEMS.items()):
    jobs.append((id_, 256, 256, build, cam))
for id_ in GUNS:
    jobs.append((id_, 256, 256, lambda id_=id_: kit.game(mesh, id_), dict(az=100, el=12, roll=38, pad=0.04)))
    jobs.append((f'{id_}.wide', 768, 272, lambda id_=id_: kit.game(mesh, id_), dict(az=100, el=10, pad=0.04)))
k, n = (int(v) for v in os.environ.get('PART', '0/1').split('/'))
for j in jobs[k::n]:
    take(*j)
