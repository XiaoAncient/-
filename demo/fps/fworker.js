// 瀏覽器當房主的時候，遊戲在背景的執行緒（Worker）裡跑：不會拖慢自己的畫面，切到別的分頁也不會變慢。
// 就是第一人稱的伺服器（fhost.js 的 FpsServer），網路的部分在 froom.js（Worker 裡面不能用 WebRTC）
import { SIM_DT } from '../../src/config.js';
import { FpsServer } from './fhost.js';
import { ROOM } from './fdata.js';

// port：Worker 自己，或測試用的 MessagePort。收：{ k:'start'|'open'|'msg'|'close'|'alive'|'stop', id, text }，送：{ k:'ready'|'send'|'close'|'beat'|'stopped', id, text }
export function serve(port) {
  let game = null;
  let timer = null;
  let beats = null;
  const links = new Map();
  const stop = () => {
    if (!game) return;
    clearInterval(timer);
    clearInterval(beats);
    const g = game;
    game = null;
    g.end('host'); // 裡面的人算撤離成功
    port.postMessage({ k: 'stopped' });
  };
  const drop = (id) => {
    const l = links.get(id);
    links.delete(id);
    if (l) game?.disconnect(l);
  };
  port.onmessage = ({ data: m }) => {
    if (m.k === 'start') {
      game = new FpsServer(m.opt);
      let last = performance.now();
      let acc = 0;
      // 固定每秒 60 步（計時器不準時會補跑，一次最多補 5 步；和 tools/lanhost.mjs 一樣）
      timer = setInterval(() => {
        const now = performance.now();
        acc += Math.min(0.1, (now - last) / 1000);
        last = now;
        for (let n = 0; game && acc >= SIM_DT && n < 5; n++) {
          try {
            game.tick();
          } catch (err) {
            console.error('遊戲邏輯出錯，已關閉房間', err);
            return stop();
          }
          acc -= SIM_DT;
        }
      }, 4);
      beats = setInterval(() => port.postMessage({ k: 'beat' }), ROOM.beat * 1000);
      port.postMessage({ k: 'ready' });
    } else if (m.k === 'stop') stop();
    else if (!game) port.postMessage({ k: 'close', id: m.id });
    else if (m.k === 'open') {
      const { id } = m;
      links.set(id, game.connect((text) => port.postMessage({ k: 'send', id, text }), () => port.postMessage({ k: 'close', id })));
    } else if (m.k === 'close') drop(m.id);
    else if (links.has(m.id)) {
      const l = links.get(m.id);
      if (m.k === 'alive') return game.alive(l);
      // 處理別人的訊息時出了沒想到的錯：只斷這一條
      try {
        game.message(l, m.text);
      } catch (err) {
        console.error('收到無法處理的訊息，已斷線', err);
        game.kick(l);
      }
    }
  };
}

if (typeof DedicatedWorkerGlobalScope !== 'undefined' && globalThis instanceof DedicatedWorkerGlobalScope) serve(globalThis);
