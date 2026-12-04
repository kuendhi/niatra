import os
import sys
from pathlib import Path

from a2wsgi import ASGIMiddleware

BASE_DIR = Path(__file__).resolve().parent
if str(BASE_DIR) not in sys.path:
    sys.path.insert(0, str(BASE_DIR))

os.chdir(BASE_DIR)

from app.main import app as asgi_app  # noqa: E402

application = ASGIMiddleware(asgi_app)
