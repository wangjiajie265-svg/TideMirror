"""Check one exported experiment with double precision edge fluxes in PyTorch."""

import argparse
import json
from pathlib import Path

import torch


def check(path, device):
    if path.stat().st_size > 1_000_000:
        raise ValueError("Oversize experiment")
    obj = json.loads(path.read_text(encoding="utf8"))
    w, h = 144, 96
    if (obj["schema"], obj["width"], obj["height"]) != ("tidemirror/1", w, h):
        raise ValueError("Unexpected format")
    T, point, sensors = obj["T"], obj["point"], obj["sensors"]
    if not (type(T) is int and 1 <= T <= 550 and 1 <= len(sensors) <= 16):
        raise ValueError("Invalid size")
    sites = [point, *sensors]
    if not all(type(i) is int and 0 <= i < w * h for i in sites) or len(
        set(sites)
    ) != len(sites):
        raise ValueError("Invalid locations")
    if (
        len(obj["wall"]) != w * h
        or set(obj["wall"]) - {"0", "1"}
        or any(obj["wall"][i] == "1" for i in sites)
    ):
        raise ValueError("Invalid obstacle mask")
    if (obj["c2"], obj["beta"]) != (0.41, 0.994):
        raise ValueError("Unsupported coefficients")

    def vector(data):
        return torch.as_tensor(data, device=device, dtype=torch.float64)

    pulse = vector([1, 3, 5, 6, 5, 3, 1, -1, -3, -5, -6, -5, -3, -1]) / 24
    torch.testing.assert_close(vector(obj["pulse"]), pulse, rtol=0, atol=1e-14)
    water = vector([x == "0" for x in obj["wall"]]).view(h, w)
    horizontal = water[:, 1:] * water[:, :-1]
    vertical = water[1:] * water[:-1]
    steps = T + 43

    # Each undirected water-water edge pushes equal and opposite changes.
    def series(src, forces):
        u = torch.zeros_like(water)
        old = u.clone()
        observed = vector([0.0] * (len(sites) * steps)).view(len(sites), steps)
        positions = torch.tensor(src, device=device, dtype=torch.long)
        monitors = torch.tensor(sites, device=device, dtype=torch.long)
        for k in range(steps):
            x = (u[:, 1:] - u[:, :-1]) * horizontal
            y = (u[1:] - u[:-1]) * vertical
            delta = torch.zeros_like(u)
            delta[:, 1:] -= x
            delta[:, :-1] += x
            delta[1:] -= y
            delta[:-1] += y
            nxt = u + 0.994 * (u - old) + 0.41 * delta
            nxt.view(-1)[positions] += forces[:, k]
            observed[:, k] = nxt.view(-1)[monitors]
            old, u = u, nxt
        return observed

    start = vector([0.0] * steps).view(1, steps)
    start[0, : len(pulse)] = pulse
    recorded = series([point], start)
    worst = 0.0

    def verify(a, b):
        nonlocal worst
        torch.testing.assert_close(a, b, atol=2e-10, rtol=1e-9)
        worst = max(worst, float((a - b).abs().max().item()))

    verify(recorded[0], vector(obj["forward"]))
    responses = recorded[1:, : T + 1]
    for which in ("reverse", "shared"):
        drive = responses.flip(1)
        if which == "shared":
            drive = drive.mean(dim=0, keepdim=True).expand_as(drive)
        norm = drive.norm()
        drive = drive / norm.clamp_min(1e-300)
        forces = torch.zeros((len(sensors), steps), device=device, dtype=torch.float64)
        for j in range(len(pulse)):
            forces[:, j : j + T + 1] += drive * pulse[j]
        simulated = series(sensors, forces)[0]
        verify(simulated, vector(obj[which]["values"]))
        verify(norm, vector(obj[which]["bound"]))
        verify(simulated[T], norm)
        print(which, simulated[T].item(), "bound", norm.item())
    print("PASS", steps * 3, "target samples", device, "max absolute error", worst)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("experiment", type=Path)
    parser.add_argument("--device", choices=("cpu", "cuda"), default="cpu")
    args = parser.parse_args()
    if args.device == "cuda":
        print(torch.cuda.get_device_name(0))
    check(args.experiment, args.device)
