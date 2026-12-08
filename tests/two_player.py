"""Run a two-controller NES cartridge in the offline bundle. Requires Playwright and Pillow."""
from io import BytesIO
from pathlib import Path
import shutil
import struct
import time
from zipfile import ZipFile

from PIL import Image
from playwright.sync_api import expect, sync_playwright


def controller_cartridge():
    """Original mapper-0 ROM. Each frame, both ports' A bits select a backdrop color."""
    code = bytearray.fromhex("78 d8 a2 ff 9a e8 8e 00 20 8e 01 20")  # Disable NMI and rendering.
    wait_vblank = bytes.fromhex("2c 02 20 10 fb")
    code.extend(wait_vblank * 2)
    frame = 0x8000 + len(code)
    code.extend(wait_vblank)
    code.extend(bytes.fromhex("a9 01 8d 16 40 a9 00 8d 16 40"))  # Latch both controllers.
    code.extend(bytes.fromhex("ad 16 40 29 01 0a 85 00"))  # ($4016 & 1) << 1
    code.extend(bytes.fromhex("ad 17 40 29 01 05 00 aa"))  # Combine with $4017 & 1.
    code.extend(bytes.fromhex("bd 00 81 aa a9 3f 8d 06 20 a9 00 8d 06 20 8e 07 20"))
    code.extend(bytes.fromhex("a9 00 8d 06 20 8d 06 20 4c") + struct.pack("<H", frame))
    prg = bytearray(16384)
    prg[:len(code)] = code
    prg[0x100:0x104] = bytes([0x16, 0x2a, 0x12, 0x30])  # idle, 2P, 1P, both
    struct.pack_into("<HHH", prg, 0x3ffa, 0x8000, 0x8000, 0x8000)
    return b"NES\x1a" + bytes([1, 1]) + bytes(10) + prg + bytes(8192)


def expect_color(canvas, color):
    deadline = time.monotonic() + 6
    while time.monotonic() < deadline:
        picture = Image.open(BytesIO(canvas.screenshot())).convert("RGB")
        r, g, b = picture.getpixel((picture.width // 2, picture.height // 2))
        if {"red": r > max(g, b) + 80, "green": g > max(r, b) + 80,
            "blue": b > max(r, g) + 80, "white": min(r, g, b) > 210}[color]:
            return
    raise AssertionError(f"Expected a {color} frame, saw {(r, g, b)}")


def main():
    root = Path(__file__).resolve().parents[1]
    with ZipFile(root / "local-arcade.zip") as bundle:
        html = bundle.read("arcade.html")
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=shutil.which("chromium"),
                                     args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
        context = browser.new_context(offline=True)
        url = "http://localhost/arcade.html"
        context.route(url, lambda route: route.fulfill(body=html, content_type="text/html; charset=utf-8"))
        context.add_init_script("""if (window === top) {
          window.makePad = index => ({ index, id: "Twin Pad", mapping: "standard", connected: true,
            axes: [0,0,0,0], buttons: Array.from({length:17}, () => ({pressed:false})) });
          window.pads = [null, makePad(1), null, makePad(3)];
          Object.defineProperty(navigator, "getGamepads", {value: () => pads});
        }""")
        page = context.new_page()
        page.goto(url)
        expect(page.locator("#gamepad-status-2")).to_contain_text("2P 手柄 · Twin Pad")
        page.locator("#rom-file").set_input_files({
            "name": "two-players.nes", "mimeType": "application/octet-stream", "buffer": controller_cartridge()
        })
        page.locator("#launch").click()
        expect(page.locator("#status")).to_have_attribute("data-state", "playing", timeout=30000)
        canvas = page.frame_locator("#screen iframe").locator("canvas")
        expect_color(canvas, "red")
        page.evaluate("pads[3].buttons[0].pressed = true")
        expect_color(canvas, "green")
        page.evaluate("pads[1].buttons[0].pressed = true")
        expect_color(canvas, "white")
        page.evaluate("pads[1] = null")
        expect_color(canvas, "green")
        expect(page.locator("#gamepad-status-2")).to_have_attribute("data-state", "connected")
        page.evaluate("pads[1] = makePad(1)")
        expect(page.locator("#gamepad-status")).to_have_attribute("data-state", "connected")
        page.evaluate("pads[1].buttons[0].pressed = true; pads[3].buttons[0].pressed = false")
        expect_color(canvas, "blue")
        page.evaluate("pads[1].buttons[0].pressed = false")
        expect_color(canvas, "red")
        browser.close()
    print("Both NES controller ports reached the game independently, including after unplug and reconnect.")


if __name__ == "__main__":
    main()
