"""Build the standalone player from the EmulatorJS 4.2.3 assets in this checkout."""
from base64 import b64encode
from html import escape
from io import BytesIO
import json
from pathlib import Path
import re
import sys
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo


ROOT = Path(__file__).resolve().parent
ASSETS = ROOT / "assets"
LICENSES = ROOT / "licenses"


def read_asset(path):
    data = path.read_bytes()
    if data.startswith(b"version https://git-lfs.github.com/spec/v1"):
        raise SystemExit(f"{path.name} is a Git LFS pointer. Run git lfs pull and build again.")
    return data


def script(path):
    code = read_asset(path).decode("utf-8")
    return re.sub(r"</script", r"<\\/script", code, flags=re.I)


def license_block(path):
    try:
        original = path.read_text(encoding="utf-8")
    except UnicodeDecodeError:
        original = path.read_text(encoding="latin-1")
    return "<details><summary>" + escape(path.stem) + "</summary><pre>" + escape(original) + "</pre></details>"


def core_assets(core):
    wasm = b64encode(read_asset(ASSETS / (core + ".wasm.gz"))).decode("ascii")
    glue = script(ASSETS / (core + ".js"))
    return (
        f'<script type="application/octet-stream" id="{core}-wasm">{wasm}</script>\n'
        f'<script type="text/plain" id="{core}-glue">{glue}</script>'
    )


def build(output):
    cores = json.loads((ROOT / "cores.json").read_text(encoding="utf-8"))
    extensions = dict.fromkeys(ext for core in cores.values() for ext in core["formats"])
    licenses = sorted(LICENSES.glob("*.txt"))
    values = {
        "STYLES": (ROOT / "styles.css").read_text(encoding="utf-8"),
        "ART": "data:image/png;base64," + b64encode(read_asset(ASSETS / "standby.png")).decode("ascii"),
        "LICENSES": "\n".join(license_block(path) for path in licenses),
        "ACCEPT": ",".join("." + ext for ext in extensions),
        "CORE_CATALOG": json.dumps(cores, ensure_ascii=False),
        "CORE_ASSETS": "\n".join(core_assets(core) for core in cores),
        "CORE_LINKS": " ".join(
            f'<a href="{escape(core["source"])}" target="_blank" rel="noopener noreferrer">{escape(core["name"])} ↗</a>'
            for core in cores.values()
        ),
        "ENGINE": script(ROOT / "engine.js"),
        "GAMEPAD_READER": script(ROOT / "vendor" / "emulatorjs" / "gamepad.js"),
        "GAMEPAD_INPUT": script(ROOT / "gamepad-input.js"),
        "APP": script(ROOT / "app.js"),
    }
    template = (ROOT / "index.template.html").read_text(encoding="utf-8")
    page = re.sub(r"__([A-Z_]+)__", lambda m: values[m[1]], template).encode("utf-8")
    members = {"arcade.html": page, "open_local.py": (ROOT / "open_local.py").read_bytes()}
    members.update(("licenses/" + path.name, path.read_bytes()) for path in licenses)
    # Identical inputs should not create a new LFS object just because the build date changed.
    buffer = BytesIO()
    with ZipFile(buffer, "w") as archive:
        for name, data in members.items():
            entry = ZipInfo(name)
            entry.create_system = 3
            entry.external_attr = 0o100644 << 16
            archive.writestr(entry, data, compress_type=ZIP_DEFLATED, compresslevel=6)
    (ROOT / "arcade.html").write_bytes(page)
    output.write_bytes(buffer.getvalue())
    print(output, output.stat().st_size, "bytes")


if __name__ == "__main__":
    build(Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "local-arcade.zip")
