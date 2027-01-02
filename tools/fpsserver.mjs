// 第一人稱版的伺服器：霧嵐林場、黑石礦場、市區各一間，一直開著，朋友隨時可以從自己的安全屋加入，一起打電腦敵人。
// 時間到了自動開新的一局。做法和原版的伺服器（tools/server.mjs）一樣，兩個可以同時開
// 用法：雙擊「第一人稱伺服器.bat」（或 node tools/fpsserver.mjs）。關掉視窗就停止（大家算撤離成功）。
//
// 設定檔：文件\霧嵐林場\第一人稱伺服器設定.json（第一次執行時自動產生，房號隨機，之後固定不變）
//   名字：加入畫面上顯示的伺服器名字
//   房號：6 位數字，朋友要輸入這個才能加入
//   連接埠：預設 8789（遊戲只會連這個連接埠，改了朋友會連不上）
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { startLanHost } from './lanhost.mjs';
import { ipLabel } from '../src/net/protocol.js';
import { GAME_VERSION } from '../src/config.js';
import { FpsServer } from '../demo/fps/fhost.js';
import { NET } from '../demo/fps/fdata.js';
import { MAPS } from '../src/data/maps.js';

export function startFpsHost(opt = {}) {
  return startLanHost({ port: NET.port, ...opt, rooms: true, make: (o) => new FpsServer(o) });
}

export function loadConfig(dir) {
  const file = path.join(dir, '第一人稱伺服器設定.json');
  let cfg = {};
  try {
    cfg = JSON.parse(fs.readFileSync(file, 'utf8')) ?? {};
  } catch {
    // 第一次執行，或設定檔壞掉：用預設值重新產生
  }
  const out = {
    名字: typeof cfg.名字 === 'string' && cfg.名字.trim() ? cfg.名字.trim().slice(0, 12) : '第一人稱伺服器',
    房號: typeof cfg.房號 === 'string' && /^\d{6}$/.test(cfg.房號) ? cfg.房號 : String(crypto.randomInt(100000, 1000000)),
    連接埠: Number.isInteger(cfg.連接埠) && cfg.連接埠 > 1024 && cfg.連接埠 < 65536 ? cfg.連接埠 : NET.port,
  };
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(file, JSON.stringify(out, null, 2), 'utf8');
  return { ...out, file };
}

async function main() {
  const cfg = loadConfig(process.env.SERVER_DIR || path.join(os.homedir(), 'Documents', '霧嵐林場'));
  let host;
  try {
    host = await startFpsHost({ port: cfg.連接埠, bind: process.env.LAN_BIND || '0.0.0.0', code: cfg.房號, name: cfg.名字 }).ready;
  } catch (err) {
    console.error(err.code === 'EADDRINUSE' ? `連接埠 ${cfg.連接埠} 被佔用了：是不是已經開了一個伺服器，或遊戲裡正在開伺服器？` : `伺服器開不起來：${err.message}`);
    process.exit(1);
  }
  console.log(`霧嵐林場第一人稱版的伺服器（遊戲版本 ${GAME_VERSION}，第一人稱第 ${NET.ver} 版）已經開好了`);
  console.log(`  名字：${cfg.名字}`);
  console.log(`  房號：${cfg.房號}`);
  console.log(`  IP：${host.ips.map(ipLabel).join('、') || '（找不到這台電腦的區網 IP）'}`);
  console.log(`  朋友在安全屋出發的門那裡「和朋友一起玩」輸入 IP 和房號就能加入。設定檔：${cfg.file}`);
  console.log('  第一次開的時候，Windows 可能會問要不要允許 Node.js 連線：請選「私人網路」允許。');
  console.log('  關掉這個視窗就會停止（在裡面的人算撤離成功）。');

  let closing = false;
  const shutdown = () => {
    if (closing) return;
    closing = true;
    host.stop();
    setTimeout(() => process.exit(0), 400);
  };
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK']) process.on(sig, shutdown);
  // 每 30 秒顯示一次：這一局剩多久、幾個人
  setInterval(() => {
    const say = [...host.game.rooms.values()].map((h) => {
      const i = h.roomInfo();
      const s = Math.max(0, Math.floor(i.left ?? 0));
      return `${MAPS[i.id].name} 剩 ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}　${i.players} 人`;
    });
    console.log(`${say.join('　｜　')}${host.locked ? '　（有人一直猜房號，已經不讓新的人加入：請重開伺服器）' : ''}`);
  }, 30000).unref();
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
