// 存檔檔案：存在「文件\霧嵐林場\存檔」，和遊戲資料夾分開（換新版本的遊戲資料夾，存檔不會被刪）。
//   save.json          目前的存檔
//   backups/*.json     自動備份（每次出發前備份一次，保留最近 5 份）
// 第一人稱版有三格：save.json、save2.json、save3.json，備份各自算（fps：true 或 1 是第一格，2、3 是另外兩格）
// 寫入時先寫暫存檔再改名字，寫到一半當機也不會把存檔弄壞。
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

export const MAX_SAVE_BYTES = 1 << 20; // 存檔最大 1 MB（正常只有幾 KB）
const KEEP_BACKUPS = 5;

// fps：第一人稱版的，另外放一個資料夾，和原版互相不會動到
export function saveDir(fps = false) {
  const dir = process.env.SAVE_DIR || path.join(os.homedir(), 'Documents', '霧嵐林場', '存檔');
  return fps ? path.join(dir, '..', '第一人稱存檔') : dir;
}

const base = (fps) => (fps > 1 ? `save${fps}` : 'save');
const file = (fps) => path.join(saveDir(fps), `${base(fps)}.json`);

// 讀存檔：沒有存檔回傳 null；存檔壞掉（不是 JSON）也回傳 null，並把壞掉的檔案留著改名備查
export async function readSave(fps = false) {
  let text;
  try {
    text = await fs.readFile(file(fps), 'utf8');
  } catch (err) {
    // 沒有存檔（第一次玩）才回傳 null；其他讀不到的情況（檔案被鎖住、沒有權限）要讓遊戲知道，不能當成新存檔蓋掉
    if (err.code === 'ENOENT') return null;
    throw err;
  }
  try {
    return JSON.parse(text);
  } catch {
    await fs.rename(file(fps), path.join(saveDir(fps), `${base(fps)}-壞掉的-${stamp()}.json`)).catch(() => {});
    return null;
  }
}

export async function writeSave(obj, fps = false) {
  const text = JSON.stringify(obj);
  if (text.length > MAX_SAVE_BYTES) throw new Error('存檔太大');
  await fs.mkdir(saveDir(fps), { recursive: true });
  const tmp = file(fps) + '.tmp';
  await fs.writeFile(tmp, text, 'utf8');
  await fs.rename(tmp, file(fps));
}

// 備份目前的存檔（出發前呼叫），只留最近 KEEP_BACKUPS 份
export async function backupSave(fps = false) {
  const dir = path.join(saveDir(fps), 'backups');
  await fs.mkdir(dir, { recursive: true });
  try {
    await fs.copyFile(file(fps), path.join(dir, `${base(fps)}-${stamp()}.json`));
  } catch {
    return false; // 還沒有存檔
  }
  const list = (await fs.readdir(dir)).filter((f) => f.startsWith(`${base(fps)}-`) && f.endsWith('.json')).sort();
  for (const old of list.slice(0, Math.max(0, list.length - KEEP_BACKUPS))) await fs.rm(path.join(dir, old), { force: true });
  return true;
}

function stamp() {
  const d = new Date();
  const p = (n, w = 2) => String(n).padStart(w, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}-${p(d.getMilliseconds(), 3)}`;
}
