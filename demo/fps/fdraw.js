// WebGL2 畫面：地圖一塊一塊的模型＋每一幀重算的東西（敵人、子彈、火花、手上的槍）
import { CHUNK, STRIDE, TEX, TEX_COUNT, buildChunk, buildEdge } from './fgeo.js';
import { TEX_SIZE, paintAll } from './ftex.js';
import { Batch, CAMERA, drawViewGun, facing, joint } from './fmodel.js';
import { drawScav } from './fbody.js';
import { WEAPONS } from '../../src/data/items.js';
import { GUNPLAY, MOVES } from './fdata.js';

const FOG = [0.55, 0.61, 0.62];
const VS = `#version 300 es
layout(location=0) in vec3 pos; layout(location=1) in vec3 uvl; layout(location=2) in vec3 col;
uniform mat4 vp; uniform vec3 eye;
out vec3 vUv; out vec3 vCol; out float vD;
void main(){ vUv=uvl; vCol=col; vD=distance(pos,eye); gl_Position=vp*vec4(pos,1.0); }`;
const FS = `#version 300 es
precision mediump float; precision mediump sampler2DArray;
in vec3 vUv; in vec3 vCol; in float vD;
uniform sampler2DArray tex; uniform vec3 fog; uniform float far; uniform float glow;
out vec4 o;
void main(){ vec4 t=texture(tex,vUv); if(t.a<0.45) discard;
 float f=smoothstep(0.12,1.0,vD/far); o=vec4(mix(t.rgb*vCol*glow,fog,f*f*0.35+f*0.65),1.0); }`;
const SKY_VS = `#version 300 es
out vec2 p; void main(){ vec2 q=vec2(float((gl_VertexID<<1)&2),float(gl_VertexID&2)); p=q*2.0-1.0; gl_Position=vec4(p,1.0,1.0); }`;
const SKY_FS = `#version 300 es
precision mediump float; in vec2 p; uniform vec3 fog; uniform vec2 look; out vec4 o;
void main(){ float h=look.x+p.y*look.y; o=vec4(mix(fog,vec3(0.34,0.42,0.5),clamp(h*1.1-0.12,0.0,1.0)),1.0); }`;

function program(gl, vs, fs) {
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
  return pr;
}

