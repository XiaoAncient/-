import { VIEW_W, VIEW_H } from './config.js';
import { emptyInput } from './sim/world.js';

// 會被遊戲使用的按鍵，按下時不讓瀏覽器做預設動作（例如捲動頁面）
const GAME_KEYS = new Set([
  'KeyW', 'KeyA', 'KeyS', 'KeyD', 'ShiftLeft', 'ShiftRight', 'KeyC', 'KeyE', 'KeyR', 'KeyQ', 'KeyH', 'KeyT',
  'Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7', 'Digit8', 'Space', 'Tab', 'F3', 'Backquote', 'KeyG', 'KeyV', 'KeyX', 'KeyF', 'KeyZ', 'KeyI', 'KeyB', 'KeyM',
]);

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

// 標記（滑鼠中鍵）：按住超過 WHEEL_DELAY 秒跳出選單，滑鼠往哪個方向移超過 WHEEL_DEAD 像素就選那一個
const WHEEL_DELAY = 0.22;
const WHEEL_DEAD = 10;
// 選單的四個方向（往右、往下、往左、往上）
export const WHEEL_DIRS = ['warn', 'help', 'ask', 'loot'];
// 滑鼠滾輪換武器：捲多少算一格（一般滑鼠一格大約 100；觸控板一次很小，累積起來算）、兩次之間至少隔幾秒（滾輪轉很快也不會一下跳過頭）
const SCROLL_STEP = 50;
const SCROLL_GAP = 0.09;

// 滾輪換武器：從手上這一格往下（dir 1）或往上（-1）找下一個有東西的格子（主武器 → 副武器 → 近戰 → 主武器…）
export function nextSlot(cur, dir, has) {
  for (let k = 1; k <= 3; k++) {
    const s = (((cur + dir * k) % 3) + 3) % 3;
    if (has(s)) return s;
  }
  return -1;
}

