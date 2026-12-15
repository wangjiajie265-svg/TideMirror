"use strict";
const $ = (id) => document.getElementById(id);
const { width: W, height: H, count: N, index } = Tide;
const val = (id) => Number($(id).value);
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const modeState = (attr, name) =>
  document
    .querySelectorAll("[data-" + attr + "]")
    .forEach((el) => el.setAttribute("aria-pressed", String(el.dataset[attr] === name)));
let wall,
  point,
  view,
  look,
  tool,
  layout,
  sim,
  activeJob,
  playing = false,
  raf,
  mesh,
  drag,
  angle = -0.18;
const map = makeMap($("field")),
  surface = new Float32Array(N);
const tick = () => val("time"),
  target = () => val("duration"),
  size = () => val("sensors");
const controls = ["csv", "json", "save", "play", "jump", "time"];
const workerSource =
  $("engine").textContent +
  "\nself.onmessage=e=>{try{const s=Tide.solve(e.data);postMessage(s,[s.reverse.frames.buffer,s.forward.frames.buffer,s.shared.frames.buffer])}catch(err){postMessage({error:err.message})}}";
function stop() {
  playing = false;
  cancelAnimationFrame(raf);
  $("play").textContent = "▶ 播放";
}
function play() {
  if (playing) {
    stop();
    return;
  }
  if (!sim) return;
  const origin = tick() >= sim.T ? 0 : tick(),
    start = performance.now();
  playing = true;
  $("play").textContent = "Ⅱ 暂停";
  function run(t) {
    const k = Math.min(sim.steps - 1, origin + Math.floor(Math.max(0, t - start) / 18));
    if (k !== tick()) {
      $("time").value = k;
      draw();
    }
    if (k === sim.steps - 1) {
      stop();
      return;
    }
    raf = requestAnimationFrame(run);
  }
  raf = requestAnimationFrame(run);
}
function chart() {
  const c = $("plot").getContext("2d"),
    w = 690,
    h = 180;
  c.clearRect(0, 0, w, h);
  if (!sim) return;
  const a = sim.reverse.values,
    b = sim.shared.values;
  const m = Math.max(1e-10, ...a.map(Math.abs), ...b.map(Math.abs));
  const x = (i) => (i * (w - 2)) / (sim.steps - 1) + 1,
    y = (z) => h / 2 - (z / m) * (h / 2 - 9);
  c.strokeStyle = "#889faa55";
  c.lineWidth = 2;
  c.beginPath();
  c.moveTo(0, h / 2);
  c.lineTo(w, h / 2);
  c.stroke();
  for (const [values, color] of [
    [b, "#ffb77d"],
    [a, "#70e7cd"],
  ]) {
    c.strokeStyle = color;
    c.lineWidth = 3;
    c.beginPath();
    for (let i = 0; i < values.length; i++) c.lineTo(x(i), y(values[i]));
    c.stroke();
  }
  c.strokeStyle = "#fff8c8";
  c.lineWidth = 2;
  c.beginPath();
  c.moveTo(x(tick()), 0);
  c.lineTo(x(tick()), h);
  c.stroke();
}
function draw() {
  const t = tick();
  if (sim) {
    const { frames, scales } = sim[view];
    const mul = (scales[t] * val("light")) / (view === "forward" ? 9 : 3.7);
    for (let j = 0; j < N; j++) surface[j] = frames[t * N + j] * mul;
  } else surface.fill(0);
  const sensors = Tide.receivers(size());
  if (look === "flat") map(surface, wall, point, sensors);
  else mesh(surface, wall, point, sensors, angle);
  $("tick").textContent = t + " / " + $("time").max;
  $("tick").title = sim ? "目标振幅 " + sim[view].values[t].toPrecision(5) : "";
  $("coord").textContent = `X ${point % W}　Y ${Math.floor(point / W)}`;
  $("hint").textContent =
    look === "mesh" ? "拖动旋转水槽" : tool === "aim" ? "点水面移动目标" : "拖动修改挡板，松手更新";
  chart();
}
function outputs() {
  $("sensorOut").textContent = size() + " 个";
  $("durationOut").textContent = target() + " 步";
  $("lightOut").textContent = (val("light") / 100).toFixed(2) + "×";
}
function done(data) {
  activeJob?.terminate();
  activeJob = null;
  $("loading").hidden = true;
  if (data.error) {
    $("status").textContent = data.error;
    return;
  }
  sim = data;
  for (const id of controls) $(id).disabled = false;
  const { reverse: r, shared: s, T, steps, connected } = data;
  const gain = s.bound > 1e-9 ? r.values[T] / s.values[T] : null;
  $("time").max = steps - 1;
  $("time").value = T;
  $("flag").style.left = (T / (steps - 1)) * 100 + "%";
  $("status").textContent = connected ? "波场就绪" : "目标与阵列隔绝";
  $("connected").textContent = `连通阵元 ${connected} / ${size()}`;
  $("when").textContent = `t = ${T}`;
  $("gain").textContent = gain ? gain.toFixed(2) + "×" : "—";
  $("comparison").textContent = gain
    ? "相对共用波形的振幅比"
    : connected
      ? "信号太弱，可延长记录时间"
      : "没有连通路径，请擦除部分挡板";
  $("peak").textContent = r.values[T].toFixed(6);
  $("uniform").textContent = s.values[T].toFixed(6);
  $("error").textContent = "上界误差 " + r.error.toExponential(1);
  $("gain").dataset.ready = "1";
  draw();
}
function compute() {
  stop();
  activeJob?.terminate();
  activeJob = null;
  sim = null;
  delete $("gain").dataset.ready;
  outputs();
  $("status").textContent = "正在求解";
  $("loading").hidden = false;
  for (const id of ["gain", "peak", "uniform", "error", "when", "connected"]) $(id).textContent = "—";
  for (const id of controls) $(id).disabled = true;
  const config = { wall, point, n: size(), T: target() };
  let url;
  const fallback = () => {
    try {
      done(Tide.solve(config));
    } catch (e) {
      done({ error: e.message });
    }
  };
  try {
    url = URL.createObjectURL(new Blob([workerSource], { type: "text/javascript" }));
    const job = (activeJob = new Worker(url));
    job.onmessage = (e) => {
      if (job === activeJob) done(e.data);
    };
    job.onerror = (e) => {
      e.preventDefault();
      if (job === activeJob) fallback();
    };
    job.postMessage(config);
  } catch {
    fallback();
  } finally {
    if (url) URL.revokeObjectURL(url);
  }
}
function changeLook(next) {
  if (next === "mesh" && !mesh) {
    try {
      mesh = makeSurface($("mesh"));
    } catch (e) {
      $("status").textContent = e.message;
      next = "flat";
    }
  }
  look = next;
  $("mesh").hidden = next !== "mesh";
  $("field").hidden = next !== "flat";
  modeState("look", next);
  draw();
}
function setLayout(name) {
  layout = name;
  modeState("layout", name);
  wall = Tide.layout(name);
  point = index(110, 47);
  compute();
}
function reset() {
  view = "reverse";
  look = "flat";
  tool = "aim";
  angle = -0.18;
  drag = null;
  $("sensors").value = 12;
  $("duration").value = 376;
  $("light").value = 100;
  modeState("tool", tool);
  modeState("view", view);
  setLayout("reef");
  changeLook("flat");
}
function pointer(e) {
  const box = $("field").getBoundingClientRect();
  const x = clamp(Math.floor(((e.clientX - box.left) / box.width) * W), 13, W - 2),
    y = clamp(Math.floor(((e.clientY - box.top) / box.height) * H), 0, H - 1);
  if (tool === "aim") {
    if (e.clientX - box.left < (box.width * 13) / W) {
      $("status").textContent = "左侧为阵元保留区";
      return;
    }
    if (wall[index(x, y)]) {
      $("status").textContent = "请点选空白水面";
      return;
    }
    point = index(x, y);
  } else {
    const [a, b] = drag.prev || [x, y];
    const steps = Math.max(Math.abs(x - a), Math.abs(y - b), 1);
    for (let t = 0; t <= steps; t++) {
      Tide.dab(
        wall,
        Math.round(a + ((x - a) * t) / steps),
        Math.round(b + ((y - b) * t) / steps),
        tool === "pen" ? 1 : 3,
        tool === "pen" ? 1 : 0,
      );
    }
    wall[point] = 0;
    drag.prev = [x, y];
    layout = "custom";
    modeState("layout", layout);
  }
  drag.changed = true;
  draw();
}
$("field").onpointerdown = (e) => {
  if (!sim || drag) return;
  stop();
  drag = { id: e.pointerId, changed: false };
  e.target.setPointerCapture(e.pointerId);
  pointer(e);
};
$("field").onpointermove = (e) => {
  if (drag && drag.id === e.pointerId) pointer(e);
};
$("field").onlostpointercapture = (e) => {
  if (drag && drag.id === e.pointerId) {
    const changed = drag.changed;
    drag = null;
    if (changed) compute();
  }
};
$("mesh").onpointerdown = (e) => {
  e.target.setPointerCapture(e.pointerId);
};
$("mesh").onpointermove = (e) => {
  if (e.target.hasPointerCapture(e.pointerId)) {
    angle = clamp(angle + e.movementX * 0.005, -0.42, 0.42);
    draw();
  }
};
$("time").oninput = () => {
  stop();
  draw();
};
$("plot").onclick = (e) => {
  if (!sim) return;
  stop();
  $("time").value = Math.round((e.offsetX / $("plot").clientWidth) * (sim.steps - 1));
  draw();
};
$("jump").onclick = () => {
  stop();
  $("time").value = sim.T;
  draw();
};
$("play").onclick = play;
$("reset").onclick = reset;
for (const id of ["duration", "sensors"]) {
  $(id).oninput = () => {
    $("status").textContent = "松手重新计算";
    outputs();
  };
  $(id).onchange = compute;
}
$("light").oninput = () => {
  outputs();
  draw();
};
for (const b of document.querySelectorAll("[data-layout]")) b.onclick = () => setLayout(b.dataset.layout);
for (const b of document.querySelectorAll("[data-view]"))
  b.onclick = () => {
    stop();
    view = b.dataset.view;
    modeState("view", view);
    draw();
  };
