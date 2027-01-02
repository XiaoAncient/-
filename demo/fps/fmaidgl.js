// 吳小刻的模型放進顯示卡、畫出來（著色器在 fshader.js 的 MAIDVS，動作在 fmaid.js）
import { Maid, readMaid } from './fmaid.js';

export class MaidMesh {
  constructor(gl, buf, img) {
    this.gl = gl;
    this.model = readMaid(buf);
    this.maid = new Maid(this.model);
    const { verts, index, stride } = this.model;
    this.vao = gl.createVertexArray();
    gl.bindVertexArray(this.vao);
    this.buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    gl.bufferData(gl.ARRAY_BUFFER, verts, gl.DYNAMIC_DRAW);
    for (const [i, n, t, o] of [[0, 3, gl.UNSIGNED_SHORT, 0], [1, 3, gl.BYTE, 8], [2, 2, gl.UNSIGNED_SHORT, 12], [4, 4, gl.UNSIGNED_BYTE, 20]]) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, n, t, true, stride, o);
    }
    gl.enableVertexAttribArray(3);
    gl.vertexAttribIPointer(3, 4, gl.UNSIGNED_BYTE, stride, 16);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    this.tex = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.SRGB8_ALPHA8, gl.RGBA, gl.UNSIGNED_BYTE, img);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LOD, 4); // 再小就會混到隔壁的衣服
    const any = gl.getExtension('EXT_texture_filter_anisotropic');
    if (any) gl.texParameterf(gl.TEXTURE_2D, any.TEXTURE_MAX_ANISOTROPY_EXT, 4);
  }
  // 臉有動才重新傳那一段
  refresh() {
    const { gl } = this;
    const face = this.maid.face.set(this.maid.faceNow);
    if (!face) return;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, face);
  }
  // view.use('maid') 之後呼叫，回傳幾個三角形
  draw(view, at) {
    const { gl, model } = this;
    this.refresh();
    view.bind(0, gl.TEXTURE_2D, this.tex);
    const a = this.maid.yaw + this.maid.head[0] * 0.9;
    const f = this.maid.faceNow;
    view.set({ lips: f.a > 0.01 || f.o > 0.01 ? 0.0112 : 0, look: [Math.cos(a), 0, Math.sin(a)], skin: 0, lo: model.lo, hi: model.hi, spot: [at.x, 0, at.y, this.maid.yaw], bones: this.maid.rig.pack() });
    gl.bindVertexArray(this.vao);
    gl.drawElements(gl.TRIANGLES, model.m, gl.UNSIGNED_SHORT, 0);
    return model.m / 3;
  }
}
