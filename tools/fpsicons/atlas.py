# 物品圖第三步：照片排成兩張大圖（assets/fps/items.webp、guns.webp）和一份順序表（demo/fps/ficonlist.js）
# 用法：python atlas.py <render.py 的輸出資料夾>
import json, os, sys
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, '..', '..')
sys.path.insert(0, HERE)
src = sys.argv[1]
names = sorted(p[:-4] for p in os.listdir(src) if p.endswith('.png'))
sets = {'items': ([n for n in names if not n.endswith('.wide')], 16, 192, 192), 'guns': ([n for n in names if n.endswith('.wide')], 4, 640, 226)}
out = {}
for kind, (ids, cols, w, h) in sets.items():
    im = Image.new('RGBA', (cols * w, -(-len(ids) // cols) * h))
    for i, n in enumerate(ids):
        im.paste(Image.open(f'{src}/{n}.png').convert('RGBA').resize((w, h), Image.LANCZOS), (i % cols * w, i // cols * h))
    im.save(f'{ROOT}/assets/fps/{kind}.webp', quality=82, method=6, alpha_quality=90)
    out[kind] = {'cols': cols, 'ids': [n.removesuffix('.wide') for n in ids]}
body = ',\n'.join(f"  {k}: {{ cols: {v['cols']}, ids: {json.dumps(v['ids']).replace(chr(34), chr(39))} }}" for k, v in out.items())
open(f'{ROOT}/demo/fps/ficonlist.js', 'w').write(f'// 物品照片在大圖裡的順序（tools/fpsicons/atlas.py 做的，不要手改）\nexport const SHEET = {{\n{body},\n}};\n')
for k in out:
    print(k, len(out[k]['ids']), os.path.getsize(f'{ROOT}/assets/fps/{k}.webp') // 1024, 'KB')
