"""Serve a disposable Radicale account on an OS-assigned loopback port."""

import logging
from pathlib import Path
from wsgiref.simple_server import WSGIRequestHandler, make_server

from radicale import config
from radicale.app import Application


class Handler(WSGIRequestHandler):
    def log_request(self, code="-", size="-"):
        pass


root = Path.cwd()
if not root.name.startswith("fridgedoor-radicale-") or any(root.iterdir()):
    raise SystemExit("Start the Radicale fixture through Playwright in a fresh directory")

(root / "users").write_text("fixture:disposable\n")
(root / "config").write_text(f"""
[auth]
type = htpasswd
htpasswd_filename = {root / 'users'}
htpasswd_encryption = plain
[rights]
type = owner_only
[storage]
filesystem_folder = {root / 'collections'}
""")
logging.basicConfig(level=logging.ERROR)
app = Application(config.load([(str(root / "config"), False)]))
with make_server("127.0.0.1", 0, app, handler_class=Handler) as server:
    print(server.server_port, flush=True)
    server.serve_forever()
