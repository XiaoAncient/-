// WebGL2 畫面。一幀的順序：影子（太陽看出去的深度）→ 場景（HDR）→ 手上的槍 → 光束和暗角 → 光暈 → 色調
import { BORDER, CHUNK, PROP_SIZE, buildChunk, groundMap, lightField } from './fgeo.js';
import { Geo, GUNTEX, LEAVES, MATS, STRIDE } from './fshape.js';
import { SHADERS, SUN } from './fshader.js';
import { PROPS, buildProps } from './fplants.js';
import { buildGuns, fist, shellGeo, sleeve } from './fguns.js';
import { buildHand } from './fhand.js';
import { buildGore, buildOutfit } from './fsoldier.js';
import { readModels } from './fassets.js';
import { Parts, CAMERA, drawViewGun, gunModel, facing, joint, at } from './fmodel.js';
import { animate, drawScav, newAnim } from './fbody.js';
import { floorAt, groundStain, inside, muzzleSmoke, relative, severed, splash, stepGib } from './fgore.js';
import { WEAPONS } from '../../src/data/items.js';
import { GORE, GUNPLAY, MOVES, NIGHT, QUALITY } from './fdata.js';

const NEAR = 0.05;
const GUN_DEPTH = 0.02; // 手上的槍用掉深度的前 2%，永遠在最前面，不會插進牆裡
const LIMIT = [10, 34, 105]; // 三層影子各管幾公尺
const FXN = 10;
const CUT_AT = { upper: [0, 0, -0.04], lower: [0, 0, -0.02], thigh: [0, 0.04, 0], shin: [0, 0.02, 0] }; // 斷下來的那一節，斷口在哪一頭

function program(gl, [vs, fs]) {
  const pr = gl.createProgram();
  for (const [t, s] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const sh = gl.createShader(t);
    gl.shaderSource(sh, s);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh));
    gl.attachShader(pr, sh);
  }
  gl.linkProgram(pr);
  if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(pr));
  const u = {};
  const n = gl.getProgramParameter(pr, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) {
    const a = gl.getActiveUniform(pr, i);
    u[a.name.replace('[0]', '')] = [gl.getUniformLocation(pr, a.name), a.type];
  }
  return { pr, u };
}

// 投影 × 鏡頭（一欄一欄排，給 WebGL 用）。fovY：上下的視角、roll：頭往右歪（弧度）
export function viewProj(eye, yaw, pitch, fovY, aspect, near, far, roll = 0) {
  const { r, u, f } = basis(yaw, pitch, roll);
  const dot = (a) => a[0] * eye[0] + a[1] * eye[1] + a[2] * eye[2];
  const g = 1 / Math.tan(fovY / 2);
  const a = (far + near) / (near - far);
  const b = (2 * far * near) / (near - far);
  const X = g / aspect;
  return new Float32Array([
    r[0] * X, u[0] * g, -f[0] * a, f[0], r[1] * X, u[1] * g, -f[1] * a, f[1], r[2] * X, u[2] * g, -f[2] * a, f[2],
    -dot(r) * X, -dot(u) * g, dot(f) * a + b, -dot(f),
  ]);
}
// 鏡頭的右、上、前
export function basis(yaw, pitch, roll = 0) {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  const r0 = [-s, 0, c];
  const u0 = [-c * sp, cp, -s * sp];
  const cr = Math.cos(roll);
  const sr = Math.sin(roll);
  return { f: [c * cp, sp, s * cp], r: r0.map((v, i) => v * cr - u0[i] * sr), u: u0.map((v, i) => v * cr + r0[i] * sr) };
}
export const fovYOf = (fovX, aspect) => 2 * Math.atan(Math.tan((fovX * Math.PI) / 360) / aspect);

// 從太陽看出去的正交投影，中心對齊到一格影子貼圖（走動時影子的邊緣才不會閃）
export function sunMatrix(center, R, size) {
  const f = SUN.map((v) => -v);
  const l = Math.hypot(f[0], f[2]);
  const r = [-f[2] / l, 0, f[0] / l];
  const u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]].map((v) => -v);
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const t = (2 * R) / size;
  const cx = Math.round(dot(r, center) / t) * t;
  const cy = Math.round(dot(u, center) / t) * t;
  const D = R + 45;
  const cz = dot(f, center);
  return new Float32Array([r[0] / R, u[0] / R, f[0] / D, 0, r[1] / R, u[1] / R, f[1] / D, 0, r[2] / R, u[2] / R, f[2] / D, 0, -cx / R, -cy / R, -cz / D, 1]);
}

const EYE4 = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
const mat4 = (M) => new Float32Array([M.r[0], M.r[1], M.r[2], 0, M.u[0], M.u[1], M.u[2], 0, M.f[0], M.f[1], M.f[2], 0, M.o[0], M.o[1], M.o[2], 1]);

// 雜訊圖：r g b 是三種大小的雲狀雜訊、a 是細細的亂點
export function noiseImage(n = 256) {
  let s = 12345;
  const rnd = () => (s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  const out = new Uint8Array(n * n * 4);
  for (let c = 0; c < 3; c++) {
    const v = new Float32Array(n * n);
    let amp = 1;
    for (let k = 4; k <= 128; k *= 2) {
      const g = Float32Array.from({ length: k * k }, rnd);
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
        const X = (x * k) / n;
        const Y = (y * k) / n;
        const i = X | 0;
        const j = Y | 0;
        const a = X - i;
        const b = Y - j;
        const p = a * a * (3 - 2 * a);
        const q = b * b * (3 - 2 * b);
        const i1 = (i + 1) % k;
        const j1 = ((j + 1) % k) * k;
        const j0 = j * k;
        v[y * n + x] += amp * ((g[j0 + i] * (1 - p) + g[j0 + i1] * p) * (1 - q) + (g[j1 + i] * (1 - p) + g[j1 + i1] * p) * q);
      }
      amp *= 0.52;
    }
    let m = 0;
    let d = 0;
    for (const q of v) m += q / v.length;
    for (const q of v) d += (q - m) ** 2 / v.length;
    d = Math.sqrt(d);
    for (let i = 0; i < v.length; i++) out[i * 4 + c] = Math.max(0, Math.min(255, 127.5 + ((v[i] - m) / d) * 46));
  }
  for (let i = 0; i < n * n; i++) out[i * 4 + 3] = rnd() * 255;
  return out;
}