for (const b of document.querySelectorAll("[data-look]")) b.onclick = () => changeLook(b.dataset.look);
for (const b of document.querySelectorAll("[data-tool]"))
  b.onclick = () => {
    tool = b.dataset.tool;
    modeState("tool", tool);
    changeLook("flat");
  };
$("why").onclick = () => {
  stop();
  $("guide").showModal();
};
$("close").onclick = () => $("guide").close();
function save(file, blob) {
  const a = document.createElement("a");
  a.download = file;
  a.href = URL.createObjectURL(blob);
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
$("save").onclick = () => {
  stop();
  draw();
  const file = `TideMirror-${view}-${tick()}.png`;
  $(look === "mesh" ? "mesh" : "field").toBlob((blob) => {
    if (blob) save(file, blob);
  }, "image/png");
};
$("json").onclick = () => {
  const snapshot = {
    schema: "tidemirror/1",
    width: W,
    height: H,
    c2: Tide.c2,
    beta: Tide.beta,
    pulse: Array.from(Tide.pulse),
    T: sim.T,
    point,
    wall: Array.from(wall).join(""),
    sensors: sim.sensors,
    forward: Array.from(sim.forward.values),
  };
  for (const name of ["reverse", "shared"])
    snapshot[name] = { bound: sim[name].bound, values: Array.from(sim[name].values) };
  save("TideMirror.json", new Blob([JSON.stringify(snapshot, null, 2)], { type: "application/json" }));
};
$("csv").onclick = () => {
  const records = [...sim.h, ...sim.reverse.signals, ...sim.shared.signals];
  const columns = [
    "t",
    "forward_target",
    "reverse_target",
    "shared_target",
    ...["response", "drive", "common"].flatMap((label) => sim.sensors.map((_, i) => label + "_" + (i + 1))),
  ];
  const lines = [columns.join(",")];
  for (let t = 0; t < sim.steps; t++)
    lines.push(
      [
        t,
        sim.forward.values[t],
        sim.reverse.values[t],
        sim.shared.values[t],
        ...records.map((x) => x[t] ?? 0),
      ].join(","),
    );
  save("TideMirror.csv", new Blob([lines.join("\r\n") + "\r\n"], { type: "text/csv" }));
};
window.addEventListener("pagehide", stop);
reset();
