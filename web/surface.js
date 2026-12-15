"use strict";
// A perspective-free, rotatable height field. All vertices use the solver grid.
function makeSurface(canvas) {
  const gl = canvas.getContext("webgl2", { antialias: true, preserveDrawingBuffer: true, alpha: false });
  if (!gl) throw Error("立体显示需要 WebGL 2。已保留俯视图。");
  function shader(type, src) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(sh));
    return sh;
  }
  const vert = `#version 300 es
 precision highp float;
 uniform highp sampler2D grid;
 uniform float angle;
 out vec3 world;
 out vec2 signal;
 void main(){
   ivec2 at=ivec2(gl_VertexID%144,gl_VertexID/144);
   vec2 s=texelFetch(grid,at,0).rg;
   float h=s.y==1.?6.:9.*s.x/sqrt(1.+s.x*s.x);
   vec2 xz=vec2(at)-vec2(71.5,47.5);
   vec2 pos=mat2(cos(angle),sin(angle),-sin(angle),cos(angle))*xz;
   world=vec3(pos.x,h,pos.y);
   signal=s;
   gl_Position=vec4(pos.x/90.,(-pos.y*.69+h*.724)/60.,-(pos.y*.724+h*.69)/120.,1.);
 }`;
  const frag = `#version 300 es
 precision highp float;
 in vec3 world;
 in vec2 signal;
 out vec4 color;
 void main(){
   vec3 normal=normalize(cross(dFdx(world),dFdy(world)));
   if(normal.y<0.)normal=-normal;
   vec3 light=normalize(vec3(-.45,1.,-.35));
   vec3 eye=normalize(vec3(0.,.69,.724));
   float diffuse=.42+.66*max(dot(normal,light),0.);
   float shine=pow(max(0.,dot(normal,normalize(light+eye))),14.);
   vec3 water=mix(vec3(.035,.195,.27),signal.x>0.?vec3(.29,.99,.87):vec3(.29,.44,1.),min(abs(signal.x),1.));
   vec3 base=mix(water,vec3(.96,.70,.38),smoothstep(.25,1.,signal.y));
   if(signal.y>1.5)base=vec3(1.,.96,.62);
   color=vec4(base*diffuse+.38*shine,1.);
 }`;
  const program = gl.createProgram();
  gl.attachShader(program, shader(gl.VERTEX_SHADER, vert));
  gl.attachShader(program, shader(gl.FRAGMENT_SHADER, frag));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  const loc = gl.getUniformLocation(program, "angle");
  const { width: w, height: h, count } = Tide;
  const elements = [];
  for (let y = 0; y < h - 1; y++)
    for (let x = 0; x < w - 1; x++) {
      const i = y * w + x;
      elements.push(i, i + w, i + 1, i + 1, i + w, i + w + 1);
    }
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(elements), gl.STATIC_DRAW);
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RG32F, w, h);
  gl.enable(gl.DEPTH_TEST);
  gl.clearColor(0.035, 0.086, 0.132, 1);
  const data = new Float32Array(2 * count);
  return (v, wall, point, sensors, angle) => {
    for (let i = 0; i < count; i++) {
      data[i * 2] = v[i];
      data[2 * i + 1] = wall[i];
    }
    data[point * 2 + 1] = 3;
    for (const i of sensors) data[i * 2 + 1] = 2;
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.uniform1f(loc, angle);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, w, h, gl.RG, gl.FLOAT, data);
    gl.drawElements(gl.TRIANGLES, elements.length, gl.UNSIGNED_SHORT, 0);
  };
}
function isolines(c, v, wall, w, h) {
  // Segment interpolation on cell edges, omitting solid cells.
  c.lineWidth = 1.25;
  for (const level of [-0.65, -0.32, 0.32, 0.65]) {
    c.strokeStyle = level < 0 ? "#b7caff72" : "#a2ffe872";
    c.beginPath();
    for (let y = 0; y < h - 1; y++)
      for (let x = 0; x < w - 1; x++) {
        const i = y * w + x;
        if (wall[i] || wall[i + 1] || wall[i + w] || wall[i + w + 1]) continue;
        const a = v[i],
          b = v[i + 1],
          d = v[i + w],
          e = v[i + w + 1];
        let x0, y0;
        function segment(u, t) {
          const X = 4 + 8 * (x + u),
            Y = 4 + 8 * (y + t);
          if (x0 === undefined) {
            x0 = X;
            y0 = Y;
          } else {
            c.moveTo(x0, y0);
            c.lineTo(X, Y);
            x0 = undefined;
          }
        }
        if (a >= level !== b >= level) segment((level - a) / (b - a), 0);
        if (b >= level !== e >= level) segment(1, (level - b) / (e - b));
        if (d >= level !== e >= level) segment((level - d) / (e - d), 1);
        if (a >= level !== d >= level) segment(0, (level - a) / (d - a));
      }
    c.stroke();
  }
}
function makeMap(canvas) {
  const { width: w, height: h, count } = Tide,
    c = canvas.getContext("2d");
  const layer = document.createElement("canvas");
  layer.width = w;
  layer.height = h;
  const pen = layer.getContext("2d"),
    im = pen.createImageData(w, h);
  function disc(x, y, r, fill, stroke, line = 2) {
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    if (fill) {
      c.fillStyle = fill;
      c.fill();
    }
    if (stroke) {
      c.strokeStyle = stroke;
      c.lineWidth = line;
      c.stroke();
    }
  }
  return (v, wall, point, sensors) => {
    for (let i = 0; i < count; i++) {
      const s = v[i],
        p = i * 4;
      const slope = (v[i - 1] || 0) - (v[i + 1] || 0) + (v[i - w] || 0) - (v[i + w] || 0);
      const spec = Math.min(65, 60 * Math.max(0, slope) ** 2);
      const u = Math.min(1, Math.abs(s)),
        hot = Math.max(0, Math.abs(s) - 1);
      im.data[p] = 10 + (s > 0 ? 51 : 49) * u + spec + 180 * hot;
      im.data[p + 1] = 37 + (s > 0 ? 201 : 78) * u + spec + 100 * hot;
      im.data[p + 2] = 54 + (s > 0 ? 154 : 195) * u + spec + 30 * hot;
      im.data[p + 3] = 255;
    }
    pen.putImageData(im, 0, 0);
    c.imageSmoothingEnabled = true;
    c.drawImage(layer, 0, 0, canvas.width, canvas.height);
    isolines(c, v, wall, w, h);
    c.lineWidth = 1;
    c.strokeStyle = "#9bcbd514";
    c.beginPath();
    for (let i = 0; i < 144; i += 12) {
      c.moveTo(i * 8, 0);
      c.lineTo(i * 8, 768);
      c.moveTo(0, i * 8);
      c.lineTo(1152, i * 8);
    }
    c.stroke();
    for (let i = 0; i < count; i++)
      if (wall[i]) {
        c.fillStyle =
          !wall[i - w] || !wall[i - 1] ? "#ffe1a8" : !wall[i + w] || !wall[i + 1] ? "#b57242" : "#ecae69";
        c.fillRect((i % w) * 8, Math.floor(i / w) * 8, 8, 8);
      }
    const x = (point % w) * 8 + 4,
      y = Math.floor(point / w) * 8 + 4;
    disc(x, y, 24, null, "#0e2b44ab", 6);
    disc(x, y, 24, null, "#fff1a4", 3);
    for (const j of [-1, 1]) {
      c.fillStyle = "#fff1a4";
      c.fillRect(x + j * 32 - 5, y - 1, 10, 2);
      c.fillRect(x - 1, y + j * 32 - 5, 2, 10);
    }
    for (const p of sensors) {
      const sx = (p % w) * 8 + 4,
        sy = Math.floor(p / w) * 8 + 4;
      c.fillStyle = "#b2fff965";
      c.fillRect(0, sy - 1, sx - 8, 2);
      disc(sx, sy, 10, "#0e2939", "#dfffee", 2);
      disc(sx, sy, 5, "#81efc4");
    }
  };
}
