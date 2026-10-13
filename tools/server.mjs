// 獨立伺服器：放在一台一直開著的電腦上，地圖定時換局（每局 25 分鐘），朋友隨時可以從自己的安全屋加入。
// 用法：雙擊「伺服器.bat」（或 node tools/server.mjs）。關掉視窗就停止（大家算撤離成功）。
//
// 設定檔：文件\霧嵐林場\伺服器設定.json（第一次執行時自動產生，房號隨機，之後固定不變）
//   名字：加入畫面上顯示的伺服器名字
//   房號：6 位數字，朋友要輸入這個才能加入
//   連接埠：預設 8788（遊戲只會連這個連接埠，改了朋友會連不上，除非大家都改）
//   地圖：霧嵐林場、黑石礦場、市區，或「輪流」（每一局換一張），或「殭屍模式」（療養院，一定是合作，全滅之後開新的一場）
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { startLanHost } from './lanhost.mjs';
import { NET_PORT } from '../src/net/protocol.js';
import { timeLeft } from '../src/sim/raid.js';
import { GAME_VERSION } from '../src/config.js';

const dir = process.env.SERVER_DIR || path.join(os.homedir(), 'Documents', '霧嵐林場');
const configFile = path.join(dir, '伺服器設定.json');

function loadConfig() {
  let cfg = {};
  try {
    cfg = JSON.parse(fs.readFileSync(configFile, 'utf8'));
  } catch {
    // 第一次執行，或設定檔壞掉：用預設值重新產生
  }
  const out = {
    名字: typeof cfg.名字 === 'string' && cfg.名字.trim() ? cfg.名字.trim().slice(0, 12) : '霧嵐林場伺服器',
    房號: typeof cfg.房號 === 'string' && /^\d{6}$/.test(cfg.房號) ? cfg.房號 : String(crypto.randomInt(100000, 1000000)),
    連接埠: Number.isInteger(cfg.連接埠) && cfg.連接埠 > 1024 && cfg.連接埠 < 65536 ? cfg.連接埠 : NET_PORT,
    地圖: ['霧嵐林場', '黑石礦場', '市區', '輪流', '殭屍模式'].includes(cfg.地圖) ? cfg.地圖 : '霧嵐林場',
    模式: ['各自為戰', '合作'].includes(cfg.模式) ? cfg.模式 : '各自為戰',
  };
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(configFile, JSON.stringify(out, null, 2), 'utf8');
  return out;
}

const cfg = loadConfig();
const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

let host;
try {
  host = await startLanHost({ port: cfg.連接埠, bind: process.env.LAN_BIND || '0.0.0.0', code: cfg.房號, name: cfg.名字, map: { 霧嵐林場: 'forest', 黑石礦場: 'mine', 市區: 'city', 輪流: 'rotate', 殭屍模式: 'asylum' }[cfg.地圖], mode: cfg.模式 === '合作' ? 'coop' : 'ffa' }).ready;
} catch (err) {
  console.error(err.code === 'EADDRINUSE' ? `連接埠 ${cfg.連接埠} 被佔用了：是不是已經開了一個伺服器，或遊戲裡正在開房？` : `伺服器開不起來：${err.message}`);
  process.exit(1);
}

console.log(`霧嵐林場伺服器（遊戲版本 ${GAME_VERSION}）已經開好了`);
console.log(`  名字：${cfg.名字}`);
console.log(`  房號：${cfg.房號}`);
console.log(`  地圖：${cfg.地圖}`);
console.log(`  模式：${cfg.模式}`);
console.log(`  IP：${host.ips.join('、') || '（找不到這台電腦的區網 IP）'}`);
console.log(`  朋友在安全屋的出發門 →「連線伺服器」輸入 IP 和房號就能加入。設定檔：${configFile}`);
console.log('  第一次開的時候，Windows 可能會問要不要允許 Node.js 連線：請選「私人網路」允許。');
console.log('  關掉這個視窗就會停止（在裡面的人算撤離成功）。');

// 關掉這個視窗（或 Ctrl+C）時：先結束這一局，裡面的人算撤離成功
let closing = false;
function shutdown() {
  if (closing) return;
  closing = true;
  host.stop();
  setTimeout(() => process.exit(0), 400);
}
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK']) process.on(sig, shutdown);

// 每 30 秒顯示一次狀態
let lastRaid = 0;
setInterval(() => {
  const g = host.game;
  const players = [...g.sessions].filter((s) => s.stage === 'play').length;
  if (g.raidNo !== lastRaid) {
    lastRaid = g.raidNo;
    console.log(`第 ${g.raidNo} 局開始（${g.world.mapDef.name}）`);
  }
  const now = g.world.zm ? `殭屍模式第 ${g.world.zm.round} 回合` : `剩 ${clock(timeLeft(g.world))}`;
  console.log(`第 ${g.raidNo} 局　${now}　${players} 人${host.locked ? '　（有人一直猜房號，已經不讓新的人加入：請重開伺服器）' : ''}`);
}, 30000).unref();

