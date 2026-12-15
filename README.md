# TideMirror · 水波时间反演

An offline ripple tank you can draw on. A pulse crosses a maze of reflecting objects. An array records the response and drives the water in reverse order. Compare its focus with the strongest common signal every channel could share under the same coefficient norm.

[Download TideMirror.html](https://github.com/wangjiajie265-svg/TideMirror/releases/download/v0.1.0/TideMirror.html) · [Mobile layout](docs/mobile.png) · [PyTorch cross-check](tools/check.py)

![Time-reversal experiment with twelve receivers and a reef](docs/preview.png)

## 做一次小实验

1. 打开离线文件，选择「原始波」并播放。浅黄色圆环是波源，左边的阵元会记录经过反射的波形。
2. 选择「时间反演」再播放，让各个阵元独立倒放对应的信号。点「回到焦点」，看指定时刻的振幅。切换「共用波形」比较，或把阵元减到 1 个，两者会重合。
3. 在俯视图重新选点，选择「挡板」拖出一整道墙，再用「擦除」开一道口。最左侧预留给阵列。目标点本身保留为水面。隔断全部传播路径时，信号为零。
4. 切换「立体」，左右拖动改变观察角度。可以在下方拖动时间滑块，也可以直接点击目标轨迹图。增益只影响显示。点击「保存画面」导出当前帧。
5. 下载 CSV 查看每个阵元的记录、滤波前驱动与三组目标轨迹。JSON 包含完整挡板掩码、参数和目标序列，可用下面的脚本独立复核。实验在本机运行，刷新即重置。

![Rotatable WebGL 2 mesh of the computed height field](docs/mesh.png)

## The numerical experiment

The water grid has 144 × 96 cells. Open orthogonal neighbors exchange displacement. Blocked edges and the outer rim have zero normal flux. Starting at rest, the solver advances

```
u[t] = u[t−1] + β (u[t−1] − u[t−2]) + c² L u[t−1] + f[t]
```

Here β = 0.994, c² = 0.41 and L is the sum of differences between connected neighbors and the current cell. The graph is undirected. Its negative Laplacian has eigenvalues between 0 and 8. For each eigenvalue λ, the recurrence has characteristic polynomial z² − (1 + β − c²λ) z + β, with 8c² < 2(1 + β). The constant spatial mode has a unit root. The injected 14-tap pulse has zero sum.

### What is being optimized?

Write hᵢ[t] for the recording at receiver i when the target emits the pulse. During replay every input sequence dᵢ is convolved with that same causal pulse. Symmetry of the spatial operator gives the following target amplitude at step T.

```
a(T) = Σᵢ Σₖ dᵢ[k] hᵢ[T−k]       0 ≤ k ≤ T
```

- **Independent replay.** Reverse each recording, then normalize all channels together. Cauchy–Schwarz gives the attained upper bound ‖h‖₂ when Σ d² = 1.
- **Common replay.** Project the reversed traces onto the subspace where all channels are identical by replacing them with their mean. Normalize that projection jointly. Its norm before normalization is the best attainable amplitude under the same additional constraint.
- If a norm is zero the app emits silence. A tiny denominator suppresses the ratio. The displayed bound error compares the target sample from a separate forward integration of the independent drive to the analytic bound.

The normalization applies to **drive coefficients before filtering**. It does not equate acoustic power or physical work. The ratio concerns one target at one instant. Another cell may have a larger amplitude. Reflections, finite acquisition time and damping prevent perfect reversal of the entire field. These are dimensionless teaching experiments. Depth variation, dispersion of actual water waves and nonlinear effects are outside this model.

### Rendering and reproduction

The browser integrates all three fields in a worker where available. A double-precision solver stores the target and channel traces, with scaled signed 8-bit snapshots for the visualizations. Top view contours and the WebGL 2 height mesh use those snapshots. Colors and height saturate at high gain. A 2D view remains available without WebGL. The mesh uses grid vertices, two triangles per cell and normals evaluated from surface derivatives.

```sh
python build.py
node --test tests/core.test.js
python -m pip install playwright
python -m playwright install chromium
python tests/browser.py
```

For the independent solver, install PyTorch with CPU or CUDA support, export the experiment JSON from the app and run one of the following.

```sh
python tools/check.py TideMirror.json
python tools/check.py TideMirror.json --device cuda
```

This checker recomputes the recurrence by accumulating equal and opposite fluxes on each open edge. It compares three complete target histories, both analytic bounds and both observed focus samples.

| Default reef, 12 channels, step 376 | Observed amplitude |
|---|---:|
| Independent | 0.127258 |
| Common | 0.060684 |
| Ratio | 2.10× |

On a local RTX 5090 Laptop GPU, the PyTorch double-precision pass agreed with the browser to within 3.0 × 10⁻¹⁶ absolute error across 1,257 target samples. A separate CPU run differed by at most 3.7 × 10⁻¹⁶. These values measure agreement between implementations on the default scenario. Tests also exercise sealed chambers, reciprocity, a single channel, the projection bound and the editable interface.

MIT. All fields and artwork are generated locally.
