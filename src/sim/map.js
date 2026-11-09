import { B, F, SOLID, OPAQUE } from './tiles.js';

export class GameMap {
  constructor(w, h) {
    this.w = w;
    this.h = h;
    this.floor = new Uint8Array(w * h).fill(F.GRASS);
    this.block = new Uint8Array(w * h).fill(B.NONE);
    this.changes = []; // 遊戲中被改動的格子（例如開關門），畫面據此重畫
    this.miniChanges = []; // 同上，給小地圖用（各自取走）
    this.trackChanges = false;
    this.rev = 0; // 改過幾次格子（畫面的快取用：隊友的燈）
  }

  inBounds(x, y) {
    return x >= 0 && y >= 0 && x < this.w && y < this.h;
  }

  getFloor(x, y) {
    return this.inBounds(x, y) ? this.floor[y * this.w + x] : F.GRASS;
  }

  getBlock(x, y) {
    return this.inBounds(x, y) ? this.block[y * this.w + x] : B.WALL;
  }

  setFloor(x, y, f) {
    if (this.inBounds(x, y)) this.floor[y * this.w + x] = f;
  }

  setBlock(x, y, b) {
    if (!this.inBounds(x, y)) return;
    const i = y * this.w + x;
    if (this.block[i] === b) return;
    this.block[i] = b;
    this.rev++;
    if (this.trackChanges) {
      this.changes.push(i);
      if (this.miniChanges.length < 4096) this.miniChanges.push(i);
    }
  }

  // 地圖外一律當作牆
  isSolid(x, y) {
    return !this.inBounds(x, y) || SOLID[this.block[y * this.w + x]] === 1;
  }

  isOpaque(x, y) {
    return !this.inBounds(x, y) || OPAQUE[this.block[y * this.w + x]] === 1;
  }

  // 通用版：mask 是 tiles.js 裡的規則表（擋視線、擋子彈、擋聲音…）
  maskAt(mask, x, y) {
    return !this.inBounds(x, y) || mask[this.block[y * this.w + x]] === 1;
  }
}
