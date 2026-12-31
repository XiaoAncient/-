# 物品圖第二步：每一種物品算出「畫圖要用的資料」——每個點的顏色、面朝哪裡、多遠、是哪個零件（見 README 的「開發者工具」）
# 用法：python render.py <export.mjs 的資料夾> <Poly Haven 模型的資料夾> <輸出資料夾> [物品 id…]    PART=0/3 只算其中三分之一
import os, sys, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
import kit
from items import ITEMS, GUNS

mesh, haven, out = sys.argv[1:4]
only = sys.argv[4:]
os.makedirs(out, exist_ok=True)
kit.MESH, kit.HAVEN, kit.OUT = mesh, haven, out


def take(name, w, h, build, cam):
    if only and name not in only:
        return
    p = f'{out}/{name}.exr'
    if not only and os.path.exists(p):
        return
    t = time.time()
    kit.reset()
    kit._mats.clear()
    kit.studio(f'{haven}/studio.hdr', 1.0)
    build()
    s = bpy.context.scene
    v = s.view_layers[0]
    v.use_pass_normal = v.use_pass_diffuse_color = v.use_pass_glossy_color = v.use_pass_z = True
    v.use_pass_object_index = v.use_pass_material_index = v.use_pass_ambient_occlusion = True
    for i, m in enumerate(bpy.data.materials):
        m.pass_index = {'gilt': 201, 'glow': 202}.get(m.name.split('.')[0], i + 1)  # ink.py 要認得
        for n in m.node_tree.nodes if m.node_tree else ():  # 表面的小凹凸不要，線才乾淨
            if n.type == 'BSDF_PRINCIPLED':
                for l in list(n.inputs['Normal'].links):
                    m.node_tree.links.remove(l)
    for i, o in enumerate(o for o in s.objects if o.type in ('MESH', 'CURVE', 'FONT')):
        o.pass_index = 0 if o.type == 'FONT' else i + 1  # 0：字，不描線
    s.cycles.use_denoising = False
    s.render.image_settings.media_type = 'MULTI_LAYER_IMAGE'
    s.render.image_settings.file_format = 'OPEN_EXR_MULTILAYER'
    s.render.image_settings.color_depth = '32'
    kit.shoot(p, w, h, spp=24, **cam)
    print(f'{name} {time.time() - t:.1f}s', flush=True)


jobs = []
for id_, (build, cam) in ITEMS.items():
    jobs.append((id_, 448, 448, build, cam))
for id_ in GUNS:
    jobs.append((id_, 448, 448, lambda id_=id_: kit.game(mesh, id_), dict(az=100, el=12, roll=38, pad=0.04)))
    jobs.append((f'{id_}.wide', 1152, 408, lambda id_=id_: kit.game(mesh, id_), dict(az=100, el=10, pad=0.04)))
if __name__ == '__main__':
    k, n = (int(v) for v in os.environ.get('PART', '0/1').split('/'))
    for j in jobs[k::n]:
        take(*j)