export class Input {
  constructor(canvas) {
    this.canvas = canvas;
    this.active = false; // 開始遊戲後才攔截滑鼠按鍵，標題畫面的點擊照常運作
    this.uiOpen = false; // 背包開著時，滑鼠用來操作介面，不會開槍
    this.uiBlocksInteract = false; // 只開背包（沒在搜刮）時，E 不去開門、搜箱子
    this.holdFire = false; // 剛關掉面板：要先放開滑鼠才能開槍（避免點介面那一下變成開槍）
    // 滑鼠鎖定：遊戲中把系統游標鎖住，改用遊戲自己的準星，這樣才能調靈敏度
    this.sensitivity = 1;
    this.locked = false;
    this.onLockChange = null;
    // 放開鎖定時準星的位置：開背包、暫停時系統游標會到處跑，重新鎖定後準星回到原位
    this.keep = null;
    this.lockFails = 0; // 連續被拒絕幾次（太多次就當作不能鎖，改用一般游標）
    document.addEventListener('pointerlockchange', () => {
      const was = this.locked;
      this.locked = document.pointerLockElement === this.canvas;
      if (was && !this.locked) this.keep = { x: this.mouse.x, y: this.mouse.y };
      if (!was && this.locked) {
        this.lockFails = 0;
        if (this.keep) {
          this.mouse.x = this.keep.x;
          this.mouse.y = this.keep.y;
          this.mouse.inside = true;
          this.keep = null;
        }
      }
      if (this.onLockChange) this.onLockChange(this.locked);
    });
    // 鎖定被拒絕：改用一般游標，準星跟著系統游標走
    document.addEventListener('pointerlockerror', () => {
      this.lockFails++;
      this.keep = null;
    });
    this.down = new Set();
    this.pressed = new Set();
    this.buttons = 0;
    this.mouse = { x: VIEW_W / 2, y: VIEW_H / 2, inside: false };
    // 標記：按下中鍵的時間、準星位置（畫面座標）、選單打開後滑鼠移了多少；放開時 up = true
    this.pingHold = null;
    // 滑鼠滾輪：累積的捲動量、還沒用掉的格數（往下捲是正的）
    this.scrollAcc = 0;
    this.scrollSteps = 0;
    this.scrollAt = 0;

    window.addEventListener('keydown', (e) => {
      // 選單開著時不攔截，Tab、空白鍵才能操作按鈕
      if (this.active && GAME_KEYS.has(e.code)) e.preventDefault();
      if (!e.repeat) this.pressed.add(e.code);
      this.down.add(e.code);
    });
    window.addEventListener('keyup', (e) => this.down.delete(e.code));
    window.addEventListener('blur', () => {
      this.down.clear();
      this.buttons = 0;
      this.pingHold = null; // 按住中鍵時切到別的視窗：放開的那一下收不到，標記取消
    });
    window.addEventListener('mousemove', (e) => {
      this.buttons = e.buttons;
      if (this.pingHold && !this.pingHold.up && (e.buttons & 4) === 0) this.pingHold = null; // 中鍵已經放開了（在別的地方放開的）：取消
      if (this.locked) this.moveLocked(e);
      else if (!this.active || !this.keep) this.updateMouse(e); // 背包開著、等待重新鎖定時，準星停在原位
    });
    // 畫面外的黑邊也算遊戲範圍：在那裡按鍵、放開右鍵都不會跳出瀏覽器選單
    // 捕獲階段：比介面的 stopPropagation 先執行，點在背包上時也記得按鍵狀態（放開前不會誤開槍）
    window.addEventListener(
      'mousedown',
      (e) => {
        this.buttons = e.buttons;
        if (!this.active || this.uiOpen) return;
        e.preventDefault();
        // 鎖定中 clientX/Y 會停在剛鎖定時的位置，不能拿來更新準星（不然每按一下準星就跳回那裡）
        if (!this.locked && !this.keep) this.updateMouse(e);
        if (e.button === 0) this.pressed.add('Mouse0');
        if (e.button === 1 && !this.pingHold) this.pingHold = { t0: performance.now(), x: this.mouse.x, y: this.mouse.y, dx: 0, dy: 0, up: false };
      },
      true,
    );
    window.addEventListener('mouseup', (e) => {
      this.buttons = e.buttons;
      if (e.button === 1 && this.pingHold && !this.pingHold.up) Object.assign(this.pingHold, { up: true, upAt: performance.now() });
    });
    window.addEventListener('contextmenu', (e) => e.preventDefault());
    // 滾輪換武器（遊戲中、背包沒開才算；背包、商店的清單照常用滾輪捲動）
    window.addEventListener(
      'wheel',
      (e) => {
        if (!this.active || this.uiOpen || e.ctrlKey) return; // Ctrl＋滾輪：瀏覽器的縮放
        e.preventDefault();
        if (this.pingHold && !this.pingHold.up) return; // 按著中鍵標記：按下去時常常會捲到一點點，不要換武器
        const dy = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaMode === 2 ? e.deltaY * 300 : e.deltaY;
        if (!Number.isFinite(dy) || dy === 0) return;
        if (Math.sign(dy) !== Math.sign(this.scrollAcc)) this.scrollAcc = 0; // 換方向：重新算
        this.scrollAcc += dy;
        const now = performance.now() / 1000;
        if (Math.abs(this.scrollAcc) < SCROLL_STEP || now - this.scrollAt < SCROLL_GAP) return;
        this.scrollAt = now;
        this.scrollSteps = Math.max(-3, Math.min(3, this.scrollSteps + Math.sign(this.scrollAcc)));
        this.scrollAcc = 0;
      },
      { passive: false },
    );
    // 只有滑鼠真的離開瀏覽器視窗，才停止鏡頭偏移
    document.documentElement.addEventListener('mouseleave', () => {
      this.mouse.inside = false;
    });
  }

