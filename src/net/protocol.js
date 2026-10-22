// 區網連線的共用規則（開房的 Node 和瀏覽器兩邊都用）。純邏輯，不碰網路。
//
// 訊息都是 JSON 文字，t 是種類：
//   用戶端 → 房主：hello（加入：版本、房號、名字、帶進來的裝備）、info（只查詢這一局的狀態，不加入）、in（每一步的輸入）、bye（離開）
//   房主 → 用戶端：w（歡迎：你的編號、地圖種子、地圖改動）、i（查詢結果：剩餘時間、人數）、s（每一步的畫面狀態）、x（被拒絕的原因）、end（這一局結束）
//
// 換局（A 方案）：整張地圖每一局固定 25 分鐘，時間到還在裡面的人算失蹤，接著馬上開新的一局。
// 隨時可以加入；剩不到 JOIN_MIN_LEFT 秒時不讓人加入（加入前可以先查詢剩餘時間再決定）。

export const NET_PORT = 8788;
// 飛行中的投擲物的種類編號（快照裡的 th）：0、1 和以前一樣
export const THROW_CODES = ['smoke', 'frag', 'flash', 'molotov', 'shell', 'ray', 'decoy']; // 只能往後加（舊的編號不能變）
export const MAX_PLAYERS = 5;
export const VIEW_RANGE = 42; // 送多遠內的角色、子彈（格）
export const EVENT_RANGE = 60; // 送多遠內的事件（槍聲另外算，聽得到就送）
export const HELLO_TIMEOUT = 5; // 連上之後幾秒內要送 hello
export const MAX_MSGS_PER_SEC = 150; // 平均每秒最多幾則訊息（正常是 60 則輸入 + 1 則「我還在」）
export const MSG_BURST = 600; // 一次最多可以湧進來幾則（網路卡了幾秒，累積的輸入一起到）
export const FLOOD_KICK = 2000; // 一秒內被丟掉的訊息超過這麼多：洗版，斷線
export const JOIN_MIN_LEFT = 60; // 這一局剩不到幾秒就不讓人加入
export const NEXT_RAID_DELAY = 5; // 時間到之後幾秒開新的一局（讓大家看到「失蹤」）
export const LOBBY_AUTO_START = 5; // 沒有房主在大廳（伺服器.bat）：大家都準備好之後幾秒自動開始
export const SILENT_KICK = 15; // 加入的人幾秒完全沒送任何東西（連線斷了）就請他離開
export const INPUT_IDLE = 0.25; // 超過幾秒沒收到輸入（視窗縮小、網路卡住）就放開所有按鍵
// 0.53：網路慢的時候不要越來越延遲
//   畫面狀態每 SNAP_EVERY 步送一次（每秒 30 次；以前每一步都送，每秒 60 次，資料量是兩倍）
//   每個輸入帶著「收到第幾則畫面狀態」（a）：送出去還沒收到的超過 MAX_INFLIGHT 則（大約 0.8 秒的量）就先不送，
//   等網路跟上再一起送（中間的事件、地圖改動留著），不會在網路上越積越多
export const SNAP_EVERY = 2;
export const MAX_INFLIGHT = 24;
export const EVQ_MAX = 256; // 先不送的時候，最多留幾個事件給他（和他有關的、其他的各這麼多；畫面狀態一次最多收 256 個）

// 看不見、會改變文字方向的字元（控制字元、格式字元、換行分隔、私用、未定義、落單的代理字元）
export const HIDDEN_CHARS = /[\p{C}\p{Zl}\p{Zp}]/gu;

// 名字：去掉上面那些字元，最多 12 個字（畫面上一律用 textContent 顯示，不會被當成網頁程式碼）
export function cleanName(v) {
  if (typeof v !== 'string') return '玩家';
  const s = [...v.replace(HIDDEN_CHARS, '').trim()].slice(0, 12).join('');
  return s || '玩家';
}

// 其他顯示用的文字（提示、原因）：一樣去掉看不見的字元
export function cleanText(v, max = 64) {
  return typeof v === 'string' ? [...v.replace(HIDDEN_CHARS, '')].slice(0, max).join('') : '';
}

// 房號：6 位數字。只接受字串或數字：別人送來的物件（例如 {"toString":1}）轉成字串時會丟例外
export function cleanCode(v) {
  const s = typeof v === 'string' || typeof v === 'number' ? String(v).replace(/\D/g, '') : '';
  return s.length === 6 ? s : '';
}

// 同一步收到好幾個輸入時合併：按鍵「剛按下」取聯集、方向和瞄準取最新的、背包操作串起來
const PRESS = ['crouchPressed', 'interactPressed', 'firePressed', 'reloadPressed', 'ammoPressed', 'healPressed', 'placePressed'];
export function mergeInputs(a, b) {
  const out = { ...b };
  for (const k of PRESS) out[k] = a[k] || b[k];
  out.slot = b.slot >= 0 ? b.slot : a.slot;
  out.throw = b.throw ?? a.throw ?? null;
  out.ping = b.ping ?? a.ping ?? null;
  out.actions = [...a.actions, ...b.actions].slice(0, 16);
  return out;
}

// 沒收到新輸入時沿用上一個：方向、按住的鍵維持，但「剛按下」和背包操作不重複
export function holdInput(last) {
  const out = { ...last, actions: [], slot: -1, throw: null, ping: null };
  for (const k of PRESS) out[k] = false;
  return out;
}

// IP 後面註明是哪一種虛擬區網（朋友用哪一個連，就給他那一個）：Hamachi 是 25.x、Radmin VPN 是 26.x、Tailscale 是 100.64～100.127
export function ipLabel(ip) {
  const [a, b] = String(ip).split('.').map(Number);
  if (a === 25) return `${ip}（Hamachi）`;
  if (a === 26) return `${ip}（Radmin VPN）`;
  if (a === 100 && b >= 64 && b <= 127) return `${ip}（Tailscale）`;
  return String(ip);
}

// 數字只留三位小數，訊息比較小
export function r3(v) {
  return Math.round(v * 1000) / 1000;
}
