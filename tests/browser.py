import argparse
import csv
import json
from pathlib import Path

from playwright.sync_api import sync_playwright

parser = argparse.ArgumentParser()
parser.add_argument("path", type=Path, nargs="?", default=Path("dist/TideMirror.html"))
parser.add_argument("--channel")
parser.add_argument("--screens", type=Path)
args = parser.parse_args()
with sync_playwright() as pw:
    browser = pw.chromium.launch(
        channel=args.channel,
        args=["--enable-gpu", "--use-angle=d3d11", "--force_high_performance_gpu"]
        if args.channel == "msedge"
        else ["--enable-unsafe-swiftshader"],
    )
    page = browser.new_page(offline=True, viewport={"width": 1400, "height": 950})
    page.set_default_timeout(15000)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on(
        "request",
        lambda req: errors.append(req.url) if req.url.startswith("http") else None,
    )
    page.goto(args.path.resolve().as_uri())
    loc = page.locator
    page.wait_for_selector("#gain[data-ready]")
    for width in (1400, 1024, 820, 320, 390):
        page.set_viewport_size({"width": width, "height": 844})
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), (
            width
        )
        if args.screens and width in (1400, 390):
            args.screens.mkdir(exist_ok=True, parents=True)
            img = "preview.png" if width == 1400 else "mobile.png"
            page.screenshot(path=args.screens / img, full_page=True)
    page.set_viewport_size({"width": 1400, "height": 980})
    assert loc("#gain").inner_text() == "2.10×"

    def download(id):
        with page.expect_download() as d:
            page.click("#" + id)
        return d.value.path().read_bytes()

    report = json.loads(download("json"))
    assert report["T"] == 376 and report["sensors"] and len(report["wall"]) == 144 * 96
    rows = list(csv.reader(download("csv").decode().splitlines()))
    assert len(rows) == 420 and len(rows[0]) == 40
    assert abs(float(rows[377][2]) - report["reverse"]["bound"]) < 1e-12
    assert download("save").startswith(b"\x89PNG")
    page.click("[data-view='forward']")
    page.click("#play")
    page.wait_for_function("playing && tick()>1 && tick()<376")
    page.click("#play")
    page.click("#jump")
    assert page.evaluate("tick()===376 && !playing")
    page.click("[data-view='shared']")
    page.fill("#light", "150")
    assert page.evaluate("view==='shared' && sim.T===376")
    page.click("[data-look='mesh']")
    if loc("#mesh").is_visible():
        assert page.evaluate("""() => {
        const gl=document.querySelector("#mesh").getContext("webgl2")
        const data=new Uint8Array(1152*768*4)
        gl.readPixels(0,0,1152,768,gl.RGBA,gl.UNSIGNED_BYTE,data)
        return gl.getError()===0 && data.filter((v,i)=>i%4===1 && v>80).length>1000
        }""")
        print("PASS WebGL mesh")
    else:
        assert "WebGL" in loc("#status").inner_text()
    page.click("[data-tool='pen']")
    page.click("[data-layout='empty']")
    page.wait_for_selector("#gain[data-ready]")
    box = loc("#field").bounding_box()
    x = box["x"] + box["width"] * 0.4
    page.mouse.move(x, box["y"] + 1)
    page.mouse.down()
    page.mouse.move(x, box["y"] + box["height"] - 1, steps=6)
    page.mouse.up()
    page.wait_for_function("sim && sim.connected===0")
    assert loc("#gain").inner_text() == "—"
    page.click("[data-tool='erase']")
    page.mouse.click(x, box["y"] + box["height"] * 0.5)
    page.wait_for_function("sim && sim.connected===12")
    page.click("[data-tool='aim']")
    page.mouse.click(box["x"] + 0.61 * box["width"], box["y"] + 0.7 * box["height"])
    page.wait_for_function("sim && point!==Tide.index(110,47)")
    page.fill("#sensors", "1")
    page.dispatch_event("#sensors", "change")
    page.wait_for_function("sim && sim.sensors.length===1")
    assert loc("#gain").inner_text() == "1.00×"
    page.click("#reset")
    page.wait_for_selector("#gain[data-ready]")
    page.click("#why")
    page.click("#close")
    assert loc("#gain").inner_text() == "2.10×"
    assert not errors, errors
    browser.close()
    print("PASS offline desktop, mobile, interactions and exports")