  // 鎖定中：用滑鼠移動量乘上靈敏度，移動遊戲裡的準星
  moveLocked(e) {
    const r = this.canvas.getBoundingClientRect();
    // Windows 版 Chromium 偶爾送出一筆超大的假移動量（游標被拉回視窗中央時），一筆超過半個畫面就丟掉
    if (Math.abs(e.movementX) > r.width / 2 || Math.abs(e.movementY) > r.height / 2) return;
    const k = (this.sensitivity * VIEW_W) / r.width;
    // 標記的選單開著：準星停住，滑鼠的移動拿來選方向
    if (this.wheelOpen()) {
      this.pingHold.dx = clamp(this.pingHold.dx + e.movementX * k, -60, 60);
      this.pingHold.dy = clamp(this.pingHold.dy + e.movementY * k, -60, 60);
      return;
    }
    this.mouse.x = clamp(this.mouse.x + e.movementX * k, 0, VIEW_W - 1);
    this.mouse.y = clamp(this.mouse.y + e.movementY * k, 0, VIEW_H - 1);
    this.mouse.inside = true;
  }

  // 還值得用點擊去要求鎖定嗎（不支援或一直被拒絕，就讓點擊直接開槍）
  get lockUsable() {
    return Boolean(this.canvas.requestPointerLock) && this.lockFails < 2;
  }

  // restore = false：新的一局，不沿用上一局的準星位置
  requestLock(restore = true) {
    if (!restore) this.keep = null;
    if (this.locked || !this.canvas.requestPointerLock) return;
    try {
      const r = this.canvas.requestPointerLock();
      if (r && r.catch) r.catch(() => {}); // 瀏覽器拒絕（例如太快重鎖）就算了，下次點畫面再鎖
    } catch {
      // 不支援就用一般游標
    }
  }

  releaseLock() {
    if (this.locked) document.exitPointerLock();
  }

  // 這一下按鍵已經被介面用掉了（例如按 E 關閉面板）：遊戲不要再處理它
  consume(code) {
    this.pressed.delete(code);
  }

  // 滑鼠座標換算成內部解析度，並限制在畫面範圍內（在黑邊時準星停在畫面邊緣）
  updateMouse(e) {
    const r = this.canvas.getBoundingClientRect();
    this.mouse.x = clamp(((e.clientX - r.left) * VIEW_W) / r.width, 0, VIEW_W - 1);
    this.mouse.y = clamp(((e.clientY - r.top) * VIEW_H) / r.height, 0, VIEW_H - 1);
    this.mouse.inside = true;
  }

  // 打開選單時放開所有按鍵，回到遊戲才不會卡著一直走或一直開槍
  releaseAll() {
    this.down.clear();
    this.pressed.clear();
    this.buttons = 0;
    this.pingHold = null;
    this.scrollAcc = 0;
    this.scrollSteps = 0;
  }

  // 標記的選單開著嗎（中鍵按住夠久了）
  wheelOpen() {
    const h = this.pingHold;
    return Boolean(h) && !h.up && (performance.now() - h.t0) / 1000 >= WHEEL_DELAY;
  }

  // 選單現在選到哪一個：'spot'（中間：只標記地點）或 WHEEL_DIRS 的其中一個
  wheelChoice() {
    const h = this.pingHold;
    if (!h) return 'spot';
    // 沒鎖定滑鼠（一般游標）：看游標離按下去的地方多遠
    const dx = this.locked ? h.dx : this.mouse.x - h.x;
    const dy = this.locked ? h.dy : this.mouse.y - h.y;
    if (Math.hypot(dx, dy) < WHEEL_DEAD) return 'spot';
    const a = Math.atan2(dy, dx);
    return WHEEL_DIRS[((Math.round(a / (Math.PI / 2)) % 4) + 4) % 4];
  }

  // 畫面要畫的選單：{ x, y 中心（畫面座標）, sel 選到哪一個 }，沒開是 null
  pingWheel() {
    return this.wheelOpen() ? { x: this.pingHold.x, y: this.pingHold.y, sel: this.wheelChoice() } : null;
  }

  // 取出這段時間內「剛按下」的鍵，每個遊戲步只取一次
  takePressed() {
    const p = this.pressed;
    this.pressed = new Set();
    return p;
  }

  // 面板剛關掉時呼叫
  suppressFireUntilRelease() {
    this.holdFire = true;
    this.pressed.delete('Mouse0'); // 按下、放開在同一幀內（觸控板輕點）時，這一下也不能變成開槍
  }

