import { FACES } from './faces.js';
import { OT_FACE } from '../data/overtime.js';
import { makeCanvas } from './sprites.js';

// 加班回合（彩蛋）的頭像：照片（render/faces.js）載入之後做成三張圖：一般、被打到（閃紅）、倒下（灰的）。
// 還沒載入好（或不在瀏覽器裡）就是 null，畫面先不畫頭

const cache = new Map(); // 'aiwang:b' → { n, hit, dead }（載入中：null）
const loading = new Map(); // 'aiwang:b' → Promise（載入好了就 resolve）

function build(img) {
  const w = img.naturalWidth || img.width;
  const h = img.naturalHeight || img.height;
  const make = (fn) => {
    const c = makeCanvas(w, h);
    const g = c.getContext('2d');
    g.drawImage(img, 0, 0);
    fn?.(g, w, h);
    return c;
  };
  return {
    n: make(),
    // 被打到：蓋一層紅色（只蓋在臉上）
    hit: make((g) => {
      g.globalCompositeOperation = 'source-atop';
      g.fillStyle = 'rgba(255,40,30,0.55)';
      g.fillRect(0, 0, w, h);
    }),
    // 倒下：變成灰的、暗一點
    dead: make((g) => {
      const d = g.getImageData(0, 0, w, h);
      for (let i = 0; i < d.data.length; i += 4) {
        const v = (d.data[i] * 0.3 + d.data[i + 1] * 0.59 + d.data[i + 2] * 0.11) * 0.7;
        d.data[i] = d.data[i + 1] = d.data[i + 2] = v;
      }
      g.putImageData(d, 0, 0);
    }),
  };
}

function load(id, size) {
  const key = `${id}:${size}`;
  if (loading.has(key)) return loading.get(key);
  cache.set(key, null);
  const job = new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      cache.set(key, build(img));
      resolve();
    };
    img.onerror = () => resolve();
    img.src = FACES[id][size];
  });
  loading.set(key, job);
  return job;
}

// 遊戲一開就先載入（第一次遇到就有頭；自動測試等它載入好才畫）
export function loadFaces() {
  if (typeof Image === 'undefined') return Promise.resolve();
  const jobs = [];
  for (const id of new Set(Object.values(OT_FACE))) for (const size of ['s', 'b']) if (FACES[id]?.[size]) jobs.push(load(id, size));
  return Promise.all(jobs);
}

// type：敵人的種類（aiwang、ot_ccw…）；size：'s' 小怪、'b' AI wang
export function faceOf(type, size) {
  const id = Object.hasOwn(OT_FACE, type) ? OT_FACE[type] : null;
  if (!id || !FACES[id]?.[size] || typeof Image === 'undefined') return null;
  const key = `${id}:${size}`;
  if (!loading.has(key)) load(id, size);
  return cache.get(key) ?? null;
}

// 介面用的照片網址（會議邀請、薪資單）
export function faceUrl(type) {
  const id = Object.hasOwn(OT_FACE, type) ? OT_FACE[type] : null;
  return id ? FACES[id]?.ui ?? FACES[id]?.b ?? FACES[id]?.s ?? '' : '';
}
