// WebGL2 畫面。一幀的順序：影子（太陽看出去的深度）→ 場景（HDR）→ 手上的槍 → 光束和暗角 → 光暈 → 色調
import { BORDER, CHUNK, PROP_SIZE, buildChunk, groundMap, lightField } from './fgeo.js';
import { Geo, GUNTEX, LEAVES, MATS, STRIDE } from './fshape.js';
import { SHADERS, SUN } from './fshader.js';
import { PROPS, buildProps } from './fplants.js';
import { attGeo, buildGun, fist, loadGeo, meleeGeo, sleeve, throwGeo } from './fguns.js';
import { buildDog } from './fbeast.js';
import { buildHand } from './fhand.js';
import { buildGore, buildOutfit, outfitOf } from './fsoldier.js';
import { readModels } from './fassets.js';
import { Parts, CAMERA, drawViewGun, drawViewMelee, drawToss, sightOf, tipOf, facing, joint, at } from './fmodel.js';
import { animate, drawScav, newAnim } from './fbody.js';
import { shapeOf } from './fspec.js';
import { floorAt, groundStain, inside, muzzleSmoke, relative, severed, splash, stepGib } from './fgore.js';
import { lampOf } from './fsim.js';
import { extractDefs, extractStatus } from '../../src/sim/raid.js';
import { smokeRadius } from '../../src/sim/throwables.js';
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
    this.models = models;
    // 會動的零件。槍、衣服、配件用到才做（wear）；名字後面有 ~ 的是遠處用的簡單版
    this.parts = {};
    const one = (fn, n = 4000) => {
      const g = new Geo(n);
      fn(g);
      return [this.mesh(g, 'mats')];
    };
    this.parts['hand.trigger~'] = this.parts['hand.grip~'] = one((g) => g.set('leather', [0.3, 0.28, 0.25]).box(-0.03, -0.04, -0.04, 0.03, 0.04, 0.03), 64);
    this.parts['hand.trigger'] = one((g) => fist(g, 0.02, true)); // 敵人的手
    this.parts['hand.grip'] = one((g) => fist(g, 0.02));
    for (const [k, g] of Object.entries(buildHand())) this.parts[`hand.${k}`] = [this.mesh(g, 'mats')];
    this.parts.sleeve = one((g) => sleeve(g, 'camo', [1, 1, 0.95]));
    this.parts['thing.bag'] = one(bag);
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
    this.fx = { a: new Float32Array(FXN * 6 * 2600), n: 0, buf: gl.createBuffer(), vao: gl.createVertexArray() };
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
    this.booms = [];
    // 林場裡的人手上的槍、身上的衣服先做好，走過去才不會頓一下
    for (const id of new Set(w.enemies.map((e) => e.gun?.id).filter(Boolean))) this.gunParts(id);
    for (const i of new Set(w.enemies.filter((e) => e.type !== 'dog').map(outfitOf))) if (!this.parts[`man.${i}.torso`]) this.wear(`man.${i}.torso`, false);
    for (const it of w.player.weapons) if (it) this.gunParts(it.id);
  }
  gunParts(id) {
    const k = shapeOf(id);
    if (!this.parts[`gun.${k}.body`]) this.wear(`gun.${k}.body`, false);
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
    } else if (e.type === 'hit' && !e.me) {
      this.bleed(e);
    } else if (e.type === 'kill') this.fall(e);
    else if (e.type === 'shot') {
      if (e.bow) return;
      if (e.me) {
        this.flash = e.sup ? 0.02 : 0.05; // 消音的火光很小
        this.sup = e.sup;
        this.fired = true;
      }
      else (this.flashes ??= []).push({ id: e.id, t: NIGHT.flash, at: Number.isFinite(e.x) ? [e.x, 1.4, e.y] : null });
    }
    if (e.type === 'explode') {
      // 爆炸：火光、土、黑煙
      e = { ...e, z: 0.3 };
      this.booms.push({ t: 0, x: e.x, y: e.y, r: e.radius });
      add(46, [0.12, 0.085, 0.05], 7, 0.035, 1.1, 2.2);
      for (let i = 0; i < 26; i++) this.bits.push({ kind: 2, a: 0.75, x: e.x + q() * 0.6, y: e.y + q() * 0.6, z: 0.3 + Math.random() * 0.8, vx: q() * 3, vy: q() * 3, vz: 0.8 + Math.random() * 2.4, s: 0.35 + Math.random() * 0.4, t: 1.4 + Math.random() * 1.4, life: 2.4, col: [0.1, 0.092, 0.085], g: 0, grow: 2.6 });
      
    } else if (e.type === 'flash') this.booms.push({ t: 0, x: e.x, y: e.y, r: e.radius, white: true });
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
    const gun = WEAPONS[e.gun]; // 近戰、被火燒、被咬的沒有槍
    if (e.fire) return;
    const big = e.head || gun?.type === 'sniper' || e.melee;
    const q = () => (Math.random() - 0.5) * 2;
    const one = gun?.pellets > 1 ? 0.35 : 1; // 霰彈一次好幾顆，每一顆少一點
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
    const man = out.list.find(([n]) => n.startsWith('man.'))?.[0].split('.').slice(0, 2).join('.');
    if (!man) return void (S.flow = { t: 0, gone: false, made: false }); // 野狗：不會斷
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
        const man = name.startsWith('man.') || name.startsWith('dog.');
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
  // 零件用到才做：同一組的一次做完（一套衣服、一把槍、全部的配件……），細的、簡單的各一份
  wear(name, lo) {
    const [kind, id] = name.split('.');
    const plain = (list) => Object.fromEntries(Object.entries(list).map(([k, g]) => [k, [{ tex: 'mats', geo: g }]]));
    const make = {
      man: () => [`man.${id}`, plain(buildOutfit(Number(id)))],
      gun: (far) => [`gun.${id}`, buildGun(id, far ? null : this.models)],
      dog: () => ['dog', plain(buildDog())],
      att: () => ['att', plain(attGeo())],
      melee: () => ['melee', plain(meleeGeo())],
      throw: () => ['throw', plain(throwGeo())],
      load: () => ['load', plain(loadGeo())],
    }[kind];
    if (!make) throw new Error(`沒有這個零件：${name}`);
    const body = kind === 'man' || kind === 'dog';
    for (const lod of body || kind === 'gun' ? [1, 2] : [1]) {
      Geo.lod = lod;
      const [head, list] = make(lod > 1);
      for (const [k, l] of Object.entries(list)) {
        if (body && lod === 1) this.boxes[`${head}.${k}`] = sizeOf(l[0].geo);
        this.parts[`${head}.${k}${lod > 1 ? '~' : ''}`] = l.map((q) => this.mesh(q.geo, q.tex));
      }
    }
    Geo.lod = 1;
    if (!this.parts[name]) throw new Error(`沒有這個零件：${name}`);
    return (lo && this.parts[`${name}~`]) || this.parts[name];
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
      if (c === 0) for (const g of [...this.gibs, ...this.things]) this.drawParts(g.list, null, false, true);
      this.use('depthLeaf', { vp: sh.M[c], model: EYE4, fade: 0 });
      this.useTex('leaf');
      gl.disable(gl.POLYGON_OFFSET_FILL);
      this.drawProps('leaf', c < 2 ? [['sun', 'near'], ['sunFar', 'far']] : [['sun', 'far'], ['sunFar', 'far']], false);
      gl.enable(gl.POLYGON_OFFSET_FILL);
    }
    gl.colorMask(true, true, true, true);
    gl.disable(gl.POLYGON_OFFSET_FILL);
  }

  // v：{ yaw, pitch, alpha, dt, fov, far, aim, lower, run, bob, move, reload, feed, cycle, slide, item（手上的：{ kind: 'gun'、'melee', id, att }，空手是 null）, swing, toss }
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
    this.things = this.lying(v, eye);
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
      const it = v.item;
      if (it?.kind === 'gun') view = drawViewGun(this.out, it.id, { ...v, att: it.att, lean });
      else if (it) view = drawViewMelee(this.out, it.id, { ...v, lean }, v.swing);
      else {
        if (v.toss) drawToss(this.out, v.toss);
        view = { tip: [0, 0, -0.5], dot: null };
      }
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
    for (const t of this.things) {
      this.set({ skyMul: t.sky });
      this.drawParts(t.list, null, true, false);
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
    const { range, cone } = lampOf(this.w.player);
    const cos = (deg) => Math.cos((deg * Math.PI) / 180);
    const pts = new Float32Array(24);
    let n = 0;
    const put = (c, k) => n < 6 && pts.set([...c, k], n++ * 4);
    if (this.flash > 0) put(eye.map((q, i) => q + B.f[i] * 1.1 + B.r[i] * 0.15), this.sup ? 0.12 : 1);
    (this.flashes ?? []).slice(-2).forEach((f) => f.at && put(f.at, 0.8));
    for (const b of this.booms) if (b.t < 0.35) put([b.x, 1.1, b.y], (b.white ? 16 : 9) * (1 - b.t / 0.35) ** 2);
    const near = (this.w.fires ?? []).map((f) => [Math.hypot(f.x - eye[0], f.y - eye[2]), f]).filter(([d]) => d < 45).sort((a, b) => a[0] - b[0]);
    for (const [, f] of near.slice(0, 2)) put([f.x, 0.7, f.y], (0.9 + 0.25 * Math.sin(this.time * 13 + f.x)) * Math.min(1, (f.dur - f.t) / 1.5));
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
    for (const b of w.flying) {
      if (b.gone < 1.5) continue;
      const l = Math.min(b.gone - 1, Math.max(1.6, (b.speed / 60) * 0.8)) / 2;
      const d = [b.d.x, b.d.z, b.d.y];
      const c = [b.x - d[0] * l, b.z - d[1] * l, b.y - d[2] * l];
      const e = c.map((q, i) => q - eye[i]);
      const side = [d[1] * e[2] - d[2] * e[1], d[2] * e[0] - d[0] * e[2], d[0] * e[1] - d[1] * e[0]];
      const n = Math.hypot(...side) || 1;
      this.quad(c, mul(d, l), mul(side, (0.011 + Math.hypot(...e) * 0.0009) / n), 0, b.mine ? [9, 5.6, 2.2] : [10, 3.8, 1.4]);
    }
    this.drawStains(v, eye);
    this.areas(v, eye, B);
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
      const c = G && e.gun ? at(G, ...tipOf(e.gun.id, null)) : at(facing(e.x, 1.4, e.y, e.yaw), 0.1, 0, 1.05);
      f.at = c;
      const s = 0.22 + Math.random() * 0.12;
      this.quad(c, mul(B.r, s), mul(B.u, s), 1, [7, 4.2, 1.8], Math.random());
    }
    if (this.flashes) this.flashes = this.flashes.filter((f) => f.t > 0);
  }
  // 掉在地上、飛在空中的東西：投擲物、布袋
  lying(v, eye) {
    const { w } = this;
    const out = [];
    const near = (x, y) => Math.hypot(x - eye[0], y - eye[2]) < Math.min(v.far, 60);
    for (const g of w.throwables) {
      if (!near(g.x, g.y) || (!g.landed && g.t < 0.08)) continue; // 剛離手的時候還在畫面上的手裡
      const x = (g.px ?? g.x) + (g.x - (g.px ?? g.x)) * v.alpha;
      const y = (g.py ?? g.y) + (g.y - (g.py ?? g.y)) * v.alpha;
      const [h] = heightOf(g);
      const kind = g.shell ? 'grenade' : g.kind;
      const a = Math.atan2(g.dy, g.dx);
      const M = joint(facing(x, h, y, a), 0, 0, 0, g.landed ? 0 : g.shell ? 0 : g.t * 9, 0, g.landed && !g.shell ? 1.45 : 0);
      if (!this.parts[`throw.${kind}`]) this.wear(`throw.${kind}`, false);
      out.push({ list: [[`throw.${kind}`, M, 1, '']], sky: this.lightAt({ x, y }) });
    }
    for (const c of w.containers) {
      if (c.kind !== 'pile' || !c.items.length || !near(c.x, c.y)) continue;
      out.push({ list: [['thing.bag', facing(c.x, 0, c.y, (c.id * 2.4) % 6.28), 1, '']], sky: this.lightAt(c) });
    }
    return out;
  }
  // 一片一片的東西：煙霧彈、火、爆炸、撤離點的圈、狙擊手的紅外線
  areas(v, eye, B) {
    const { w } = this;
    const mul = (a, k) => a.map((q) => q * k);
    const hash = (i, k) => {
      const n = Math.sin(i * 127.1 + k * 311.7) * 43758.5453;
      return n - Math.floor(n);
    };
    for (const s of w.smokes) {
      const r = smokeRadius(s);
      const fade = Math.max(0, Math.min(1, (s.dur - s.t) / 4, s.t / 0.6));
      if (!(r > 0) || Math.hypot(s.x - eye[0], s.y - eye[2]) > v.far) continue;
      const list = [];
      for (let i = 0; i < 46; i++) {
        const a = hash(i, s.x) * 6.28 + s.t * 0.06 * (i % 2 ? 1 : -1);
        const d = Math.sqrt(hash(i, s.y + 3)) * r * 0.85;
        const c = [s.x + Math.cos(a) * d, 0.35 + hash(i, 7) * Math.min(2.6, r * 0.75) + Math.sin(s.t * 0.4 + i) * 0.1, s.y + Math.sin(a) * d];
        list.push([Math.hypot(...c.map((q, k) => q - eye[k])), c, r * (0.34 + hash(i, 9) * 0.2)]);
      }
      for (const [, c, z] of list.sort((a, b) => b[0] - a[0])) this.quad(c, mul(B.r, z), mul(B.u, z), 2, [0.52, 0.53, 0.52], 0.8 * fade);
    }
    for (const f of w.fires) {
      const d = Math.hypot(f.x - eye[0], f.y - eye[2]);
      if (d > v.far) continue;
      const fade = Math.min(1, (f.dur - f.t) / 1.5, f.t / 0.25);
      for (let i = 0; i < 34; i++) {
        const u = (this.time * (0.9 + hash(i, 3) * 0.7) + hash(i, 5)) % 1;
        const a = hash(i, f.x) * 6.28;
        const l = Math.sqrt(hash(i, f.y + 1)) * f.radius * 0.9;
        const z = (0.34 + hash(i, 8) * 0.25) * (1 - u * 0.6) * fade;
        const k = (1 - u) * fade;
        this.quad([f.x + Math.cos(a) * l, 0.1 + u * (0.8 + hash(i, 6) * 0.7), f.y + Math.sin(a) * l], mul(B.r, z * 0.7), mul([0, 1, 0], z), 1, [2.6 * k, 1.0 * k, 0.24 * k], hash(i, 2) + this.time * 0.3);
      }
      if (v.dt > 0 && Math.random() < v.dt * 9) this.bits.push({ kind: 2, a: 0.35, x: f.x + (Math.random() - 0.5) * f.radius, y: f.y + (Math.random() - 0.5) * f.radius, z: 1.1, vx: 0.2, vy: 0.1, vz: 1.3, s: 0.3, t: 1.6, life: 1.6, col: [0.07, 0.065, 0.06], g: 0, grow: 2.8 });
    }
    // 身上著火的人
    for (const m of this.men) {
      if (!(m.e.burn) || m.d > 60) continue;
      for (let i = 0; i < 9; i++) {
        const u = (this.time * 1.4 + hash(i, 4)) % 1;
        const z = 0.24 * (1 - u * 0.5);
        this.quad([m.e.x + (hash(i, 1) - 0.5) * 0.4, 0.3 + hash(i, 2) * 1.1 + u * 0.5, m.e.y + (hash(i, 3) - 0.5) * 0.4], mul(B.r, z * 0.7), mul([0, 1, 0], z), 1, [2.4 * (1 - u), 0.9 * (1 - u), 0.2 * (1 - u)], hash(i, 6) + this.time * 0.4);
      }
    }
    for (const b of this.booms) {
      b.t += v.dt;
      if (b.t > 0.35) continue;
      const k = 1 - b.t / 0.35;
      const z = b.white ? 1.4 + b.t * 6 : b.r * (0.35 + b.t * 2.2);
      this.quad([b.x, 0.8, b.y], mul(B.r, z), mul(B.u, z), 1, b.white ? [22 * k, 22 * k, 24 * k] : [12 * k, 5.6 * k, 1.7 * k], b.x);
    }
    this.booms = this.booms.filter((b) => b.t <= 0.35);
    // 撤離點：地上的圈（和原版一樣：開著的綠色、快開的黃色）
    if (w.raid) extractDefs(w).forEach((e, i) => {
      const { state } = extractStatus(w, i);
      const col = state === 'open' ? [0.12, 0.62, 0.2] : state === 'soon' ? [0.6, 0.45, 0.08] : null;
      const d = Math.hypot(e.x - eye[0], e.y - eye[2]);
      if (!col || d > v.far) return;
      const n = Math.max(24, Math.round(e.radius * 9));
      for (let k = 0; k < n; k++) {
        if (k % 3 === 2) continue; // 虛線
        const a = (k / n) * Math.PI * 2 + this.time * 0.02;
        const c = [e.x + Math.cos(a) * e.radius, 0.05, e.y + Math.sin(a) * e.radius];
        const t = [-Math.sin(a), 0, Math.cos(a)];
        this.quad(c, mul(t, (Math.PI * e.radius) / n), [0, 0.05 + d * 0.0012, 0], 0, col);
        this.quad([c[0], 0.75, c[2]], mul(t, (Math.PI * e.radius * 1.4) / n), [0, 0.75, 0], 0, mul(col, 0.1));
      }
    });
    for (const l of w.lasers) {
      const a = [l.x0, 1.42, l.y0];
      const on = l.on >= 0;
      const b = [l.x1, on ? (l.on === w.player.id ? Math.max(0.3, eye[1] - 0.22) : 1.2) : 1.3, l.y1];
      const D = b.map((q, i) => q - a[i]);
      const len = Math.hypot(...D);
      if (len < 0.8) continue;
      const flick = 0.8 + 0.2 * Math.sin(this.time * 40);
      // 切成一段一段：每一段都朝著眼睛
      const n = Math.max(1, Math.ceil(len / 3));
      for (let i = 0; i < n; i++) {
        const c = a.map((q, k) => q + D[k] * ((i + 0.5) / n));
        const e = c.map((q, k) => q - eye[k]);
        const side = [D[1] * e[2] - D[2] * e[1], D[2] * e[0] - D[0] * e[2], D[0] * e[1] - D[1] * e[0]];
        const s = Math.hypot(...side) || 1;
        this.quad(c, mul(D, 0.62 / n), mul(side, (0.004 + Math.hypot(...e) * 0.0009) / s), 0, [1.5 * flick, 0.05, 0.04]);
      }
      const z = (on ? 0.05 : 0.03) + Math.hypot(...b.map((q, k) => q - eye[k])) * 0.002;
      this.quad(b, mul(B.r, z), mul(B.u, z), 1, [on ? 5 * flick : 2.5, 0.14, 0.1]);
    }
  }
  // 槍口火光、紅點
  gunFx(v, view, B, p) {
    const mul = (a, k) => a.map((q) => q * k);
    const pos = (c) => view.world(joint({ ...CAMERA, o: c }, 0, 0, 0)).o;
    // 紅外線指示器：從槍上的雷射打到的地方（原版也只有自己看得到）
    if (v.laser) {
      const c = v.laser;
      const z = 0.012 + Math.hypot(...c.map((q, k) => q - this.common.eye[k])) * 0.0016;
      this.quad(c, mul(B.r, z), mul(B.u, z), 1, [6, 0.16, 0.1]);
      this.flushFx(this.common.vp);
    }
    if (view.dot && v.aim > 0.4 && !v.reload) {
      const k = (v.aim - 0.4) / 0.6;
      this.gl.depthRange(0, GUN_DEPTH);
      this.quad(pos(view.dot), mul(B.r, 0.0011), mul(B.u, 0.0011), 0, [6 * k, 0.2 * k, 0.12 * k]);
      this.quad(pos(view.dot), mul(B.r, 0.0035), mul(B.u, 0.0035), 1, [0.35 * k, 0.012 * k, 0.008 * k]);
      this.flushFx(view.vp);
    }
    if (this.flash > 0) {
      const type = WEAPONS[v.item?.id]?.type;
      const s = ({ pistol: 0.055, shotgun: 0.11, sniper: 0.11 }[type] ?? 0.075) * (1 - 0.45 * v.aim) * (this.sup ? 0.3 : 1); // 瞄準的時候小一點，不要蓋住目標；消音的很小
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

// 投擲物飛的時候離地多高：從手的高度丟出去、弧線落地；榴彈是平的
function heightOf(g) {
  if (g.landed) return [g.shell ? 0.5 : 0.04];
  const gone = Math.hypot(g.x - (g.ox ?? g.x), g.y - (g.oy ?? g.y));
  const all = Math.max(0.5, gone + (g.left ?? 0));
  const u = Math.min(1, gone / all);
  if (g.shell) return [1.45 - 0.9 * u * u];
  return [1.5 * (1 - u) + 0.04 + Math.min(2.4, all * 0.22) * 4 * u * (1 - u)];
}
// 地上的布袋（丟下來的東西）
function bag(g) {
  g.set('cloth', [0.72, 0.62, 0.42]);
  const at = (y, r, k = 0) => Array.from({ length: 18 }, (_, i) => {
    const a = (-i / 18) * Math.PI * 2;
    const n = 1 + 0.09 * Math.sin(a * 5 + k) + 0.05 * Math.sin(a * 9 + k * 2);
    return [Math.cos(a) * r * n, y, Math.sin(a) * r * 0.85 * n];
  });
  g.loft([at(0.0, 0.19), at(0.05, 0.235, 1), at(0.15, 0.22, 2), at(0.23, 0.13, 3), at(0.27, 0.045, 4), at(0.29, 0.05, 5), at(0.34, 0.095, 6)]);
  g.set('leather', [0.5, 0.35, 0.22]);
  g.loft([at(0.262, 0.056, 4), at(0.282, 0.056, 4)]);
}

// 瞄準時的視角（放大幾倍）。item：手上的 { kind, id, att }
export function zoomFov(fov, item, aim) {
  if (item?.kind !== 'gun') return fov;
  const S = sightOf(item.id, item.att);
  const z = S.scoped ? GUNPLAY.zoom.scope : S.dot ? Math.max(GUNPLAY.zoom.dot, GUNPLAY.zoom[WEAPONS[item.id].type] ?? 1.3) : GUNPLAY.zoom[WEAPONS[item.id].type] ?? 1.3;
  const full = (2 * Math.atan(Math.tan((fov * Math.PI) / 360) / z) * 180) / Math.PI;
  return fov + (full - fov) * aim;
}