  // has(slot)：那一格有沒有武器（滾輪換武器跳過空的格子）
  command(renderer, pressed, currentSlot, has = () => true) {
    const d = this.down;
    const cmd = emptyInput();
    if (this.holdFire && (this.buttons & 3) === 0) this.holdFire = false;
    const mouseOk = !this.uiOpen && !this.holdFire;
    cmd.moveX = (d.has('KeyD') ? 1 : 0) - (d.has('KeyA') ? 1 : 0);
    cmd.moveY = (d.has('KeyS') ? 1 : 0) - (d.has('KeyW') ? 1 : 0);
    cmd.sprint = d.has('ShiftLeft') || d.has('ShiftRight');
    cmd.aiming = mouseOk && (this.buttons & 2) !== 0;
    cmd.fireHeld = mouseOk && (this.buttons & 1) !== 0;
    cmd.firePressed = mouseOk && pressed.has('Mouse0');
    cmd.crouchPressed = pressed.has('KeyC');
    cmd.interactPressed = !this.uiBlocksInteract && pressed.has('KeyE');
    cmd.interactHeld = !this.uiBlocksInteract && d.has('KeyE'); // 按住 E：扶倒地的隊友
    cmd.reloadPressed = pressed.has('KeyR');
    cmd.ammoPressed = pressed.has('KeyT');
    cmd.healPressed = pressed.has('KeyH');
    cmd.placePressed = !this.uiOpen && pressed.has('KeyB'); // 殭屍模式：放機槍塔
    cmd.maskPressed = !this.uiOpen && pressed.has('KeyM'); // 搶劫模式（0.66）：戴面具
    // 標記：放開中鍵的時候送出（按下去時準星指的地方）
    const h = this.pingHold;
    if (h && !Number.isFinite(h.wx)) {
      const m = renderer.screenToWorld(h.x, h.y);
      h.wx = m.x;
      h.wy = m.y;
    }
    if (h && h.up) {
      const quick = (h.upAt - h.t0) / 1000 < WHEEL_DELAY;
      if (!this.uiOpen) cmd.ping = { k: quick ? 'spot' : this.wheelChoice(), x: h.wx, y: h.wy };
      this.pingHold = null;
    }
    if (pressed.has('Digit1')) cmd.slot = 0;
    else if (pressed.has('Digit2')) cmd.slot = 1;
    else if (pressed.has('Digit3')) cmd.slot = 2;
    else if (pressed.has('KeyQ')) cmd.slot = currentSlot === 0 ? 1 : 0;
    else if (this.scrollSteps !== 0 && !this.uiOpen) {
      // 滾輪：往下捲換下一把、往上捲換上一把（一次一格）
      const s = nextSlot(currentSlot, Math.sign(this.scrollSteps), has);
      if (s >= 0 && s !== currentSlot) cmd.slot = s;
    }
    this.scrollSteps = 0;
    // 快捷欄 4～8（只在自己這邊用：換成「使用某一件」的指令送出去）
    cmd.quick = -1;
    for (let k = 0; k < 5; k++) if (pressed.has(`Digit${k + 4}`)) cmd.quick = k;
    // G 手榴彈、F 煙霧彈、V 閃光彈、X 汽油彈（背包開著時不行：要用滑鼠瞄準丟的位置）
    if (!this.uiOpen) {
      if (pressed.has('KeyG')) cmd.throw = 'frag';
      else if (pressed.has('KeyF')) cmd.throw = 'smoke';
      else if (pressed.has('KeyV')) cmd.throw = 'flash';
      else if (pressed.has('KeyX')) cmd.throw = 'molotov';
      else if (pressed.has('KeyZ')) cmd.throw = 'decoy'; // 殭屍模式的誘餌娃娃
    }
    // 背包開著時維持原本的面向，不跟著滑鼠轉
    if (!this.uiOpen) {
      const m = renderer.screenToWorld(this.mouse.x, this.mouse.y);
      cmd.aimX = m.x;
      cmd.aimY = m.y;
    }
    return cmd;
  }
}
