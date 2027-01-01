// A self-contained WebGL page that draws the signed-in player's skin wearing
// Polyfrost cosmetics. It runs in a WebView on phones and in an iframe on web
// (see ui/wardrobe/RenderHost). No libraries: Bedrock geometry is only boxes.
//
// Space: Bedrock model space with X negated (as Blockbench does), so it is
// right-handed and the player faces -Z with their right arm at +X.
//
// Messages in (JSON): {type:'skin', hash, slim}
//                     {type:'item', key, kind, b64, zip}   a cosmetic's file
//                     {type:'show', keys}                  the live preview
//                     {type:'thumb', key}                  render a picture
// Messages out:       {type:'ready'} {type:'thumb', key, skin, url}
//                     {type:'failed', key, error}

const script = String.raw`
"use strict";
var D2R = Math.PI / 180;
function send(m) {
  var s = JSON.stringify(m);
  if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(s);
  else if (window.parent !== window) window.parent.postMessage(s, "*");
}

// ── matrices (column-major) ────────────────────────────────────────────────
var M4 = {
  id: function () { return [1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1]; },
  mul: function (a, b) {
    var o = new Array(16);
    for (var c = 0; c < 4; c++) for (var r = 0; r < 4; r++) {
      var s = 0; for (var k = 0; k < 4; k++) s += a[k*4+r] * b[c*4+k]; o[c*4+r] = s;
    }
    return o;
  },
  tr: function (x, y, z) { var m = M4.id(); m[12] = x; m[13] = y; m[14] = z; return m; },
  rx: function (a) { var c = Math.cos(a), s = Math.sin(a); return [1,0,0,0, 0,c,s,0, 0,-s,c,0, 0,0,0,1]; },
  ry: function (a) { var c = Math.cos(a), s = Math.sin(a); return [c,0,-s,0, 0,1,0,0, s,0,c,0, 0,0,0,1]; },
  rz: function (a) { var c = Math.cos(a), s = Math.sin(a); return [c,s,0,0, -s,c,0,0, 0,0,1,0, 0,0,0,1]; },
  ap: function (m, p) {
    return [m[0]*p[0]+m[4]*p[1]+m[8]*p[2]+m[12], m[1]*p[0]+m[5]*p[1]+m[9]*p[2]+m[13], m[2]*p[0]+m[6]*p[1]+m[10]*p[2]+m[14]];
  },
  persp: function (fovy, asp, n, f) {
    var t = 1 / Math.tan(fovy / 2);
    return [t/asp,0,0,0, 0,t,0,0, 0,0,(f+n)/(n-f),-1, 0,0,2*f*n/(n-f),0];
  },
  look: function (e, c, u) {
    var f = norm(sub(c, e)), s = norm(cross(f, u)), v = cross(s, f);
    return [s[0],v[0],-f[0],0, s[1],v[1],-f[1],0, s[2],v[2],-f[2],0, -dot(s,e),-dot(v,e),dot(f,e),1];
  }
};
function sub(a, b) { return [a[0]-b[0], a[1]-b[1], a[2]-b[2]]; }
function dot(a, b) { return a[0]*b[0] + a[1]*b[1] + a[2]*b[2]; }
function cross(a, b) { return [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]]; }
function norm(a) { var l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0]/l, a[1]/l, a[2]/l]; }
/** Bedrock [x, y, z] degrees, around a Bedrock pivot, in our flipped-X space. */
function rotAbout(pivot, rot) {
  var p = [-pivot[0], pivot[1], pivot[2]];
  var r = M4.mul(M4.rz(rot[2]*D2R), M4.mul(M4.ry(-rot[1]*D2R), M4.rx(-rot[0]*D2R)));
  return M4.mul(M4.tr(p[0], p[1], p[2]), M4.mul(r, M4.tr(-p[0], -p[1], -p[2])));
}

// ── meshes: {tex, verts: [x,y,z,u,v,shade]*} built on the CPU ────────────────
var SHADE = { north: 0.8, south: 0.8, east: 0.62, west: 0.62, up: 1, down: 0.5 };

function Mesh(tex, tw, th) { this.tex = tex; this.tw = tw; this.th = th; this.v = []; this.min = [1e9,1e9,1e9]; this.max = [-1e9,-1e9,-1e9]; }
Mesh.prototype.quad = function (m, pts, uv, shade) {
  // pts: TL, TR, BR, BL; uv: [u0, v0, u1, v1] in texture pixels.
  var u0 = uv[0]/this.tw, v0 = uv[1]/this.th, u1 = uv[2]/this.tw, v1 = uv[3]/this.th;
  var t = [[u0,v0],[u1,v0],[u1,v1],[u0,v1]];
  var w = pts.map(function (p) { return M4.ap(m, p); });
  var self = this;
  [0,1,2, 0,2,3].forEach(function (i) {
    var p = w[i];
    for (var k = 0; k < 3; k++) { self.min[k] = Math.min(self.min[k], p[k]); self.max[k] = Math.max(self.max[k], p[k]); }
    self.v.push(p[0], p[1], p[2], t[i][0], t[i][1], shade);
  });
};
/**
 * A Bedrock cube: origin and size in Bedrock space, uv either [u, v] (box UV)
 * or per-face {north: {uv, uv_size}}.
 */
Mesh.prototype.cube = function (m, origin, size, uv, opts) {
  opts = opts || {};
  var inf = opts.inflate || 0, glow = !!opts.glow, mirror = !!opts.mirror;
  var w = size[0], h = size[1], d = size[2];
  var x0 = -(origin[0] + w) - inf, x1 = -origin[0] + inf;
  var y0 = origin[1] - inf, y1 = origin[1] + h + inf;
  var z0 = origin[2] - inf, z1 = origin[2] + d + inf;
  var P = {
    north: [[x1,y1,z0],[x0,y1,z0],[x0,y0,z0],[x1,y0,z0]],
    south: [[x0,y1,z1],[x1,y1,z1],[x1,y0,z1],[x0,y0,z1]],
    east:  [[x1,y1,z1],[x1,y1,z0],[x1,y0,z0],[x1,y0,z1]],
    west:  [[x0,y1,z0],[x0,y1,z1],[x0,y0,z1],[x0,y0,z0]],
    up:    [[x1,y1,z1],[x0,y1,z1],[x0,y1,z0],[x1,y1,z0]],
    down:  [[x1,y0,z0],[x0,y0,z0],[x0,y0,z1],[x1,y0,z1]]
  };
  var R = {};
  if (Array.isArray(uv)) {
    var u = uv[0], v = uv[1];
    R.north = [u+d, v+d, w, h]; R.south = [u+2*d+w, v+d, w, h];
    R.east = [u, v+d, d, h];    R.west = [u+d+w, v+d, d, h];
    R.up = [u+d, v, w, d];      R.down = [u+d+w, v, w, d];
    if (mirror) { var e = R.east; R.east = R.west; R.west = e; }
  } else if (uv) {
    for (var f in uv) if (uv[f] && uv[f].uv) R[f] = [uv[f].uv[0], uv[f].uv[1], (uv[f].uv_size || [w, h])[0], (uv[f].uv_size || [w, h])[1]];
  }
  for (var face in P) {
    var r = R[face];
    if (!r || r[2] === 0 || r[3] === 0) continue;
    var q = mirror ? [r[0]+r[2], r[1], r[0], r[1]+r[3]] : [r[0], r[1], r[0]+r[2], r[1]+r[3]];
    this.quad(m, P[face], q, glow ? 1 : SHADE[face]);
  }
};

// ── the player ─────────────────────────────────────────────────────────────
function playerMesh(tex, slim, legacy) {
  var th = legacy ? 32 : 64, m = new Mesh(tex, 64, th), I = M4.id();
  var aw = slim ? 3 : 4;
  m.cube(I, [-4,24,-4], [8,8,8], [0,0]);
  m.cube(I, [-4,12,-2], [8,12,4], [16,16]);
  m.cube(I, [-4-aw,12,-2], [aw,12,4], [40,16]);
  m.cube(I, [-3.9,0,-2], [4,12,4], [0,16]);
  if (legacy) {
    m.cube(I, [4,12,-2], [aw,12,4], [40,16], { mirror: true });
    m.cube(I, [-0.1,0,-2], [4,12,4], [0,16], { mirror: true });
  } else {
    m.cube(I, [4,12,-2], [aw,12,4], [32,48]);
    m.cube(I, [-0.1,0,-2], [4,12,4], [16,48]);
  }
  // The second layer, drawn last so its see-through pixels show the first.
  m.cube(I, [-4,24,-4], [8,8,8], [32,0], { inflate: 0.5 });
  if (!legacy) {
    m.cube(I, [-4,12,-2], [8,12,4], [16,32], { inflate: 0.25 });
    m.cube(I, [-4-aw,12,-2], [aw,12,4], [40,32], { inflate: 0.25 });
    m.cube(I, [4,12,-2], [aw,12,4], [48,48], { inflate: 0.25 });
    m.cube(I, [-3.9,0,-2], [4,12,4], [0,32], { inflate: 0.25 });
    m.cube(I, [-0.1,0,-2], [4,12,4], [0,48], { inflate: 0.25 });
  }
  return m;
}

// ── cosmetics ──────────────────────────────────────────────────────────────
function geoMesh(geo, tex) {
  var g = geo["minecraft:geometry"] ? geo["minecraft:geometry"][0] : geo;
  var desc = g.description || {};
  var m = new Mesh(tex, desc.texture_width || 64, desc.texture_height || 64);
  var bones = {}, mats = {};
  (g.bones || []).forEach(function (b) { bones[b.name] = b; });
  function boneMat(name, depth) {
    if (mats[name]) return mats[name];
    var b = bones[name];
    var parent = b.parent && bones[b.parent] && depth < 32 ? boneMat(b.parent, depth + 1) : M4.id();
    var mat = b.rotation ? M4.mul(parent, rotAbout(b.pivot || [0,0,0], b.rotation)) : parent;
    mats[name] = mat;
    return mat;
  }
  (g.bones || []).forEach(function (b) {
    var bm = boneMat(b.name, 0), glow = /glow/i.test(b.name);
    (b.cubes || []).forEach(function (c) {
      var cm = c.rotation ? M4.mul(bm, rotAbout(c.pivot || [0,0,0], c.rotation)) : bm;
      m.cube(cm, c.origin, c.size, c.uv || [0, 0], { inflate: c.inflate, mirror: c.mirror === undefined ? b.mirror : c.mirror, glow: glow });
    });
  });
  return m;
}

/** A plain 64x32 Mojang-layout cape, hanging off the back of the body. */
function capeMesh(tex) {
  var m = new Mesh(tex, 64, 32);
  // Turn the cape box round so its design faces away from the player, then
  // swing the bottom out from the shoulders.
  var hang = M4.mul(M4.tr(0, 24, 2), M4.mul(M4.rx(-10 * D2R), M4.tr(0, -24, -2)));
  var turn = M4.mul(M4.tr(0, 16, 2.5), M4.mul(M4.ry(Math.PI), M4.tr(0, -16, -2.5)));
  m.cube(M4.mul(hang, turn), [-5, 8, 2], [10, 16, 1], [0, 0]);
  return m;
}

// ── zip (stored or deflated entries) ───────────────────────────────────────
function unzip(bytes) {
  var dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), eocd = -1;
  for (var i = bytes.length - 22; i >= 0; i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) return Promise.reject(new Error("not a zip"));
  var count = dv.getUint16(eocd + 10, true), p = dv.getUint32(eocd + 16, true), jobs = [];
  for (var n = 0; n < count; n++) {
    var method = dv.getUint16(p + 10, true), size = dv.getUint32(p + 20, true);
    var nameLen = dv.getUint16(p + 28, true), extra = dv.getUint16(p + 30, true), comment = dv.getUint16(p + 32, true);
    var local = dv.getUint32(p + 42, true);
    var name = new TextDecoder().decode(bytes.subarray(p + 46, p + 46 + nameLen));
    var start = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true);
    var data = bytes.subarray(start, start + size);
    jobs.push(inflate(method, data).then((function (nm) { return function (out) { return [nm, out]; }; })(name)));
    p += 46 + nameLen + extra + comment;
  }
  return Promise.all(jobs).then(function (list) { var o = {}; list.forEach(function (e) { o[e[0].split("/").pop()] = e[1]; }); return o; });
}
function inflate(method, data) {
  if (method === 0) return Promise.resolve(data);
  if (method !== 8) return Promise.reject(new Error("zip method " + method));
  return Promise.resolve(inflateRaw(data));
}
// Our own DEFLATE (RFC 1951): DecompressionStream needs iOS 16.4 or a recent Android WebView.
var LEN_BASE = [3,4,5,6,7,8,9,10,11,13,15,17,19,23,27,31,35,43,51,59,67,83,99,115,131,163,195,227,258];
var LEN_BITS = [0,0,0,0,0,0,0,0,1,1,1,1,2,2,2,2,3,3,3,3,4,4,4,4,5,5,5,5,0];
var DIST_BASE = [1,2,3,4,5,7,9,13,17,25,33,49,65,97,129,193,257,385,513,769,1025,1537,2049,3073,4097,6145,8193,12289,16385,24577];
var CODE_ORDER = [16,17,18,0,8,7,9,6,10,5,11,4,12,3,13,2,14,1,15];
function huffman(lengths) {
  var count = new Array(16).fill(0), offs = [0, 0], symbols = [], i;
  for (i = 0; i < lengths.length; i++) count[lengths[i]]++;
  count[0] = 0;
  for (i = 1; i < 15; i++) offs[i + 1] = offs[i] + count[i];
  for (i = 0; i < lengths.length; i++) if (lengths[i]) symbols[offs[lengths[i]]++] = i;
  return { count: count, symbols: symbols };
}
function inflateRaw(src) {
  var pos = 0, bit = 0, out = new Uint8Array(Math.max(1024, src.length * 4)), n = 0;
  function bits(k) {
    var v = 0;
    for (var i = 0; i < k; i++) {
      if (pos >= src.length) throw new Error("zip data cut short");
      v |= ((src[pos] >> bit) & 1) << i;
      if (++bit === 8) { bit = 0; pos++; }
    }
    return v;
  }
  function room(k) {
    if (n + k <= out.length) return;
    var bigger = new Uint8Array(Math.max(out.length * 2, n + k)); bigger.set(out); out = bigger;
  }
  function symbol(h) {
    var code = 0, first = 0, index = 0;
    for (var len = 1; len < 16; len++) {
      code |= bits(1);
      var c = h.count[len];
      if (code - c < first) return h.symbols[index + code - first];
      index += c; first = (first + c) << 1; code <<= 1;
    }
    throw new Error("bad zip data");
  }
  var last, i;
  do {
    last = bits(1);
    var type = bits(2);
    if (type === 3) throw new Error("bad zip data");
    if (type === 0) {
      if (bit) { bit = 0; pos++; }
      var size = src[pos] | (src[pos + 1] << 8); pos += 4;
      if (!(pos + size <= src.length)) throw new Error("zip data cut short");
      room(size); out.set(src.subarray(pos, pos + size), n); n += size; pos += size;
      continue;
    }
    var lengths = [], lit, dist;
    if (type === 1) {
      for (i = 0; i < 288; i++) lengths.push(i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8);
      lit = huffman(lengths); dist = huffman(new Array(30).fill(5));
    } else {
      var nl = bits(5) + 257, nd = bits(5) + 1, nc = bits(4) + 4, cl = new Array(19).fill(0);
      for (i = 0; i < nc; i++) cl[CODE_ORDER[i]] = bits(3);
      var ch = huffman(cl);
      while (lengths.length < nl + nd) {
        var s = symbol(ch), prev = 0, times = 1;
        if (s < 16) prev = s;
        else if (s === 16) { prev = lengths[lengths.length - 1]; times = 3 + bits(2); }
        else times = s === 17 ? 3 + bits(3) : 11 + bits(7);
        while (times--) lengths.push(prev);
      }
      lit = huffman(lengths.slice(0, nl)); dist = huffman(lengths.slice(nl, nl + nd));
    }
    for (;;) {
      var sym = symbol(lit);
      if (sym === 256) break;
      if (sym < 256) { room(1); out[n++] = sym; continue; }
      var len = LEN_BASE[sym - 257] + bits(LEN_BITS[sym - 257]), ds = symbol(dist);
      var back = DIST_BASE[ds] + bits(ds < 2 ? 0 : (ds >> 1) - 1);
      if (!(back <= n)) throw new Error("bad zip data");
      room(len);
      for (i = 0; i < len; i++, n++) out[n] = out[n - back];
    }
  } while (!last);
  return out.slice(0, n);
}
function b64bytes(b64) { var s = atob(b64), o = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) o[i] = s.charCodeAt(i); return o; }
function loadImage(src) {
  return new Promise(function (ok, fail) {
    var img = new Image(); img.crossOrigin = "anonymous";
    img.onload = function () { ok(img); }; img.onerror = function () { fail(new Error("image failed")); };
    img.src = src;
  });
}
function pngImage(bytes) {
  var url = URL.createObjectURL(new Blob([bytes], { type: "image/png" }));
  return loadImage(url);
}

/** Turns a cosmetic's file into meshes (each with an Image as its texture). */
function buildItem(msg) {
  var bytes = b64bytes(msg.b64);
  if (!msg.zip) return pngImage(bytes).then(function (img) { return capeMesh(img); });
  return unzip(bytes).then(function (files) {
    var names = Object.keys(files);
    var geoName = names.filter(function (n) { return /\.geo\.json$/i.test(n); })[0];
    var pngName = names.filter(function (n) { return /\.png$/i.test(n); })[0];
    if (!pngName) throw new Error("no texture");
    return pngImage(files[pngName]).then(function (img) {
      if (!geoName) return capeMesh(img);
      var geo = JSON.parse(new TextDecoder().decode(files[geoName]));
      return geoMesh(geo, img);
    });
  });
}

// ── WebGL renderer, one per canvas ─────────────────────────────────────────
function Renderer(canvas, keep) {
  var gl = canvas.getContext("webgl", { alpha: true, antialias: true, premultipliedAlpha: false, preserveDrawingBuffer: !!keep });
  this.gl = gl; this.canvas = canvas; this.textures = new Map(); this.buffers = new Map();
  var vs = "attribute vec3 p; attribute vec2 t; attribute float s; uniform mat4 mvp; varying vec2 vt; varying float vs;" +
           "void main(){ vt=t; vs=s; gl_Position=mvp*vec4(p,1.0); }";
  var fs = "precision mediump float; uniform sampler2D tex; varying vec2 vt; varying float vs;" +
           "void main(){ vec4 c=texture2D(tex,vt); if(c.a<0.05) discard; gl_FragColor=vec4(c.rgb*vs,c.a); }";
  function sh(type, src) { var o = gl.createShader(type); gl.shaderSource(o, src); gl.compileShader(o); return o; }
  var prog = gl.createProgram();
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, vs)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(prog);
  gl.useProgram(prog);
  this.loc = { p: gl.getAttribLocation(prog, "p"), t: gl.getAttribLocation(prog, "t"), s: gl.getAttribLocation(prog, "s"), mvp: gl.getUniformLocation(prog, "mvp") };
  gl.enable(gl.DEPTH_TEST); gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
}
Renderer.prototype.tex = function (img) {
  var gl = this.gl, t = this.textures.get(img);
  if (t) return t;
  t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  this.textures.set(img, t);
  return t;
};
Renderer.prototype.buf = function (mesh) {
  var gl = this.gl, b = this.buffers.get(mesh);
  if (b) return b;
  b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(mesh.v), gl.STATIC_DRAW);
  this.buffers.set(mesh, b);
  return b;
};
/** cam: {target, dist, yaw, pitch} */
Renderer.prototype.draw = function (meshes, cam) {
  var gl = this.gl, c = this.canvas, L = this.loc;
  gl.viewport(0, 0, c.width, c.height); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  var cp = Math.cos(cam.pitch);
  var eye = [cam.target[0] + cam.dist * Math.sin(cam.yaw) * cp, cam.target[1] + cam.dist * Math.sin(cam.pitch), cam.target[2] - cam.dist * Math.cos(cam.yaw) * cp];
  var mvp = M4.mul(M4.persp(FOV, c.width / c.height, 1, 1000), M4.look(eye, cam.target, [0, 1, 0]));
  gl.uniformMatrix4fv(L.mvp, false, new Float32Array(mvp));
  var self = this;
  meshes.forEach(function (m) {
    if (!m.v.length) return;
    gl.bindTexture(gl.TEXTURE_2D, self.tex(m.tex));
    gl.bindBuffer(gl.ARRAY_BUFFER, self.buf(m));
    gl.enableVertexAttribArray(L.p); gl.vertexAttribPointer(L.p, 3, gl.FLOAT, false, 24, 0);
    gl.enableVertexAttribArray(L.t); gl.vertexAttribPointer(L.t, 2, gl.FLOAT, false, 24, 12);
    gl.enableVertexAttribArray(L.s); gl.vertexAttribPointer(L.s, 1, gl.FLOAT, false, 24, 20);
    gl.drawArrays(gl.TRIANGLES, 0, m.v.length / 6);
  });
};
var FOV = 30 * D2R;

/** Camera that fits a box, looking from the front or the back. */
function frame(min, max, back, aspect) {
  var c = [(min[0]+max[0])/2, (min[1]+max[1])/2, (min[2]+max[2])/2];
  var r = Math.hypot(max[0]-min[0], max[1]-min[1], max[2]-min[2]) / 2;
  var fit = Math.min(FOV, 2 * Math.atan(Math.tan(FOV / 2) * aspect));
  return { target: c, dist: r / Math.sin(fit / 2) * 0.92, yaw: back ? Math.PI + 0.45 : 0.45, pitch: 0.18 };
}
var BEHIND = { cape: 1, wings: 1, backpack: 1 };
// The part of the player a picture of each kind should include.
var REGION = {
  hat: [[-4.5,23.5,-4.5],[4.5,32.5,4.5]], glasses: [[-4.5,23.5,-4.5],[4.5,32.5,4.5]],
  boots: [[-4,0,-2],[4,10,2]], glove: [[-8,10,-2],[8,24,2]], shoulder: [[-8,18,-2],[8,32,2]]
};
var BODY = [[-8,0,-4],[8,32,4]];
function union(a, b) { return [[Math.min(a[0][0],b[0][0]),Math.min(a[0][1],b[0][1]),Math.min(a[0][2],b[0][2])],[Math.max(a[1][0],b[1][0]),Math.max(a[1][1],b[1][1]),Math.max(a[1][2],b[1][2])]]; }

// ── state ──────────────────────────────────────────────────────────────────
var live = document.getElementById("live");
var thumbCanvas = document.createElement("canvas"); thumbCanvas.width = thumbCanvas.height = 256;
var liveR = new Renderer(live, false), thumbR = new Renderer(thumbCanvas, true);
var player = null, skinId = null, items = new Map(), kinds = new Map(), failed = new Set();
var shown = [], queue = [], yaw = 0.45, pitch = 0.12, dragging = null;

function liveMeshes() {
  var list = player ? [player] : [];
  shown.forEach(function (k) { var m = items.get(k); if (m && kinds.get(k) !== "pet") list.push(m); });
  return list;
}
function drawLive() {
  var dpr = window.devicePixelRatio || 1, w = Math.round(live.clientWidth * dpr), h = Math.round(live.clientHeight * dpr);
  if (live.width !== w || live.height !== h) { live.width = w; live.height = h; }
  if (!w || !h) return;
  var box = BODY;
  liveMeshes().forEach(function (m) { if (m !== player && m.v.length) box = union(box, [m.min, m.max]); });
  var cam = frame(box[0], box[1], false, w / h);
  cam.yaw = yaw; cam.pitch = pitch;
  liveR.draw(liveMeshes(), cam);
}
var pending = false;
function redraw() { if (!pending) { pending = true; requestAnimationFrame(function () { pending = false; drawLive(); }); } }

function pump() {
  if (!player) return;
  for (var i = 0; i < queue.length; i++) {
    var key = queue[i], m = items.get(key);
    if (failed.has(key)) { queue.splice(i, 1); i--; continue; }
    if (!m) continue;
    queue.splice(i, 1);
    var kind = kinds.get(key);
    var box = union(REGION[kind] || BODY, [m.min, m.max]);
    thumbR.draw([player, m], frame(box[0], box[1], !!BEHIND[kind], 1));
    send({ type: "thumb", key: key, skin: skinId, url: thumbCanvas.toDataURL("image/png") });
    setTimeout(pump, 0);
    return;
  }
}

function handle(msg) {
  if (!msg || typeof msg !== "object") return;
  if (msg.type === "skin") {
    var id = msg.hash + "|" + (msg.slim ? 1 : 0);
    if (id === skinId) return;
    skinId = id; player = null;
    var src = msg.hash ? "https://textures.minecraft.net/texture/" + msg.hash : msg.fallback;
    loadImage(src).then(function (img) {
      if (skinId !== id) return;
      player = playerMesh(img, !!msg.slim, img.naturalHeight === 32);
      redraw(); pump();
    }, function () {
      if (skinId !== id) return;
      skinId = null; // so sending it again retries
      send({ type: "failed", key: "skin", error: "skin" });
    });
  } else if (msg.type === "item") {
    if (items.has(msg.key)) return;
    kinds.set(msg.key, msg.kind);
    // Inside then, so an error thrown straight away is reported too.
    Promise.resolve(msg).then(buildItem).then(function (mesh) { items.set(msg.key, mesh); redraw(); pump(); },
      function (e) { failed.add(msg.key); send({ type: "failed", key: msg.key, error: String(e && e.message || e) }); pump(); });
  } else if (msg.type === "show") {
    shown = msg.keys || []; redraw();
  } else if (msg.type === "thumb") {
    if (queue.indexOf(msg.key) < 0) queue.push(msg.key);
    pump();
  }
}
window.receive = handle;
window.addEventListener("message", function (e) {
  try { handle(typeof e.data === "string" ? JSON.parse(e.data) : e.data); } catch (err) {}
});
document.addEventListener("message", function (e) { try { handle(JSON.parse(e.data)); } catch (err) {} });

// Drag to turn the live preview.
live.addEventListener("pointerdown", function (e) { dragging = [e.clientX, e.clientY, yaw, pitch]; live.setPointerCapture(e.pointerId); });
live.addEventListener("pointermove", function (e) {
  if (!dragging) return;
  yaw = dragging[2] - (e.clientX - dragging[0]) * 0.012;
  pitch = Math.max(-0.6, Math.min(0.8, dragging[3] + (e.clientY - dragging[1]) * 0.006));
  redraw();
});
live.addEventListener("pointerup", function () { dragging = null; });
live.addEventListener("pointercancel", function () { dragging = null; });
window.addEventListener("resize", redraw);
send({ type: "ready" });
`;

export const RENDER_PAGE = `<!DOCTYPE html>
<html><head><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<style>html,body{margin:0;height:100%;background:transparent;overflow:hidden}
#live{width:100%;height:100%;display:block;touch-action:none;cursor:grab}</style></head>
<body><canvas id="live"></canvas><script>${script}</script></body></html>`;
