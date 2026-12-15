"use strict";
const Tide = (() => {
  const width = 144,
    height = 96,
    count = width * height,
    c2 = 0.41,
    beta = 0.994,
    tail = 42;
  const pulse = Float64Array.from([1, 3, 5, 6, 5, 3, 1, -1, -3, -5, -6, -5, -3, -1], (x) => x / 24);
  const index = (x, y) => x + width * y;
  function layout(name) {
    const wall = new Uint8Array(count);
    function line(x, y, X, Y, r = 1) {
      const steps = Math.max(Math.abs(X - x), Math.abs(Y - y), 1);
      for (let t = 0; t <= steps; t++)
        dab(wall, Math.round(x + ((X - x) * t) / steps), Math.round(y + ((Y - y) * t) / steps), r, 1);
    }
    if (name === "narrows") {
      line(51, 0, 51, 32);
      line(51, 48, 51, 95);
      line(82, 0, 82, 55);
      line(82, 69, 82, 95);
      line(102, 23, 121, 15);
      line(103, 75, 127, 81);
    } else if (name === "reef") {
      for (const [x, y, r] of [
        [38, 20, 6],
        [32, 59, 4],
        [53, 41, 7],
        [48, 80, 6],
        [65, 10, 4],
        [78, 34, 6],
        [77, 68, 8],
        [100, 15, 5],
        [99, 82, 4],
        [123, 27, 5],
        [130, 62, 4],
      ])
        dab(wall, x, y, r, 1);
    } else if (name === "bay") {
      line(26, 0, 73, 35);
      line(26, 95, 73, 61);
      line(58, 0, 92, 20);
      line(58, 95, 92, 75);
      line(96, 36, 96, 59);
    } else if (name !== "empty") throw Error("未知布局。");
    return wall;
  }
  function dab(wall, x, y, r, value) {
    for (let j = Math.max(0, y - r); j <= Math.min(height - 1, y + r); j++)
      for (let i = Math.max(0, x - r); i <= Math.min(width - 1, x + r); i++) {
        if ((j - y) ** 2 + (i - x) ** 2 <= r * r) wall[index(i, j)] = value;
      }
  }
  function receivers(n) {
    if (!Number.isInteger(n) || n < 1 || n > 16) throw Error("阵元数无效。");
    return Array.from({ length: n }, (_, i) => index(8, Math.round(7 + (81 * (i + 0.5)) / n)));
  }
  function graph(wall) {
    const a = new Uint16Array(count),
      b = a.slice(),
      c = a.slice(),
      d = a.slice();
    for (let i = 0; i < count; i++) {
      const x = i % width;
      a[i] = !x || wall[i] || wall[i - 1] ? i : i - 1;
      b[i] = x === width - 1 || wall[i] || wall[i + 1] ? i : i + 1;
      c[i] = i < width || wall[i] || wall[i - width] ? i : i - width;
      d[i] = i >= count - width || wall[i] || wall[i + width] ? i : i + width;
    }
    return { a, b, c, d };
  }
  function advance(old, u, g) {
    const { a, b, c, d } = g,
      q = 1 + beta - 4 * c2;
    for (let i = 0; i < count; i++) {
      old[i] = q * u[i] + c2 * (u[a[i]] + u[b[i]] + u[c[i]] + u[d[i]]) - beta * old[i];
    }
  }
  function reach(wall, point, sensors) {
    const q = [point],
      seen = new Uint8Array(count);
    seen[point] = 1;
    for (let k = 0; k < q.length; k++) {
      const i = q[k];
      for (const j of [i - 1, i + 1, i - width, i + width]) {
        if (j < 0 || j >= count || Math.abs((i % width) - (j % width)) > 1 || wall[j] || seen[j]) continue;
        seen[j] = 1;
        q.push(j);
      }
    }
    return sensors.filter((i) => seen[i]).length;
  }
  function convolve(signal, steps) {
    const f = new Float64Array(steps);
    for (let k = 0; k < signal.length; k++)
      for (let t = 0; t < pulse.length && t + k < steps; t++) f[k + t] += signal[k] * pulse[t];
    return f;
  }
  function drive(h, shared) {
    const n = h.length,
      steps = h[0].length;
    const signals = Array.from({ length: n }, () => new Float64Array(steps));
    let sum = 0;
    for (let k = 0; k < steps; k++) {
      const mean = shared ? h.reduce((x, a) => x + a[k], 0) / n : 0;
      for (let i = 0; i < n; i++) {
        const value = shared ? mean : h[i][k];
        signals[i][steps - 1 - k] = value;
        sum += value * value;
      }
    }
    const bound = Math.sqrt(sum);
    if (bound > 0) for (const a of signals) for (let i = 0; i < steps; i++) a[i] /= bound;
    return { signals, bound };
  }
  function solve({ wall, point, n, T }, record = true) {
    if (!(wall instanceof Uint8Array) || wall.length !== count || wall.some((x) => x > 1))
      throw Error("挡板数据错误。");
    const sensors = receivers(n);
    if (
      !Number.isInteger(point) ||
      point < 0 ||
      point >= count ||
      wall[point] ||
      sensors.includes(point) ||
      sensors.some((i) => wall[i])
    )
      throw Error("挡板、目标和阵元不能重叠。");
    if (!Number.isInteger(T) || T < 1 || T > 550) throw Error("记录长度无效。");
    const steps = T + 1 + tail,
      g = graph(wall);
    const h = sensors.map(() => new Float64Array(T + 1));
    function run(src, forces, observe = false) {
      let last = new Float64Array(count),
        u = last.slice();
      const values = new Float64Array(steps);
      const frames = record ? new Int8Array(count * steps) : null,
        scales = new Float32Array(steps);
      for (let t = 0; t < steps; t++) {
        if (t) advance(last, u, g);
        for (let j = 0; j < src.length; j++) last[src[j]] += forces[j][t] || 0;
        const swap = last;
        last = u;
        u = swap;
        values[t] = u[point];
        if (observe && t <= T) for (let i = 0; i < n; i++) h[i][t] = u[sensors[i]];
        if (record) {
          let peak = 0;
          for (let i = 0; i < count; i++) peak = Math.max(peak, Math.abs(u[i]));
          scales[t] = peak / 127;
          const scale = peak ? 127 / peak : 0;
          for (let i = 0; i < count; i++) frames[t * count + i] = Math.round(u[i] * scale);
        }
      }
      return { values, frames, scales };
    }
    const forward = run([point], [pulse], true);
    const connected = reach(wall, point, sensors);
    function rewind(shared) {
      const { signals, bound } = drive(h, shared);
      const field = run(
        sensors,
        signals.map((s) => convolve(s, steps)),
      );
      return { ...field, signals, bound, error: Math.abs(bound - field.values[T]) };
    }
    return { h, sensors, T, steps, connected, forward, reverse: rewind(false), shared: rewind(true) };
  }
  return {
    width,
    height,
    count,
    c2,
    beta,
    tail,
    pulse,
    index,
    layout,
    dab,
    receivers,
    graph,
    advance,
    drive,
    convolve,
    solve,
  };
})();
if (typeof module !== "undefined") module.exports = Tide;