export class View {
  // assets：fassets.js 的 loadAll 載好的圖和模型
  constructor(canvas, assets, quality = 'high') {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, powerPreference: 'high-performance' }); // 有獨顯就用獨顯
    if (!gl) throw new Error('這個瀏覽器不能用 WebGL2');
    this.gl = gl;
    this.hdr = Boolean(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'));
    this.aniso = gl.getExtension('EXT_texture_filter_anisotropic');
    this.p = Object.fromEntries(Object.entries(SHADERS).map(([k, v]) => [k, program(gl, v)]));
    this.tex = { mats: this.pack(MATS, assets, 512), leaf: this.pack(LEAVES, assets, 512, true), guns: this.pack(GUNTEX, assets, 1024) };
    this.noise = this.flatTex(noiseImage(), 256, 256, true);
    this.empty = gl.createVertexArray();
    const models = assets['models.json'] ? readModels(assets['models.json']) : null;
    const one0 = (fn) => {
      const g = new Geo(64);
      fn(g);
      return [this.mesh(g, 'mats')];
    };
    // 會動的零件
    this.parts = {};
    for (const [k, g] of Object.entries(buildGuns(models))) for (const [n, l] of Object.entries(g)) this.parts[`gun.${k}.${n}`] = l.map((q) => this.mesh(q.geo, q.tex));
    // 名字後面有 ~ 的是遠處用的簡單版
    Geo.lod = 2;
    for (const [k, g] of Object.entries(buildGuns())) for (const [n, l] of Object.entries(g)) this.parts[`gun.${k}.${n}~`] = l.map((q) => this.mesh(q.geo, q.tex));
    this.parts['hand.trigger~'] = this.parts['hand.grip~'] = one0((g) => g.set('leather', [0.3, 0.28, 0.25]).box(-0.03, -0.04, -0.04, 0.03, 0.04, 0.03));
    Geo.lod = 1;
    const one = (fn) => {
      const g = new Geo(4000);
      fn(g);
      return [this.mesh(g, 'mats')];
    };
    this.parts['hand.trigger'] = one((g) => fist(g, 0.02, true)); // 敵人的手
    this.parts['hand.grip'] = one((g) => fist(g, 0.02));
    for (const [k, g] of Object.entries(buildHand())) this.parts[`hand.${k}`] = [this.mesh(g, 'mats')];
    this.parts.sleeve = one((g) => sleeve(g, 'camo', [1, 1, 0.95]));
    this.parts.shell = [this.mesh(shellGeo(), 'mats')];
    for (const [k, g] of Object.entries(buildGore())) this.parts[`gore.${k}`] = [this.mesh(g, 'mats')];
    this.boxes = {}; // 身體每一節的大小（彈孔要貼在哪一節）
    // 樹、草、石頭
    const props = buildProps(models);
    this.props = PROPS.map((name) => {
      const q = props[name];
      const near = [];
      const far = [];
      if (q.solid?.n) near.push(this.mesh(q.solid, 'mats', true));
      if (q.leaf?.n) near.push(this.mesh(q.leaf, 'leaf', true));
      if (q.crate) near.push(this.mesh(q.crate, 'guns', true));
      if (q.farSolid?.n) far.push(this.mesh(q.farSolid, 'mats', true));
      if (q.farLeaf?.n) far.push(this.mesh(q.farLeaf, 'leaf', true));
      const pool = () => ({ a: new Float32Array(PROP_SIZE * 64), n: 0, buf: gl.createBuffer() });
      return { name, near, far: far.length ? far : near, fade: q.fade, nearD: q.nearD, shadow: q.shadow, pools: { near: pool(), far: pool(), sun: pool(), sunFar: pool() } };
    });
    this.fx = { a: new Float32Array(FXN * 6 * 900), n: 0, buf: gl.createBuffer(), vao: gl.createVertexArray() };
    gl.bindVertexArray(this.fx.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.fx.buf);
    for (const [i, n, o] of [[0, 3, 0], [1, 2, 3], [2, 4, 5], [3, 1, 9]]) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, n, gl.FLOAT, false, FXN * 4, o * 4);
    }
    gl.bindVertexArray(null);
    this.out = new Parts();
    this.bits = []; // 碎屑、血、煙
    this.stains = []; // 地上、牆上的血
    this.gibs = []; // 掉在地上的肢體、帽子
    this.body = new Map(); // 每個敵人：動作的狀態、身上的傷
    this.fired = false;
    this.flash = 0;
    this.time = 0;
    this.expo = 1;
    this.frame = 0;
    this.drawn = 0;
    this.gpu = '';
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    if (info) this.gpu = String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)).replace(/^ANGLE \([^,]*, |(,| Direct3D| \(0x).*$/g, '');
    this.setQuality(quality);
  }

  // ---------- 準備 ----------

  flatTex(data, w, h, mip) {
    const { gl } = this;
    const t = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
    if (mip) gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, mip ? gl.LINEAR : gl.NEAREST);
    return t;
  }

  // 一疊同樣大小的圖：顏色一疊、起伏一疊
  pack(names, assets, size, clamp = false) {
    const { gl } = this;
    const make = (fmt, ext) => {
      const t = gl.createTexture();
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, t);
      gl.texStorage3D(gl.TEXTURE_2D_ARRAY, Math.log2(size) + 1, fmt, size, size, names.length);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
      names.forEach((n, i) => assets[n + ext] && gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, i, size, size, 1, gl.RGBA, gl.UNSIGNED_BYTE, assets[n + ext]));
      gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      if (clamp) for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D_ARRAY, k, gl.CLAMP_TO_EDGE);
      if (this.aniso) gl.texParameterf(gl.TEXTURE_2D_ARRAY, this.aniso.TEXTURE_MAX_ANISOTROPY_EXT, 8);
      return t;
    };
    return { col: make(gl.SRGB8_ALPHA8, '_c.webp'), nrm: make(gl.RGBA8, '_n.jpg') };
  }

  mesh(geo, tex, inst = false) {
    const { gl } = this;
    const vao = gl.createVertexArray();
    const buf = gl.createBuffer();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, geo.data(), gl.STATIC_DRAW);
    for (const [i, n, t, nm, o] of [[0, 3, gl.FLOAT, false, 0], [1, 4, gl.BYTE, true, 12], [2, 2, gl.FLOAT, false, 16], [3, 4, gl.UNSIGNED_BYTE, true, 24], [4, 1, gl.UNSIGNED_BYTE, false, 28]]) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, n, t, nm, STRIDE, o);
    }
    if (inst) for (const i of [5, 6]) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribDivisor(i, 1);
    }
    gl.bindVertexArray(null);
    return { vao, buf, n: geo.n, tex };
  }

  drop(c) {
    this.gl.deleteBuffer(c.buf);
    this.gl.deleteVertexArray(c.vao);
  }

  setQuality(name) {
    const { gl } = this;
    this.quality = QUALITY[name] ? name : 'high';
    this.q = QUALITY[this.quality];
    const { shadow, layers } = this.q;
    if (this.sh) {
      gl.deleteTexture(this.sh.tex);
      this.sh.fb.forEach((f) => gl.deleteFramebuffer(f));
    }
    const tex = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, tex);
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.DEPTH_COMPONENT24, shadow, shadow, layers);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D_ARRAY, k, gl.LINEAR);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D_ARRAY, k, gl.CLAMP_TO_EDGE);
    const fb = Array.from({ length: layers }, (_, i) => {
      const f = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, f);
      gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, tex, 0, i);
      gl.drawBuffers([gl.NONE]);
      gl.readBuffer(gl.NONE);
      return f;
    });
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.sh = { tex, fb, M: LIMIT.map(() => new Float32Array(16)), at: null };
    this.size = '';
  }

  // 畫到哪裡：解析度變了就重做
  targets() {
    const { gl, canvas, q } = this;
    const W = Math.max(2, Math.round(canvas.width * q.scale));
    const H = Math.max(2, Math.round(canvas.height * q.scale));
    const id = `${W}x${H}`;
    if (this.size === id) return;
    this.size = id;
    for (const t of this.rt ?? []) {
      if (t.tex) gl.deleteTexture(t.tex);
      if (t.rb) gl.deleteRenderbuffer(t.rb);
      if (t.fb) gl.deleteFramebuffer(t.fb);
    }
    this.rt = [];
    const fmt = this.hdr ? gl.RGBA16F : gl.RGBA8;
    const texture = (w, h, f, linear = true) => {
      const tex = gl.createTexture();
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texStorage2D(gl.TEXTURE_2D, 1, f, w, h);
      for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, linear ? gl.LINEAR : gl.NEAREST);
      for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
      this.rt.push({ tex });
      return tex;
    };
    const frame = (col, depth) => {
      const fb = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      if (col) gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, col, 0);
      if (depth) gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, depth, 0);
      this.rt.push({ fb });
      return fb;
    };
    const color = texture(W, H, fmt);
    const depth = texture(W, H, gl.DEPTH_COMPONENT24, false);
    this.scene = { W, H, color, depth, fb: frame(color, depth), ms: null };
    if (q.msaa) {
      const n = Math.min(q.msaa, gl.getInternalformatParameter(gl.RENDERBUFFER, fmt, gl.SAMPLES)?.[0] ?? 0);
      if (n > 1) {
        const fb = gl.createFramebuffer();
        gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
        for (const [f, a] of [[fmt, gl.COLOR_ATTACHMENT0], [gl.DEPTH_COMPONENT24, gl.DEPTH_ATTACHMENT]]) {
          const rb = gl.createRenderbuffer();
          gl.bindRenderbuffer(gl.RENDERBUFFER, rb);
          gl.renderbufferStorageMultisample(gl.RENDERBUFFER, n, f, W, H);
          gl.framebufferRenderbuffer(gl.FRAMEBUFFER, a, gl.RENDERBUFFER, rb);
          this.rt.push({ rb });
        }
        this.rt.push({ fb });
        if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE) this.scene.ms = fb;
      }
    }
    const half = (w, h) => {
      const tex = texture(w, h, fmt);
      return { tex, fb: frame(tex), w, h };
    };
    const w2 = Math.max(1, W >> 1);
    const h2 = Math.max(1, H >> 1);
    this.rays = q.rays ? [half(w2, h2), half(w2, h2)] : null;
    this.bloom = [];
    if (q.bloom) for (let i = 1; i <= 6; i++) this.bloom.push(half(Math.max(1, W >> i), Math.max(1, H >> i)));
    if (!this.black) this.black = this.flatTex(new Uint8Array([0, 0, 0, 255]), 1, 1, false);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  // ---------- 地圖 ----------

  setWorld(w) {
    for (const c of this.chunks?.values() ?? []) this.dropChunk(c);
    if (this.floor) this.gl.deleteTexture(this.floor);
    this.chunks = new Map();
    this.w = w;
    w.light = lightField(w);
    this.floor = this.flatTex(groundMap(w.map), w.map.w, w.map.h, false);
    for (const k of [this.gl.TEXTURE_WRAP_S, this.gl.TEXTURE_WRAP_T]) this.gl.texParameteri(this.gl.TEXTURE_2D, k, this.gl.CLAMP_TO_EDGE);
    this.bits.length = this.stains.length = this.gibs.length = 0;
    this.body.clear();
    this.sh.at = null;
  }
  dropChunk(c) {
    this.drop(c.solid);
    this.drop(c.ground);
  }

  // 附近還沒做的地圖塊：近的先做，一幀最多花 ms 毫秒（剛進去的時候一次做完）
  prepare(x, y, far, ms) {
    const { w } = this;
    const dirty = w.dirty.splice(0);
    if (dirty.length) {
      w.light = lightField(w); // 門開了，室內會變亮
      const redo = new Set();
      for (const [tx, ty] of dirty) for (let dy = -8; dy <= 8; dy += 8) for (let dx = -8; dx <= 8; dx += 8) redo.add(key(Math.floor((tx + dx) / CHUNK), Math.floor((ty + dy) / CHUNK)));
      for (const k of redo) {
        const c = this.chunks.get(k);
        if (!c) continue;
        this.dropChunk(c);
        this.make(k, c.cx, c.cy);
      }
      this.sh.at = null;
    }
    const t0 = performance.now();
    const todo = [];
    const nx = Math.ceil(w.map.w / CHUNK) + BORDER;
    const ny = Math.ceil(w.map.h / CHUNK) + BORDER;
    for (let cy = -BORDER; cy < ny; cy++) for (let cx = -BORDER; cx < nx; cx++) {
      const d = chunkDist(cx, cy, x, y);
      if (d < far && !this.chunks.has(key(cx, cy))) todo.push([d, cx, cy]);
    }
    todo.sort((a, b) => a[0] - b[0]);
    for (const [, cx, cy] of todo) {
      this.make(key(cx, cy), cx, cy);
      if (performance.now() - t0 > ms) break;
    }
  }

  make(k, cx, cy) {
    const c = buildChunk(this.w, cx, cy);
    // 同一種的排在一起
    const groups = [];
    for (const p of c.props) (groups[p[0]] ??= []).push(...p.slice(1));
    this.chunks.set(k, { cx, cy, solid: this.mesh(c.solid, 'mats'), ground: this.mesh(c.ground, 'mats'), props: groups.map((g) => g && new Float32Array(g)) });
  }

  // 遊戲裡發生的事 → 碎屑、血、煙
  onEvent(e) {
    const d = e.d ?? { x: 0, y: 0, z: 0 };
    const q = () => (Math.random() - 0.5) * 2;
    const add = (n, col, speed, size, life, up = 1) => {
      for (let i = 0; i < n; i++) this.bits.push({ kind: 3, a: 1, x: e.x, y: e.y, z: e.z, vx: (q() * 0.7 - d.x * 0.5) * speed, vy: (q() * 0.7 - d.y * 0.5) * speed, vz: (q() * 0.6 + up * 0.5) * speed, s: size * (0.4 + Math.random()), t: life * (0.6 + Math.random() * 0.6), life, col, g: 9.8 });
    };
    const puff = (n, col, size, life, a, sp = 0.5) => {
      for (let i = 0; i < n; i++) this.bits.push({ kind: 2, a, x: e.x - d.x * 0.08, y: e.y - d.y * 0.08, z: e.z - d.z * 0.08, vx: (q() * 0.5 - d.x) * sp, vy: (q() * 0.5 - d.y) * sp, vz: (0.35 + Math.random() * 0.5) * sp, s: size * (0.7 + Math.random() * 0.6), t: life * (0.7 + Math.random() * 0.5), life, col, g: 0, grow: 2.4 });
    };
    if (e.type === 'impact') {
      const wood = e.b === 5 || e.b === 3 || e.b === 9;
      const col = wood ? [0.2, 0.13, 0.07] : e.b === -1 ? [0.12, 0.085, 0.05] : [0.3, 0.28, 0.25];
      add(10, col, 2.6, 0.018, 0.6);
      puff(e.b === -1 ? 4 : 3, e.b === -1 ? [0.3, 0.23, 0.16] : [0.42, 0.39, 0.35], 0.08, 0.5, 0.4, 0.9);
    } else if (e.type === 'hit' && e.id !== 0) {
      this.bleed(e);
    } else if (e.type === 'kill') this.fall(e);
    else if (e.type === 'shot') {
      if (e.id === 0) {
        this.flash = 0.05;
        this.fired = true;
      }
      else (this.flashes ??= []).push({ id: e.id, t: NIGHT.flash, at: Number.isFinite(e.x) ? [e.x, 1.4, e.y] : null });
    }
    if (this.bits.length > 400) this.bits.splice(0, this.bits.length - 400);
  }

  // ---------- 血 ----------

  stateOf(e) {
    let S = this.body.get(e.id);
    if (!S) this.body.set(e.id, (S = { anim: newAnim(e), wounds: {} }));
    return S;
  }
  stain(s) {
    if (!s) return;
    this.stains.push({ t: 0, a0: 0.96, ...s });
    if (this.stains.length > GORE.stains) this.stains.shift();
  }
  fling(o, v, size, life = 1.2) {
    if (this.bits.length < 420) this.bits.push({ kind: 3, blood: true, a: 1, x: o[0], y: o[2], z: o[1], vx: v[0], vy: v[2], vz: v[1], s: size * (0.5 + Math.random() * 0.8), t: life, life, col: [0.055, 0.003, 0.0025], g: 9.8 });
  }
  // 中彈：往前後噴、身上留下彈孔、後面的牆和地上濺到
  bleed(e) {
    const { w } = this;
    const { d } = e;
    const foe = w.enemies.find((x) => x.id === e.id);
    const big = e.head || WEAPONS[e.gun].type === 'sniper';
    const q = () => (Math.random() - 0.5) * 2;
    const one = WEAPONS[e.gun].pellets > 1 ? 0.35 : 1; // 霰彈一次好幾顆，每一顆少一點
    const far = [e.x + d.x * 0.4, e.z + d.z * 0.4, e.y + d.y * 0.4];
    for (let i = 0; i < (big ? 22 : 12) * one; i++) {
      const k = 1.2 + Math.random() * (big ? 5 : 3.2);
      this.fling(far, [d.x * k + q() * 1.1, d.z * k + 0.7 + q() * 1.1, d.y * k + q() * 1.1], 0.011);
    }
    for (let i = 0; i < 5 * one; i++) this.fling([e.x, e.z, e.y], [-d.x * 1.2 + q() * 0.8, 0.5 + q() * 0.7, -d.y * 1.2 + q() * 0.8], 0.009);
    for (let i = 0; i < (big ? 3 : 1) * one; i++) this.bits.push({ kind: 2, a: 0.4, x: far[0], y: far[2], z: far[1], vx: d.x * 1.6 + q() * 0.5, vy: d.y * 1.6 + q() * 0.5, vz: 0.2 + q() * 0.4, s: big ? 0.07 : 0.045, t: 0.26, life: 0.26, col: [0.085, 0.006, 0.005], g: 0, grow: 2.2 });
    if (Math.random() < one) {
      for (let i = 0; i < (big ? 5 : 2); i++) {
        const a = { x: d.x + q() * 0.22, y: d.y + q() * 0.22, z: d.z + q() * 0.18 - 0.08 };
        const l = Math.hypot(a.x, a.y, a.z);
        this.stain(splash(w, { x: far[0], y: far[2], z: far[1] }, { x: a.x / l, y: a.y / l, z: a.z / l }, 3.2, (big ? 0.13 : 0.08) * (0.5 + Math.random())));
      }
    }
    if (foe) this.mark(foe, [e.x, e.z, e.y], big ? 0.13 : 0.085);
  }
  // 身上的傷：找最近的那一節，記在那一節自己的座標上（人怎麼動都跟著）
  mark(e, p, size) {
    const S = this.stateOf(e);
    const out = new Parts();
    drawScav(out, { ...e, dead: false }, 1, { ...S.anim });
    let best = null;
    for (const [name, M, , tag] of out.list) {
      if (!tag || tag === 'hat') continue;
      if (!this.boxes[name]) this.wear(name, false);
      const l = relative(M, { o: p, r: [1, 0, 0], u: [0, 1, 0], f: [0, 0, 1] }).o;
      const [lo, hi] = this.boxes[name];
      const c = l.map((v, i) => Math.max(lo[i], Math.min(hi[i], v)));
      const d = Math.hypot(...l.map((v, i) => v - c[i])) + (/lower|upper/.test(tag) ? 0.03 : 0);
      if (!best || d < best.d) best = { d, tag, c, mid: lo.map((v, i) => (v + hi[i]) / 2) };
    }
    if (!best) return;
    this.wound(S, best.tag, best.c, size);
  }
  // 每一節最多四個，滿了就換掉最舊的。size 小於 0：整片的血，沒有彈孔
  wound(S, tag, c, size) {
    const l = (S.wounds[tag] ??= []);
    if (l.length >= 16) l.splice(0, 4);
    l.push(...c, size);
  }
  // 倒下：斷掉的地方飛出去、帽子掉、身體下面慢慢流出一灘
  fall(ev) {
    const { w } = this;
    const e = w.enemies.find((x) => x.id === ev.id);
    if (!e) return;
    const S = this.stateOf(e);
    const out = new Parts();
    const whole = { ...e, death: { ...e.death, gone: [] } };
    const bones = drawScav(out, whole, 1, S.anim);
    const man = out.list.find(([n]) => n.startsWith('man.'))[0].split('.').slice(0, 2).join('.');
    const hat = S.anim.hat && ev.head && (ev.gone.includes('head') || Math.random() < GORE.hat);
    if (hat) S.anim.hat = false;
    for (const g of severed(bones, ev, man, hat)) {
      g.wounds = {};
      for (const [, , cut] of g.parts) if (cut) g.wounds[cut] = [...CUT_AT[cut], -0.13];
      this.gibs.push(g);
    }
    if (this.gibs.length > GORE.gibs) this.gibs.splice(0, this.gibs.length - GORE.gibs);
    for (const g of ev.gone) {
      const s = g.at(-1);
      const next = { upper: 'torso', lower: `upper${s}`, thigh: 'torso', shin: `thigh${s}`, head: 'torso' }[g.replace(/[LR]$/, '')];
      const at3 = { lower: [0, 0, 0.27], shin: [0, -0.43, 0], head: [0, 0.68, 0], upper: [s === 'L' ? -0.18 : 0.18, 0.6, 0], thigh: [s === 'L' ? -0.1 : 0.1, -0.04, 0] }[g.replace(/[LR]$/, '')];
      this.wound(S, next, at3, g === 'head' ? -0.2 : -0.15);
      const o = bones[g]?.o ?? [e.x, 1.4, e.y];
      for (let i = 0; i < (g === 'head' ? 34 : 18); i++) this.fling(o, [ev.dir.x * 2 + (Math.random() - 0.5) * 4, 1 + Math.random() * 2.6, ev.dir.y * 2 + (Math.random() - 0.5) * 4], 0.014);
    }
    S.flow = { t: 0, gone: ev.gone.length > 0, made: false };
  }
  // 飛在空中的肢體會滴血；落地的地方留一塊
  drip(g) {
    if (!g.bleed) return;
    if (g.land > (g.seen ?? 0)) {
      g.seen = g.land;
      this.stain(groundStain(this.w, g.M.o[0], g.M.o[2], (0.09 + Math.random() * 0.07) * (g.bleed + 0.3)));
    }
    if (!g.rest && g.t < 1.5 && Math.random() < 0.6 * g.bleed) this.fling(g.M.o, g.v.map((v) => v * 0.6 + (Math.random() - 0.5) * 0.7), 0.01);
  }
  // 屍體：斷口一陣一陣地噴、身體下面的血灘慢慢變大
  flow(v) {
    for (const m of this.men) {
      const { e, bones } = m;
      const S = this.body.get(e.id);
      if (!e.dead || !S?.flow) continue;
      const f = S.flow;
      f.t += v.dt;
      if (v.dt > 0 && f.t < GORE.spurt) {
        const beat = Math.max(0, Math.sin(f.t * 13)) * (1 - f.t / GORE.spurt);
        for (const [k, J] of Object.entries(bones)) {
          if (!k.startsWith('cut.')) continue;
          const l = Math.hypot(...J.f);
          for (let n = beat * v.dt * 190 + Math.random(); n > 1; n--) this.fling(J.o, J.f.map((q) => (q / l) * (1.2 + beat * 2.2) + (Math.random() - 0.5) * 0.7), 0.011);
        }
      }
      if (!f.made && e.deadT > 0.9) {
        f.made = true;
        const [r, T] = GORE.pool;
        const spots = Object.entries(bones).filter(([k]) => k.startsWith('cut.')).map(([, J]) => [J.o, 0.75]);
        for (const [o, k] of [[bones.body.o.map((q, i) => q + bones.body.u[i] * 0.3), f.gone ? 0.75 : 1], ...spots]) this.stain({ ...groundStain(this.w, o[0], o[2], r * k * (0.75 + Math.random() * 0.3)), grow: T });
      }
    }
  }
  drawStains(v, eye) {
    for (const s of this.stains) {
      s.t += v.dt;
      const d = Math.hypot(s.c[0] - eye[0], s.c[2] - eye[2]);
      if (d > 45) continue;
      const k = s.grow ? 0.25 + 0.75 * (1 - (1 - Math.min(1, s.t / s.grow)) ** 2) : Math.min(1, 0.6 + s.t * 5);
      this.quad(s.c, s.a.map((q) => q * k), s.b.map((q) => q * k), 4, [this.lightAt({ x: s.c[0], y: s.c[2] }), Math.min(1, s.t / 90), 0], s.a0 * Math.min(1, (45 - d) / 10));
    }
  }

  // ---------- 畫 ----------

  use(name, vals = {}) {
    const { gl } = this;
    const P = this.p[name];
    gl.useProgram(P.pr);
    this.cur = P;
    this.set({ ...this.common, ...vals });
  }
  set(vals) {
    const { gl } = this;
    for (const [k, v] of Object.entries(vals)) {
      const u = this.cur.u[k];
      if (!u || v === undefined) continue;
      const [l, t] = u;
      if (t === gl.FLOAT) gl.uniform1f(l, v);
      else if (t === gl.FLOAT_VEC3) gl.uniform3fv(l, v);
      else if (t === gl.FLOAT_VEC4) gl.uniform4fv(l, v);
      else if (t === gl.FLOAT_VEC2) gl.uniform2fv(l, v);
      else if (t === gl.FLOAT_MAT4) gl.uniformMatrix4fv(l, false, v);
      else if (t === gl.FLOAT_MAT3) gl.uniformMatrix3fv(l, false, v);
      else gl.uniform1i(l, v);
    }
  }
  bind(unit, target, tex) {
    const { gl } = this;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(target, tex);
  }
  // 0 顏色、1 起伏、2 影子、3 雜訊、4 地面的表、5～7 後製
  useTex(name) {
    if (this.bound === name) return;
    this.bound = name;
    this.bind(0, this.gl.TEXTURE_2D_ARRAY, this.tex[name].col);
    this.bind(1, this.gl.TEXTURE_2D_ARRAY, this.tex[name].nrm);
  }

  // 看得到（或影子範圍裡）的東西挑出來，近的放細的、遠的放簡單的
  gather(eye, far, visible) {
    const { q } = this;
    for (const p of this.props) for (const l of Object.values(p.pools)) l.n = 0;
    const push = (l, a, i) => {
      const n = l.n * PROP_SIZE;
      if (n + PROP_SIZE > l.a.length) {
        const b = new Float32Array(l.a.length * 2);
        b.set(l.a);
        l.a = b;
      }
      for (let k = 0; k < PROP_SIZE; k++) l.a[n + k] = a[i + k];
      l.n++;
    };
    const { zoom } = this; // 狙擊鏡放大的時候，遠的東西也要畫細的
    const sun2 = ((q.layers > 1 ? LIMIT[1] : LIMIT[0]) * 1.5 + 6) ** 2;
    const grass2 = q.grass ** 2;
    const farShadow = q.layers > 2 ? (LIMIT[2] * 1.3) ** 2 : 0;
    for (const c of this.chunks.values()) {
      const cd = chunkDist(c.cx, c.cy, eye[0], eye[2]);
      if (cd > far) continue;
      const vis = visible(c);
      const shad = cd * cd < Math.max(sun2, farShadow);
      if (!vis && !shad) continue;
      for (let k = 0; k < c.props.length; k++) {
        const a = c.props[k];
        if (!a) continue;
        const P = this.props[k];
        const near2 = ((P.nearD ? Math.min(P.nearD, q.near) : q.near) * zoom) ** 2;
        const sunNear = Math.min(near2, 20 ** 2);
        if (P.fade && (!vis || cd > q.grass)) continue;
        for (let i = 0; i < a.length; i += PROP_SIZE) {
          const dx = a[i] - eye[0];
          const dy = a[i + 2] - eye[2];
          const d2 = dx * dx + dy * dy;
          if (P.fade) {
            if (d2 < grass2) push(P.pools.near, a, i);
            continue;
          }
          if (vis) push(d2 < near2 ? P.pools.near : P.pools.far, a, i);
          if (d2 < sun2) push(d2 < sunNear ? P.pools.sun : P.pools.sunFar, a, i);
          else if (d2 < farShadow) push(P.pools.sunFar, a, i);
        }
      }
    }
    const { gl } = this;
    for (const p of this.props) for (const l of Object.values(p.pools)) {
      if (!l.n) continue;
      gl.bindBuffer(gl.ARRAY_BUFFER, l.buf);
      gl.bufferData(gl.ARRAY_BUFFER, l.a.subarray(0, l.n * PROP_SIZE), gl.STREAM_DRAW);
    }
  }
  drawProps(tex, pairs, fadeOnly = null) {
    const { gl } = this;
    for (const p of this.props) {
      if (fadeOnly !== null && p.fade !== fadeOnly) continue;
      for (const [pool, lod] of pairs) {
        const l = p.pools[pool];
        if (!l.n) continue;
        for (const m of p[lod]) {
          if (tex === 'solid' ? m.tex === 'leaf' : m.tex !== tex) continue;
          if (tex === 'solid') this.useTex(m.tex);
          gl.bindVertexArray(m.vao);
          gl.bindBuffer(gl.ARRAY_BUFFER, l.buf);
          gl.vertexAttribPointer(5, 4, gl.FLOAT, false, PROP_SIZE * 4, 0);
          gl.vertexAttribPointer(6, 4, gl.FLOAT, false, PROP_SIZE * 4, 16);
          gl.drawArraysInstanced(gl.TRIANGLES, 0, m.n, l.n);
          this.drawn += (m.n / 3) * l.n;
        }
      }
    }
  }
  drawMesh(m) {
    const { gl } = this;
    if (!m.n) return;
    gl.bindVertexArray(m.vao);
    gl.drawArrays(gl.TRIANGLES, 0, m.n);
    this.drawn += m.n / 3;
  }
  // wounds：身上的傷（哪一節 → [x, y, z, 多大] 接成一排）
  drawParts(list, base = null, tints = true, lo = false, wounds = null) {
    for (const [name, M, tint, tag] of list) {
      const meshes = (lo && this.parts[`${name}~`]) || this.parts[name] || this.wear(name, lo);
      if (tints) {
        const hurt = wounds?.[tag];
        const man = name.startsWith('man.');
        this.set({ model: mat4(base ? base(M) : M), tint: [tint, tint, tint], wounds: hurt ? hurt.length / 4 : 0, wet: name.startsWith('gore.') ? 1 : 0, grime: man ? (/shin|open/.test(name) ? 0.9 : /head/.test(name) ? 0.35 : 0.6) : 0 });
        if (hurt) this.set({ wound: hurt });
      }
      else this.set({ model: mat4(M) });
      for (const m of meshes) {
        if (tints) this.useTex(m.tex);
        this.drawMesh(m);
      }
    }
    this.set({ model: EYE4, tint: [1, 1, 1], ...(tints ? { wounds: 0, wet: 0, grime: 0 } : {}) });
  }
  // 士兵的衣服用到才做
  wear(name, lo) {
    const i = Number(name.split('.')[1]);
    for (const lod of [1, 2]) {
      Geo.lod = lod;
      for (const [k, g] of Object.entries(buildOutfit(i))) {
        if (lod === 1) this.boxes[`man.${i}.${k}`] = sizeOf(g);
        this.parts[`man.${i}.${k}${lod > 1 ? '~' : ''}`] = [this.mesh(g, 'mats')];
      }
    }
    Geo.lod = 1;
    return this.parts[lo ? `${name}~` : name];
  }

  shadows(eye, f) {
    const { gl, q, sh } = this;
    gl.viewport(0, 0, q.shadow, q.shadow);
    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(1.6, 2.5);
    gl.colorMask(false, false, false, false);
    for (let c = 0; c < q.layers; c++) {
      const R = LIMIT[c];
      // 最遠的那一層不用每幀重畫
      if (c === 2) {
        const moved = sh.at ? Math.hypot(sh.at[0] - eye[0], sh.at[2] - eye[2]) + Math.abs(sh.at[3] - f[0]) * 40 + Math.abs(sh.at[4] - f[2]) * 40 : 99;
        if (moved < 6 && sh.age++ < 30) continue;
        sh.at = [...eye, f[0], f[2]];
        sh.age = 0;
      }
      const l = Math.hypot(f[0], f[2]) || 1;
      const mid = [eye[0] + (f[0] / l) * R * 0.5, 1, eye[2] + (f[2] / l) * R * 0.5];
      sh.M[c] = sunMatrix(mid, R, q.shadow);
      gl.bindFramebuffer(gl.FRAMEBUFFER, sh.fb[c]);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      this.use('depth', { vp: sh.M[c], model: EYE4, fade: 0 });
      for (const k of this.chunks.values()) if (chunkDist(k.cx, k.cy, mid[0], mid[2]) < R * 1.25 + 8) this.drawMesh(k.solid);
      this.drawProps('solid', c < 2 ? [['sun', 'near'], ['sunFar', 'far']] : [['sun', 'far'], ['sunFar', 'far']], false);
      if (c < 2) for (const m of this.men) if (m.d < R * 1.3) this.drawParts(m.list, null, false, c > 0 || m.lo);
      if (c === 0) for (const g of this.gibs) this.drawParts(g.list, null, false, true);
      this.use('depthLeaf', { vp: sh.M[c], model: EYE4, fade: 0 });
      this.useTex('leaf');
      gl.disable(gl.POLYGON_OFFSET_FILL);
      this.drawProps('leaf', c < 2 ? [['sun', 'near'], ['sunFar', 'far']] : [['sun', 'far'], ['sunFar', 'far']], false);
      gl.enable(gl.POLYGON_OFFSET_FILL);
    }
    gl.colorMask(true, true, true, true);
    gl.disable(gl.POLYGON_OFFSET_FILL);
  }

  // v：{ yaw, pitch, alpha, dt, fov, far, aim, lower, run, bob, move, reload, feed, cycle, slide }
  render(v) {
    const { gl, w, canvas, q } = this;
    this.targets();
    const p = w.player;
    const { W, H } = this.scene;
    this.time += v.dt;
    this.frame++;
    this.drawn = 0;
    this.bound = '';
    const lerp = (a, b) => a + (b - a) * v.alpha;
    const yaw = v.yaw + v.kickYaw;
    const pitch = v.pitch + v.kick;
    const off = lerp(p.pleanOff, p.leanOff);
    const lean = off / MOVES.lean; // -1～1
    const eye = [lerp(p.px, p.x) - Math.sin(v.yaw) * off, lerp(p.peye, p.eye) - p.leanDrop + Math.sin(v.bob * 2) * 0.018 * v.move, lerp(p.py, p.y) + Math.cos(v.yaw) * off];
    const roll = lean * MOVES.leanRoll * (Math.PI / 180) + (v.roll ?? 0);
    const aspect = canvas.width / canvas.height;
    const fy = fovYOf(v.fov, aspect);
    const B = basis(yaw, pitch, roll);
    const tanF = [Math.tan(fy / 2) * aspect, Math.tan(fy / 2)];
    const cam = new Float32Array([...B.r, ...B.u, ...B.f]);
    const farZ = v.far + 60;
    const vp = viewProj(eye, yaw, pitch, fy, aspect, NEAR, farZ, roll);
    this.zoom = Math.max(1, Math.min(2.2, 0.84 / tanF[0]));
    const half = Math.atan(Math.hypot(...tanF));
    const visible = (c) => {
      if (Math.abs(pitch) > 0.7) return true;
      const dx = (c.cx + 0.5) * CHUNK - eye[0];
      const dy = (c.cy + 0.5) * CHUNK - eye[2];
      const d = Math.hypot(dx, dy);
      const R = CHUNK * 0.8;
      return d < R || dx * Math.cos(yaw) + dy * Math.sin(yaw) >= Math.cos(half) * d - R;
    };

    // 敵人
    for (const e of w.enemies) {
      const near = Math.hypot(e.x - eye[0], e.y - eye[2]) < v.far;
      if (near && !e.dead) animate(this.stateOf(e).anim, e, v.dt);
    }
    for (const g of this.gibs) {
      stepGib(w, g, v.dt);
      g.list = g.parts.map(([name, P, tag]) => [name, inside(g.M, P), 1, tag ?? '']);
      this.drip(g);
    }
    this.men = [];
    for (const e of w.enemies) {
      const dx = e.x - eye[0];
      const dy = e.y - eye[2];
      const d = Math.hypot(dx, dy);
      const see = Math.abs(pitch) > 0.7 || d < 3 || dx * Math.cos(yaw) + dy * Math.sin(yaw) >= Math.cos(half) * d - 2;
      if (d > v.far || (!see && d > 45)) continue;
      const out = new Parts();
      const S = this.stateOf(e);
      const bones = drawScav(out, e, v.alpha, S.anim);
      this.men.push({ list: out.list, e, bones, wounds: S.wounds, d, see, lo: d > 22 * this.zoom, sky: this.lightAt(e) });
    }
    this.gather(eye, v.far, visible);

    gl.disable(gl.BLEND);
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(true);
    gl.depthRange(0, 1);
    gl.vertexAttrib4f(5, 0, 0, 0, 0);
    gl.vertexAttrib4f(6, 1, 1, 1, 1);
    this.common = { eye, eyeV: eye, far: v.far, time: this.time, noise: 3, tex: 0, nrm: 1, shTex: 2, floorT: 4, vol: q.rays ? 1 : 0, shN: q.layers, shR: LIMIT.map((r) => r * 1.2) };
    this.shadows(eye, B.f);
    this.bind(2, gl.TEXTURE_2D_ARRAY, this.sh.tex);
    this.bind(3, gl.TEXTURE_2D, this.noise);
    this.bind(4, gl.TEXTURE_2D, this.floor);
    const shM = new Float32Array(48);
    this.sh.M.forEach((m, i) => shM.set(m, i * 16));
    Object.assign(this.common, this.night(v, eye, B), { shM, vp, model: EYE4, fade: 0, skyMul: 1, tint: [1, 1, 1], noShade: 0, cam, tanF, mapSize: [w.map.w, w.map.h] });

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.scene.ms ?? this.scene.fb);
    gl.viewport(0, 0, W, H);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.depthRange(GUN_DEPTH, 1);

    // 手上的槍先畫：後面被擋住的就不用算
    let view = null;
    if (!v.hideGun) {
      this.out.clear();
      view = drawViewGun(this.out, v.gun ?? p.guns[p.slot].id, { ...v, lean });
      const dir = (a) => [0, 1, 2].map((i) => B.r[i] * a[0] + B.u[i] * a[1] - B.f[i] * a[2]);
      const toWorld = (M) => ({ o: dir(M.o).map((n, i) => n + eye[i]), r: dir(M.r), u: dir(M.u), f: dir(M.f) });
      view.vp = viewProj(eye, yaw, pitch, fovYOf(68, aspect), aspect, 0.012, 8, roll);
      view.world = toWorld;
      gl.depthRange(0, GUN_DEPTH * 0.98);
      const k = this.flash > 0 ? 1.7 : 1;
      this.use('solid', { vp: view.vp, noShade: 1, skyMul: this.lightAt(p) });
      this.drawParts(this.out.list.map(([n, M]) => [n, M, k]), toWorld);
      gl.depthRange(GUN_DEPTH, 1);
    }

    const vis = [...this.chunks.values()].filter((c) => chunkDist(c.cx, c.cy, eye[0], eye[2]) < v.far && visible(c)).sort((a, b) => chunkDist(a.cx, a.cy, eye[0], eye[2]) - chunkDist(b.cx, b.cy, eye[0], eye[2]));
    this.use('solid');
    this.useTex('mats');
    for (const c of vis) this.drawMesh(c.solid);
    this.drawProps('solid', [['near', 'near'], ['far', 'far']]);
    for (const m of this.men) {
      if (!m.see) continue;
      this.set({ skyMul: m.sky });
      this.drawParts(m.list, null, true, m.lo, m.wounds);
    }
    for (const g of this.gibs) {
      this.set({ skyMul: this.lightAt({ x: g.M.o[0], y: g.M.o[2] }) });
      this.drawParts(g.list, null, true, Math.hypot(g.M.o[0] - eye[0], g.M.o[2] - eye[2]) > 22 * this.zoom, g.wounds);
    }
    this.use('leaf');
    this.useTex('leaf');
    if (this.scene.ms) gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE);
    this.drawProps('leaf', [['near', 'near'], ['far', 'far']], false);
    this.set({ fade: q.grass });
    this.drawProps('leaf', [['near', 'near']], true);
    gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE);
    this.use('ground');
    this.useTex('mats');
    for (const c of vis) this.drawMesh(c.ground);
    this.use('sky');
    gl.bindVertexArray(this.empty);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    this.effects(v, eye, B);
    this.flushFx(vp);
    if (view) this.gunFx(v, view, B, p);

    if (this.scene.ms) {
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.scene.ms);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.scene.fb);
      gl.blitFramebuffer(0, 0, W, H, 0, 0, W, H, gl.COLOR_BUFFER_BIT, gl.NEAREST);
      gl.blitFramebuffer(0, 0, W, H, 0, 0, W, H, gl.DEPTH_BUFFER_BIT, gl.NEAREST);
      gl.invalidateFramebuffer(gl.READ_FRAMEBUFFER, [gl.COLOR_ATTACHMENT0, gl.DEPTH_ATTACHMENT]);
    }
    this.post(v, farZ, p);
  }

  // 自己的燈、槍口的火光
  night(v, eye, B) {
    const type = WEAPONS[v.gun]?.type;
    const a = v.aim;
    const cone = NIGHT.cone + (NIGHT.aimCone - NIGHT.cone) * a;
    const range = NIGHT.range + (NIGHT.aimRange * (type === 'sniper' ? NIGHT.scope : 1) - NIGHT.range) * a;
    const cos = (deg) => Math.cos((deg * Math.PI) / 180);
    const pts = new Float32Array(12);
    const put = (i, c, k) => pts.set([...c, k], i * 4);
    if (this.flash > 0) put(0, eye.map((q, i) => q + B.f[i] * 1.1 + B.r[i] * 0.15), 1);
    (this.flashes ?? []).slice(-2).forEach((f, i) => f.at && put(i + 1, f.at, 0.8));
    return {
      beam: [range, cos(cone / 2 + NIGHT.soft / 2), cos(Math.max(1, cone / 2 - NIGHT.soft / 2)), 1],
      beamF: B.f,
      beamO: eye.map((q, i) => q + B.r[i] * 0.22 + (i === 1 ? 0.2 : 0)), // 燈在右上方一點，東西才有立體感
      pts,
    };
  }

  pass(name, target, vals) {
    const { gl, canvas } = this;
    gl.bindFramebuffer(gl.FRAMEBUFFER, target?.fb ?? null);
    gl.viewport(0, 0, target?.w ?? canvas.width, target?.h ?? canvas.height);
    this.use(name, vals);
    gl.bindVertexArray(this.empty);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  post(v, farZ, p) {
    const { gl, scene, rays, bloom, q } = this;
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.depthRange(0, 1);
    const T = gl.TEXTURE_2D;
    if (rays) {
      const a = (farZ + NEAR) / (NEAR - farZ);
      const b = (2 * farZ * NEAR) / (NEAR - farZ);
      const s = (1 - GUN_DEPTH) / 2;
      this.bind(5, T, scene.depth);
      this.pass('rays', rays[0], { depth: 5, zz: [-s * b, GUN_DEPTH + s - s * a], steps: q.rays });
      this.bind(5, T, rays[0].tex);
      this.pass('blur', rays[1], { src: 5, dir: [1 / rays[0].w, 0] });
      this.bind(5, T, rays[1].tex);
      this.pass('blur', rays[0], { src: 5, dir: [0, 1 / rays[0].h] });
    }
    if (bloom.length) {
      let from = scene.color;
      for (const [i, b] of bloom.entries()) {
        this.bind(5, T, from);
        this.pass('down', b, { src: 5, first: i === 0 ? 1 : 0 });
        from = b.tex;
      }
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      for (let i = bloom.length - 1; i > 0; i--) {
        this.bind(5, T, bloom[i].tex);
        this.pass('up', bloom[i - 1], { src: 5 });
      }
      gl.disable(gl.BLEND);
    }
    // 眼睛適應：室內慢慢變亮
    const want = 1 + (1 - this.lightAt(p)) * 0.12;
    this.expo += (want - this.expo) * (1 - Math.exp(-Math.max(v.dt, this.frame < 3 ? 9 : 0) * 1.6));
    this.bind(5, T, scene.color);
    this.bind(6, T, bloom.length ? bloom[0].tex : this.black);
    this.bind(7, T, rays ? rays[0].tex : this.black);
    this.pass('final', null, { src: 5, bloom: 6, rays: 7, expo: this.expo * EXPOSURE * (v.bright ?? 1), dead: p.dead ? 1 : 0, px: [1 / scene.W, 1 / scene.H] });
  }

  // 站的地方看得到多少天空（室內暗）
  lightAt(e) {
    const { map, light } = this.w;
    const x = Math.floor(e.x);
    const y = Math.floor(e.y);
    return map.inBounds(x, y) ? light[y * map.w + x] : 1;
  }

  // ---------- 發光、半透明的東西 ----------

  quad(c, a, b, kind, col, alpha = 0) {
    const { fx } = this;
    if ((fx.n + 6) * FXN > fx.a.length) return;
    for (const [s, t] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]) {
      const o = fx.n++ * FXN;
      for (let i = 0; i < 3; i++) fx.a[o + i] = c[i] + a[i] * s + b[i] * t;
      fx.a[o + 3] = (s + 1) / 2;
      fx.a[o + 4] = (t + 1) / 2;
      fx.a[o + 5] = col[0];
      fx.a[o + 6] = col[1];
      fx.a[o + 7] = col[2];
      fx.a[o + 8] = alpha;
      fx.a[o + 9] = kind;
    }
  }
  flushFx(vp) {
    const { gl, fx } = this;
    if (!fx.n) return;
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    this.use('fx', { vp });
    gl.bindVertexArray(fx.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, fx.buf);
    gl.bufferData(gl.ARRAY_BUFFER, fx.a.subarray(0, fx.n * FXN), gl.STREAM_DRAW);
    gl.drawArrays(gl.TRIANGLES, 0, fx.n);
    fx.n = 0;
    gl.depthMask(true);
    gl.disable(gl.BLEND);
  }
  effects(v, eye, B) {
    const { w } = this;
    const mul = (a, k) => a.map((q) => q * k);
    // 子彈：一條亮亮的線（從上一步的位置到現在）
    for (const b of w.bullets) {
      if (b.gone < 1.5) continue;
      const l = Math.min(b.gone - 1, Math.max(1.6, (b.speed / 60) * 0.8)) / 2;
      const d = [b.d.x, b.d.z, b.d.y];
      const c = [b.x - d[0] * l, b.z - d[1] * l, b.y - d[2] * l];
      const e = c.map((q, i) => q - eye[i]);
      const side = [d[1] * e[2] - d[2] * e[1], d[2] * e[0] - d[0] * e[2], d[0] * e[1] - d[1] * e[0]];
      const n = Math.hypot(...side) || 1;
      this.quad(c, mul(d, l), mul(side, (0.011 + Math.hypot(...e) * 0.0009) / n), 0, b.by === 0 ? [9, 5.6, 2.2] : [10, 3.8, 1.4]);
    }
    this.drawStains(v, eye);
    this.flow(v);
    for (const q of this.bits) {
      q.t -= v.dt;
      q.vz -= q.g * v.dt;
      if (!q.g) for (const k of ['vx', 'vy', 'vz']) q[k] *= Math.exp(-2.5 * v.dt);
      q.x += q.vx * v.dt;
      q.y += q.vy * v.dt;
      q.z = Math.max(0.01, q.z + q.vz * v.dt);
      if (q.blood) {
        // 血滴：飛的時候拉長，落地變成一小點
        if (q.z <= floorAt(w, q.x, q.y)) {
          if (Math.random() < 0.3) this.stain(groundStain(w, q.x, q.y, q.s * (1.6 + Math.random() * 3)));
          q.t = 0;
          continue;
        }
        const V = [q.vx, q.vz, q.vy];
        const n = Math.hypot(...V) || 1;
        const D = V.map((c) => c / n);
        const E = [q.x - eye[0], q.z - eye[1], q.y - eye[2]];
        const side = [D[1] * E[2] - D[2] * E[1], D[2] * E[0] - D[0] * E[2], D[0] * E[1] - D[1] * E[0]];
        const sl = Math.hypot(...side) || 1;
        this.quad([q.x, q.z, q.y], mul(D, q.s + n * 0.009), mul(side, (q.s * 0.75) / sl), 3, q.col, 1);
        continue;
      }
      if (q.z <= 0.01 && q.g) q.vx = q.vy = 0;
      const u = Math.max(0, q.t / q.life);
      const s = q.kind === 2 ? q.s * (1 + (1 - Math.min(1, u)) * q.grow) : q.s;
      this.quad([q.x, q.z, q.y], mul(B.r, s), mul(B.u, s), q.kind, q.col, q.kind === 2 ? q.a * Math.min(1, u * 1.4) : 1);
    }
    this.bits = this.bits.filter((q) => q.t > 0);
    for (const f of this.flashes ?? []) {
      f.t -= v.dt;
      const e = w.enemies.find((x) => x.id === f.id);
      if (!e || e.dead) continue;
      const G = this.men.find((m) => m.e === e)?.bones.gun;
      const c = G ? at(G, ...gunModel(e.gun.id).tip) : at(facing(e.x, 1.4, e.y, e.yaw), 0.1, 0, 1.05);
      f.at = c;
      const s = 0.22 + Math.random() * 0.12;
      this.quad(c, mul(B.r, s), mul(B.u, s), 1, [7, 4.2, 1.8], Math.random());
    }
    if (this.flashes) this.flashes = this.flashes.filter((f) => f.t > 0);
  }
  // 槍口火光、紅點
  gunFx(v, view, B, p) {
    const mul = (a, k) => a.map((q) => q * k);
    const pos = (c) => view.world(joint({ ...CAMERA, o: c }, 0, 0, 0)).o;
    if (view.dot && v.aim > 0.4 && !v.reload) {
      const k = (v.aim - 0.4) / 0.6;
      this.gl.depthRange(0, GUN_DEPTH);
      this.quad(pos(view.dot), mul(B.r, 0.0011), mul(B.u, 0.0011), 0, [6 * k, 0.2 * k, 0.12 * k]);
      this.quad(pos(view.dot), mul(B.r, 0.0035), mul(B.u, 0.0035), 1, [0.35 * k, 0.012 * k, 0.008 * k]);
      this.flushFx(view.vp);
    }
    if (this.flash > 0) {
      const { type } = WEAPONS[p.guns[p.slot].id];
      const s = ({ pistol: 0.055, shotgun: 0.11, sniper: 0.11 }[type] ?? 0.075) * (1 - 0.45 * v.aim); // 瞄準的時候小一點，不要蓋住目標
      const a = Math.random() * 6;
      const c = pos(view.tip);
      this.gl.depthRange(0, GUN_DEPTH);
      this.gl.depthFunc(this.gl.ALWAYS);
      this.quad(c, B.r.map((q, i) => (q * Math.cos(a) + B.u[i] * Math.sin(a)) * s), B.r.map((q, i) => (-q * Math.sin(a) + B.u[i] * Math.cos(a)) * s), 1, [5, 3, 1.25], Math.random()); // 晚上看起來已經很亮，太大會擋住目標
      this.flushFx(view.vp);
      this.gl.depthFunc(this.gl.LEQUAL);
      if (this.fired) {
        this.fired = false; // 一發只冒一次煙
        this.bits.push(...muzzleSmoke(type, v.aim, c, B.r, B.f));
      }
      this.flash -= v.dt;
    }
    this.gl.depthRange(GUN_DEPTH, 1);
  }
}
const EXPOSURE = 0.62;

const sizeOf = (g) => {
  const lo = [9, 9, 9];
  const hi = [-9, -9, -9];
  for (let i = 0; i < g.n; i++) for (let k = 0; k < 3; k++) {
    lo[k] = Math.min(lo[k], g.f[i * 8 + k]);
    hi[k] = Math.max(hi[k], g.f[i * 8 + k]);
  }
  return [lo, hi];
};
const key = (cx, cy) => (cy + 100) * 1000 + cx + 100;
function chunkDist(cx, cy, x, y) {
  const dx = Math.max(cx * CHUNK - x, 0, x - (cx + 1) * CHUNK);
  const dy = Math.max(cy * CHUNK - y, 0, y - (cy + 1) * CHUNK);
  return Math.hypot(dx, dy);
}

// 瞄準時的視角（放大幾倍）
export function zoomFov(fov, gunId, aim) {
  const z = GUNPLAY.zoom[WEAPONS[gunId].type] ?? 1.3;
  const full = (2 * Math.atan(Math.tan((fov * Math.PI) / 360) / z) * 180) / Math.PI;
  return fov + (full - fov) * aim;
}