// 投影 × 鏡頭（一欄一欄排，給 WebGL 用）。fovY：上下的視角、roll：頭往右歪（弧度）
export function viewProj(eye, yaw, pitch, fovY, aspect, near, far, roll = 0) {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  const f = [c * cp, sp, s * cp];
  const r0 = [-s, 0, c];
  const u0 = [-c * sp, cp, -s * sp];
  const cr = Math.cos(roll);
  const sr = Math.sin(roll);
  const r = r0.map((v, i) => v * cr - u0[i] * sr);
  const u = u0.map((v, i) => v * cr + r0[i] * sr);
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
export const fovYOf = (fovX, aspect) => 2 * Math.atan(Math.tan((fovX * Math.PI) / 360) / aspect);

export class View {
  constructor(canvas) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl2', { antialias: true, alpha: false, powerPreference: 'high-performance' }); // 有獨顯就用獨顯
    if (!gl) throw new Error('這個瀏覽器不能用 WebGL2');
    this.gl = gl;
    this.prog = program(gl, VS, FS);
    this.sky = program(gl, SKY_VS, SKY_FS);
    this.u = Object.fromEntries(['vp', 'eye', 'fog', 'far', 'glow'].map((n) => [n, gl.getUniformLocation(this.prog, n)]));
    this.su = { fog: gl.getUniformLocation(this.sky, 'fog'), look: gl.getUniformLocation(this.sky, 'look') };
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, t);
    gl.texImage3D(gl.TEXTURE_2D_ARRAY, 0, gl.RGBA8, TEX_SIZE, TEX_SIZE, TEX_COUNT, 0, gl.RGBA, gl.UNSIGNED_BYTE, paintAll());
    gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    const an = gl.getExtension('EXT_texture_filter_anisotropic');
    if (an) gl.texParameterf(gl.TEXTURE_2D_ARRAY, an.TEXTURE_MAX_ANISOTROPY_EXT, 4);
    gl.enable(gl.DEPTH_TEST);
    this.batch = new Batch();
    this.dyn = this.mesh(this.batch.a.byteLength, gl.DYNAMIC_DRAW);
    this.empty = gl.createVertexArray();
    this.bits = []; // 火花、血、煙
    this.flash = 0;
    this.gpu = '';
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    if (info) this.gpu = String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)).replace(/^ANGLE \([^,]*, |(,| Direct3D| \(0x).*$/g, '');
  }

  mesh(data, usage) {
    const { gl } = this;
    const vao = gl.createVertexArray();
    const buf = gl.createBuffer();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, data, usage);
    for (const i of [0, 1, 2]) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, 3, gl.FLOAT, false, STRIDE * 4, i * 12);
    }
    gl.bindVertexArray(null);
    return { vao, buf, n: typeof data === 'number' ? 0 : data.length / STRIDE };
  }

  drop(c) {
    this.gl.deleteBuffer(c.buf);
    this.gl.deleteVertexArray(c.vao);
  }

  setWorld(w) {
    for (const c of this.chunks?.values() ?? []) this.drop(c);
    if (this.edge) this.drop(this.edge);
    this.chunks = new Map();
    this.w = w;
    this.bits.length = 0;
    this.edge = this.mesh(buildEdge(w.map), this.gl.STATIC_DRAW);
  }

  // 附近還沒做的地圖塊：近的先做，一幀最多花 ms 毫秒（剛進去的時候一次做完）
  prepare(x, y, far, ms) {
    const { w } = this;
    const rebuild = new Set();
    for (const [tx, ty] of w.dirty.splice(0)) for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) rebuild.add(key(Math.floor((tx + dx) / CHUNK), Math.floor((ty + dy) / CHUNK)));
    for (const k of rebuild) {
      const c = this.chunks.get(k);
      if (!c) continue;
      this.drop(c);
      this.make(k);
    }
    const t0 = performance.now();
    const todo = [];
    const nx = Math.ceil(w.map.w / CHUNK);
    const ny = Math.ceil(w.map.h / CHUNK);
    for (let cy = 0; cy < ny; cy++) for (let cx = 0; cx < nx; cx++) {
      const d = chunkDist(cx, cy, x, y);
      if (d < far && !this.chunks.has(key(cx, cy))) todo.push([d, key(cx, cy)]);
    }
    todo.sort((a, b) => a[0] - b[0]);
    for (const [, k] of todo) {
      this.make(k);
      if (performance.now() - t0 > ms) break;
    }
  }

  make(k) {
    const cx = k % 1000;
    const cy = Math.floor(k / 1000);
    this.chunks.set(k, { ...this.mesh(buildChunk(this.w, cx, cy), this.gl.STATIC_DRAW), cx, cy });
  }

  // 遊戲裡發生的事 → 火花、血
  onEvent(e) {
    const add = (n, col, speed, size, life, up = 1) => {
      for (let i = 0; i < n; i++) {
        const d = e.d ?? { x: 0, y: 0, z: 0 };
        const q = () => (Math.random() - 0.5) * 2;
        this.bits.push({ x: e.x, y: e.y, z: e.z, vx: (q() * 0.7 - d.x * 0.5) * speed, vy: (q() * 0.7 - d.y * 0.5) * speed, vz: (q() * 0.6 + up * 0.5) * speed, s: size * (0.6 + Math.random() * 0.8), t: life * (0.6 + Math.random() * 0.6), col });
      }
    };
    if (e.type === 'impact') add(7, e.b === 5 || e.b === 3 || e.b === 9 ? [0.5, 0.37, 0.24] : e.b === -1 ? [0.36, 0.31, 0.22] : [0.6, 0.58, 0.54], 2.2, 0.035, 0.5);
    else if (e.type === 'hit' && e.id !== 0) add(e.head ? 22 : 9, [0.5, 0.05, 0.05], e.head ? 3.2 : 2, e.head ? 0.045 : 0.035, 0.6);
    else if (e.type === 'shot') {
      if (e.id === 0) this.flash = 0.05;
      else (this.flashes ??= []).push({ id: e.id, t: 0.05 });
    }
    if (this.bits.length > 500) this.bits.splice(0, this.bits.length - 500);
  }

  // v：{ yaw, pitch, alpha, dt, fov, far, aim, lower, run, bob, move, reload, feed, cycle, slide }
  render(v) {
    const { gl, w, batch, canvas } = this;
    const p = w.player;
    const W = canvas.width;
    const H = canvas.height;
    const lerp = (a, b) => a + (b - a) * v.alpha;
    const yaw = v.yaw + p.kickYaw;
    const pitch = v.pitch + p.kick;
    const off = lerp(p.pleanOff, p.leanOff);
    const lean = off / MOVES.lean; // -1～1
    const eye = [lerp(p.px, p.x) - Math.sin(v.yaw) * off, lerp(p.peye, p.eye) - p.leanDrop + Math.sin(v.bob * 2) * 0.018 * v.move, lerp(p.py, p.y) + Math.cos(v.yaw) * off];
    const roll = lean * MOVES.leanRoll * (Math.PI / 180) + (p.dead ? 0.7 : 0);
    const fy = fovYOf(v.fov, W / H);
    gl.viewport(0, 0, W, H);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.disable(gl.DEPTH_TEST);
    gl.useProgram(this.sky);
    gl.bindVertexArray(this.empty);
    gl.uniform3fv(this.su.fog, FOG);
    gl.uniform2f(this.su.look, pitch, fy / 2);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.enable(gl.DEPTH_TEST);

    gl.useProgram(this.prog);
    gl.uniformMatrix4fv(this.u.vp, false, viewProj(eye, yaw, pitch, fy, W / H, 0.05, v.far + 30, roll));
    gl.uniform3fv(this.u.eye, eye);
    gl.uniform3fv(this.u.fog, FOG);
    gl.uniform1f(this.u.far, v.far);
    gl.uniform1f(this.u.glow, 1);
    // 看得到的地圖塊（太遠的、在背後的不畫）
    const half = Math.atan(Math.hypot(Math.tan((v.fov * Math.PI) / 360), Math.tan(fy / 2)));
    const fx = Math.cos(yaw);
    const fz = Math.sin(yaw);
    const steep = Math.abs(pitch) > 0.6;
    this.drawn = 0;
    for (const c of this.chunks.values()) {
      if (chunkDist(c.cx, c.cy, eye[0], eye[2]) > v.far) continue;
      const dx = (c.cx + 0.5) * CHUNK - eye[0];
      const dy = (c.cy + 0.5) * CHUNK - eye[2];
      const R = CHUNK * 0.8;
      if (!steep && Math.hypot(dx, dy) > R && dx * fx + dy * fz < Math.cos(half) * Math.hypot(dx, dy) - R) continue;
      gl.bindVertexArray(c.vao);
      gl.drawArrays(gl.TRIANGLES, 0, c.n);
      this.drawn += c.n / 3;
    }
    gl.bindVertexArray(this.edge.vao);
    gl.drawArrays(gl.TRIANGLES, 0, this.edge.n);

    batch.clear();
    for (const e of w.enemies) {
      if (Math.hypot(e.x - eye[0], e.y - eye[2]) > v.far) continue;
      drawScav(batch, e, v.alpha, this.lightAt(e));
    }
    this.effects(v);
    this.flush();

    if (v.hideGun) return;
    // 手上的槍：清掉深度再畫，才不會插進牆裡
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.uniform3f(this.u.eye, 0, 0, 0);
    gl.uniform1f(this.u.far, 1000);
    gl.uniformMatrix4fv(this.u.vp, false, viewProj([0, 0, 0], -Math.PI / 2, 0, fovYOf(75, W / H), W / H, 0.01, 10));
    batch.clear();
    const tip = drawViewGun(batch, p.guns[p.slot].id, { aim: p.aim, kick: p.kick, kickYaw: p.kickYaw, push: p.push, lean, bob: v.bob, move: v.move, lower: v.lower, run: v.run, reload: v.reload, feed: v.feed, cycle: v.cycle, slide: v.slide }, this.lightAt(p) * (this.flash > 0 ? 1.3 : 1));
    this.flush();
    if (this.flash > 0) {
      batch.clear();
      const M = joint({ ...CAMERA, o: tip }, 0, 0, 0, 0, 0, Math.random() * 3);
      const s = WEAPONS[p.guns[p.slot].id].type === 'pistol' ? 0.035 : 0.055;
      batch.box(M, -s, -s, 0, s, s, 0.06, TEX.white, [1, 0.85, 0.45], 1.2);
      batch.box(joint(M, 0, 0, 0, 0, 0, 0.8), -s * 0.5, -s * 0.5, 0, s * 0.5, s * 0.5, 0.16, TEX.white, [1, 0.95, 0.75], 1.3);
      this.flush();
      this.flash -= v.dt;
    }
  }

  // 站的地方亮不亮（室內暗一點）
  lightAt(e) {
    const { map, roof } = this.w;
    return map.inBounds(Math.floor(e.x), Math.floor(e.y)) && roof[Math.floor(e.y) * map.w + Math.floor(e.x)] ? 0.72 : 1;
  }

  effects(v) {
    const { batch, w } = this;
    const world = facing(0, 0, 0, 0);
    // 子彈：一條亮亮的線（從上一步的位置到現在）
    for (const b of w.bullets) {
      if (b.gone < 1.5) continue;
      const M = joint({ ...facing(b.x, b.z, b.y, Math.atan2(b.d.y, b.d.x)) }, 0, 0, 0, Math.asin(Math.max(-1, Math.min(1, b.d.z))));
      const l = Math.min(b.gone - 1, Math.max(1.2, (b.speed / 60) * 0.7));
      batch.box(M, -0.012, -0.012, -l, 0.012, 0.012, 0, TEX.white, b.by === 0 ? [1, 0.9, 0.55] : [1, 0.6, 0.35], 1.2);
    }
    for (const q of this.bits) {
      q.t -= v.dt;
      q.vz -= 9.8 * v.dt;
      q.x += q.vx * v.dt;
      q.y += q.vy * v.dt;
      q.z = Math.max(0.01, q.z + q.vz * v.dt);
      if (q.z <= 0.01) q.vx = q.vy = 0;
      const s = q.s / 2;
      batch.box({ ...world, o: [q.x, q.z, q.y] }, -s, -s, -s, s, s, s, TEX.white, q.col);
    }
    this.bits = this.bits.filter((q) => q.t > 0);
    for (const f of this.flashes ?? []) {
      f.t -= v.dt;
      const e = w.enemies.find((x) => x.id === f.id);
      if (!e || e.dead) continue;
      const M = joint(facing(e.x, 1.36, e.y, e.yaw), 0.12, 0, 1);
      batch.box(M, -0.09, -0.09, 0, 0.09, 0.09, 0.2, TEX.white, [1, 0.82, 0.4], 1.3);
    }
    if (this.flashes) this.flashes = this.flashes.filter((f) => f.t > 0);
  }

  flush() {
    const { gl, batch, dyn } = this;
    if (!batch.n) return;
    gl.bindVertexArray(dyn.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, dyn.buf);
    gl.bufferData(gl.ARRAY_BUFFER, batch.a.byteLength, gl.DYNAMIC_DRAW); // 換一塊新的記憶體，不用等上一次畫完
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, batch.a, 0, batch.n * STRIDE);
    gl.drawArrays(gl.TRIANGLES, 0, batch.n);
  }
}

const key = (cx, cy) => cy * 1000 + cx;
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
