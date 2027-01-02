# 介面的中文字型：思源黑體繁中（Noto Sans TC，OFL）只留遊戲用得到的字，不然一個檔要 12 MB
# 用法：python font.py <NotoSansTC 的 ttf>（要 fonttools、brotli）。加了新的字沒重做也沒關係，會改用電腦裡的黑體
import glob, os, sys
from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..')
files = [f'{ROOT}/demo/fps.html', *glob.glob(f'{ROOT}/demo/fps/*.js')]
files += [f'{ROOT}/src/{p}.js' for p in ('data/items', 'data/attachments', 'data/affixes', 'data/enemies', 'data/voices', 'data/raid', 'data/raid_mine', 'data/maps', 'sim/mapgen_mine', 'data/loot', 'data/upgrades', 'data/workbench', 'ui/inventory', 'ui/shop', 'sim/containers', 'sim/raid', 'sim/medical', 'sim/stims', 'sim/zones', 'sim/doors', 'sim/power', 'sim/trader', 'sim/insurance', 'sim/bench', 'sim/upgrades', 'sim/reloader')]
chars = {chr(c) for c in range(32, 127)} | set('（）「」、，。；：？！～＋×・✦◆…／％°')
for f in files:
    chars |= {c for c in open(f, encoding='utf-8').read() if ord(c) > 127}
for w in (500, 900):
    font = instancer.instantiateVariableFont(TTFont(sys.argv[1]), {'wght': w})
    s = subset.Subsetter(subset.Options(flavor='woff2', layout_features=['kern', 'palt'], notdef_outline=True))
    s.populate(text=''.join(chars))
    s.subset(font)
    font.flavor = 'woff2'
    out = f'{ROOT}/assets/fps/notosanstc{w}.woff2'
    font.save(out)
    print(len(chars), out, os.path.getsize(out) // 1024, 'KB')
