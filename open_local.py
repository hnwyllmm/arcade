"""Optional Python 3 loopback launcher for browsers that restrict local HTML files."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import shutil
import webbrowser


PAGE = Path(__file__).resolve().with_name("arcade.html")


class Player(BaseHTTPRequestHandler):
    def send_page(self, include_body):
        if self.path not in ("/", "/arcade.html"):
            self.send_error(404)
            return
        with PAGE.open("rb") as page:
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(PAGE.stat().st_size))
            self.end_headers()
            if include_body:
                try:
                    shutil.copyfileobj(page, self.wfile, 256 * 1024)
                except (BrokenPipeError, ConnectionResetError):
                    pass

    def do_GET(self):
        self.send_page(True)

    def do_HEAD(self):
        self.send_page(False)


if __name__ == "__main__":
    if not PAGE.is_file():
        raise SystemExit("Extract arcade.html and open_local.py into the same folder first.")
    with ThreadingHTTPServer(("127.0.0.1", 0), Player) as server:
        url = "http://127.0.0.1:" + str(server.server_port) + "/"
        print("Local arcade:", url, flush=True)
        print("Press Ctrl+C to close.", flush=True)
        webbrowser.open(url)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
