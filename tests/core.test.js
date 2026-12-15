const T = require("../web/core");
const test = require("node:test"),
  assert = require("node:assert/strict");
const base = { n: 12, T: 376, point: T.index(110, 47) };
const fieldNorm = (signals) => signals.reduce((sum, h) => sum + h.reduce((s, x) => s + x * x, 0), 0);
const near = (a, b) => assert.ok(Math.abs(a - b) < 2e-12, JSON.stringify([a, b]));
for (const name of ["reef", "empty", "bay", "narrows"]) {
  test(name + " replay reaches both analytic bounds", () => {
    const m = T.solve({ ...base, wall: T.layout(name) }, false);
    for (const key of ["reverse", "shared"]) {
      const s = m[key];
      near(s.values[base.T], s.bound);
      near(fieldNorm(s.signals), 1);
      assert.ok(s.values.every(Number.isFinite));
    }
    assert.ok(m.shared.bound <= m.reverse.bound + 1e-12);
    if (name === "reef") {
      near(m.reverse.bound, 0.1272578248143808);
      near(m.shared.bound, 0.0606844822683838);
    }
  });
}
test("single channel projections coincide and pulse is balanced", () => {
  near(
    T.pulse.reduce((s, x) => s + x, 0),
    0,
  );
  const m = T.solve({ ...base, n: 1, wall: T.layout("empty") }, false);
  assert.deepEqual(m.reverse.values, m.shared.values);
});
test("closed partition yields silent drives and no propagation", () => {
  const wall = T.layout("empty");
  for (let i = 0; i < T.height; i++) wall[T.index(48, i)] = 1;
  const s = T.solve({ ...base, T: 220, wall });
  assert.equal(s.connected, 0);
  assert.equal(s.reverse.bound, 0);
  assert.ok(s.shared.values.every((x) => x === 0));
  assert.ok(!s.reverse.frames.some(Boolean));
  for (let t = 0; t < s.steps; t++) assert.equal(s.forward.frames[t * T.count + T.index(48, 30)], 0);
});
test("adjacency is reciprocal and preserves a spatial constant", () => {
  const g = T.graph(T.layout("reef"));
  const a = new Float64Array(T.count).fill(1);
  const b = new Float64Array(T.count).fill(1);
  T.advance(a, b, g);
  for (let i = 0; i < T.count; i++) {
    near(a[i], 1);
    for (const j of [g.a[i], g.b[i], g.c[i], g.d[i]])
      if (i !== j) assert.ok([g.a[j], g.b[j], g.c[j], g.d[j]].includes(i));
  }
});
test("weighted projection dominates deterministic independent drives", () => {
  const traces = Array.from({ length: 5 }, (_, i) =>
    Float64Array.from({ length: 30 }, (_, t) => Math.sin(0.4 * t + i)),
  );
  const optimum = T.drive(traces, false),
    shared = T.drive(traces, true);
  function evaluate(d) {
    return traces.reduce(
      (total, h, j) => total + h.reduce((s, x, i) => s + x * d[j][h.length - 1 - i], 0),
      0,
    );
  }
  near(evaluate(optimum.signals), optimum.bound);
  near(evaluate(shared.signals), shared.bound);
  for (let k = 0; k < 200; k++) {
    const d = traces.map((v, j) => v.map((_, i) => Math.cos(j * k + i * 0.21)));
    assert.ok(evaluate(d) <= optimum.bound * Math.sqrt(fieldNorm(d)) + 1e-10);
  }
});
test("reject invalid elements or occupied source", () => {
  const wall = T.layout("reef");
  assert.throws(() => T.solve({ ...base, n: 0, wall }));
  assert.throws(() => T.solve({ ...base, point: T.index(38, 20), wall }));
  assert.throws(() => T.solve({ ...base, point: T.receivers(base.n)[0], wall }));
  assert.throws(() => T.solve({ ...base, T: 551, wall }));
});
