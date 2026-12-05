import os
import sys
import threading
from pathlib import Path
from typing import Any, Dict, Optional

from a2wsgi import ASGIMiddleware

BASE_DIR = Path(__file__).resolve().parent
if str(BASE_DIR) not in sys.path:
    sys.path.insert(0, str(BASE_DIR))

os.chdir(BASE_DIR)

from app.core.auto_migrate import run_safe_startup_migration  # noqa: E402
from app.main import app as asgi_app  # noqa: E402

_middleware_lock = threading.Lock()
_middleware_pid: Optional[int] = None
_middleware_instance: Optional[ASGIMiddleware] = None


def _get_middleware() -> ASGIMiddleware:
    """Inisialisasi ASGIMiddleware per worker PID agar thread event-loop hidup setelah fork LiteSpeed/Passenger."""
    global _middleware_pid, _middleware_instance
    current_pid = os.getpid()
    if _middleware_instance is None or _middleware_pid != current_pid:
        with _middleware_lock:
            if _middleware_instance is None or _middleware_pid != current_pid:
                run_safe_startup_migration()
                _middleware_instance = ASGIMiddleware(asgi_app)
                _middleware_pid = current_pid
    return _middleware_instance


def _normalize_environ(environ: Dict[str, Any]) -> Dict[str, Any]:
    """Pastikan request di /niatra/api/* atau /api/* selalu diteruskan ke route FastAPI /api/*."""
    script_name = environ.get("SCRIPT_NAME", "") or ""
    path_info = environ.get("PATH_INFO", "") or ""
    combined = f"{script_name}{path_info}"

    if combined.startswith("/niatra/api"):
        environ["SCRIPT_NAME"] = ""
        environ["PATH_INFO"] = combined[len("/niatra"):] or "/api"
    elif combined.startswith("/niatra/uploads"):
        environ["SCRIPT_NAME"] = ""
        environ["PATH_INFO"] = combined[len("/niatra"):]
    elif script_name == "/api":
        environ["SCRIPT_NAME"] = ""
        environ["PATH_INFO"] = f"/api{path_info}"
    return environ


def application(environ: Dict[str, Any], start_response: Any) -> Any:
    _normalize_environ(environ)
    return _get_middleware()(environ, start_response)
