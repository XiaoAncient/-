import { VIEW_W, VIEW_H, TILE } from '../config.js';
import { ENEMIES } from '../data/enemies.js';
import { lineText } from '../data/voices.js';
import { passLineText, PASS_TYPES } from '../data/trainpass.js';

// 敵人說話的字（0.40）：看得到的人頭上跳一個對話框；看不到（牆後面）但聽得到的，在大概的位置淡淡地寫出來。
// 只用來「看」，不影響遊戲（字是照 data/voices.js 的表找的）

const HEAR = 26; // 多遠聽得到（格）
const SHOUT = new Set(['spot', 'frag', 'flash', 'molotov', 'nade', 'reload', 'lost', 'flank', 'blind', 'burn']);
const rand = (a, b) => a + Math.random() * (b - a);

export class Speech {
  constructor() {
    this.list = [];
  }

  reset() {
    this.list = [];
  }

  // isVisible(x, y)：那個位置現在看不看得到（看不到的話位置抖一點，不會從字知道人在哪一格）
  handle(events, world, isVisible) {
    const p = world.viewer ?? world.player;
    if (!p) return;
    for (const ev of events) {
      const pass = ev.type === 'tpsay' && PASS_TYPES[ev.pt]; // 1.38.0 火車模式的乘客說話（字在 data/trainpass.js）
      if (!pass && (ev.type !== 'say' || !Object.hasOwn(ENEMIES, ev.kind))) continue;
      const beast = !pass && ENEMIES[ev.kind].beast === true;
      const ot = !pass && ENEMIES[ev.kind].ot === true; // 加班回合（彩蛋）：講人話，頭是照片（比較高）
      const text = pass ? passLineText(ev.pt, ev.line ?? 0, ev.v ?? 0) : lineText(ev.kind, ev.line, ev.v ?? 0, beast);
      const d = Math.hypot(ev.x - p.x, ev.y - p.y);
      if (!text || d > HEAR) continue;
      let { x, y } = ev;
      if (!isVisible(x, y)) {
        x += rand(-1, 1) * d * 0.1;
        y += rand(-1, 1) * d * 0.1;
      }
      if (ev.id >= 0) this.list = this.list.filter((b) => b.id !== ev.id); // 同一個人：換成新的這句
      const life = Math.min(3.2, 1.3 + [...text].length * 0.12);
      this.list.push({ id: ev.id, text, x, y, age: 0, life, beast: beast && !ot, ot, lift: ev.kind === 'aiwang' ? 17 : ot ? 6 : pass ? 8 : 0, line: ev.line }); // 1.38.0 乘客：頭上有名字，字再高一點
    }
    if (this.list.length > 16) this.list.splice(0, this.list.length - 16);
  }

  update(dt) {
    for (const b of this.list) b.age += dt;
    this.list = this.list.filter((b) => b.age < b.life);
  }

  // at：看得到的人 id → 畫面上的位置 [x, y]（跟著人走）；不在裡面的寫在聽到的地方（淡淡的、沒有框）
  draw(ctx, ox, oy, at) {
    if (!this.list.length) return;
    ctx.save();
    ctx.font = 'bold 9px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const b of this.list) {
      const pos = b.id >= 0 ? at.get(b.id) : null;
      const seen = Boolean(pos);
      const x = Math.round(seen ? pos[0] : b.x * TILE - ox);
      const y = Math.round((seen ? pos[1] : b.y * TILE - oy) - 24 - (b.lift ?? 0) - Math.min(4, b.age * 10));
      if (x < -40 || x > VIEW_W + 40 || y < -10 || y > VIEW_H + 10) continue;
      const left = b.life - b.age;
      const fade = left < 0.4 ? left / 0.4 : 1;
      const pain = b.line === 'hurt' || b.line === 'die';
      const color = b.ot ? (b.lift > 2 ? '#ffd870' : '#f4f0e6') : b.beast ? '#e8a868' : pain ? '#ff9a8a' : SHOUT.has(b.line) ? '#ffe2a8' : '#f0ece0';
      if (seen) {
        ctx.globalAlpha = fade;
        const w = Math.ceil(ctx.measureText(b.text).width) + 8;
        ctx.fillStyle = 'rgba(12,12,14,0.78)';
        ctx.fillRect(x - Math.round(w / 2), y - 6, w, 12);
        ctx.fillRect(x - 1, y + 6, 3, 2); // 對話框的小尾巴
        ctx.fillRect(x, y + 8, 1, 1);
        ctx.fillStyle = color;
        ctx.fillText(b.text, x, y + 0.5);
      } else {
        // 看不到的人：淡淡的字，沒有框（只知道大概在那個方向）
        ctx.globalAlpha = fade * 0.6;
        ctx.lineWidth = 2;
        ctx.strokeStyle = 'rgba(0,0,0,0.8)';
        ctx.strokeText(b.text, x, y);
        ctx.fillStyle = '#b8b0a0';
        ctx.fillText(b.text, x, y);
      }
    }
    ctx.restore();
  }
}
