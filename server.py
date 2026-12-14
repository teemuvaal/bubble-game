#!/usr/bin/env python3
import hashlib
import json
import os
import re
import sqlite3
import subprocess
import threading
from contextlib import closing
from datetime import datetime, timezone
from http import HTTPStatus
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlparse


ROOT = Path(__file__).resolve().parent
DATA_DIR = ROOT / "data"
DB_PATH = DATA_DIR / "highscores.sqlite3"

PUBLIC_FILES = {ROOT / f for f in (
    "index.html", "styles.css", "engine.js", "records.js", "profile.js", "game.js",
    "manifest.webmanifest", "sw.js"
)}
REPLAY_SLOTS = threading.BoundedSemaphore(2)

CONTENT_TYPES = {
    ".webmanifest": "application/manifest+json",
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".png": "image/png",
    ".webp": "image/webp",
    ".ttf": "font/ttf",
    ".txt": "text/plain; charset=utf-8",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".svg": "image/svg+xml",
}


def init_db():
    DATA_DIR.mkdir(exist_ok=True)
    with closing(sqlite3.connect(DB_PATH)) as db, db:
        db.execute(
            """
            CREATE TABLE IF NOT EXISTS highscores (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                score INTEGER NOT NULL,
                level INTEGER NOT NULL,
                clears INTEGER NOT NULL,
                shots INTEGER NOT NULL,
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            )
            """
        )
        db.execute(
            """
            CREATE INDEX IF NOT EXISTS highscores_rank_idx
            ON highscores (score DESC, level DESC, clears DESC, shots ASC, created_at ASC)
            """
        )

        # Old results have no inputs to verify. Keep them intact for the archive.
        db.executescript("""
            CREATE TABLE IF NOT EXISTS verified_scores (
                day TEXT NOT NULL,
                player TEXT NOT NULL,
                name TEXT NOT NULL,
                score INTEGER NOT NULL,
                level INTEGER NOT NULL,
                clears INTEGER NOT NULL,
                shots INTEGER NOT NULL,
                accuracy INTEGER NOT NULL,
                streak INTEGER NOT NULL,
                stars INTEGER NOT NULL,
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                PRIMARY KEY (day, player)
            );
            CREATE INDEX IF NOT EXISTS verified_rank_idx
            ON verified_scores (day, score DESC, level DESC, shots ASC, created_at ASC);
        """)


def today():
    return datetime.now(timezone.utc).date().isoformat()


def verify(payload):
    replay = {k: payload.get(k) for k in ("day", "cols", "moves")}
    if not REPLAY_SLOTS.acquire(blocking=False):
        raise RuntimeError("Busy")
    try:
        result = subprocess.run(
            ["node", str(ROOT / "verify.js")], input=json.dumps(replay),
            text=True, capture_output=True, timeout=5, check=True
        )
        return json.loads(result.stdout)
    finally:
        REPLAY_SLOTS.release()


def save_best(day, player, name, result):
    with closing(sqlite3.connect(DB_PATH)) as db, db:
        cursor = db.execute(
            """
            INSERT INTO verified_scores (day, player, name, score, level, clears, shots, accuracy, streak, stars)
            VALUES (:day, :player, :name, :score, :level, :clears, :shots, :accuracy, :bestStreak, :stars)
            ON CONFLICT(day, player) DO UPDATE SET
                name=excluded.name, score=excluded.score, level=excluded.level, clears=excluded.clears,
                shots=excluded.shots, accuracy=excluded.accuracy, streak=excluded.streak,
                stars=excluded.stars, created_at=CURRENT_TIMESTAMP
            WHERE (excluded.score, excluded.level, -excluded.shots) >
                  (verified_scores.score, verified_scores.level, -verified_scores.shots)
            """,
            dict(result, day=day, player=player, name=name),
        )
        best, level, shots = db.execute(
            "SELECT score, level, shots FROM verified_scores WHERE day=? AND player=?", (day, player)
        ).fetchone()
        rank = db.execute(
            "SELECT 1+count(*) FROM verified_scores WHERE day=? AND (score,level,-shots) > (?,?,?)",
            (day, best, level, -shots)
        ).fetchone()[0]
        return dict(result, name=name, improved=cursor.rowcount > 0, best=best, rank=rank)


def clamp_int(value, minimum, maximum, fallback):
    try:
        number = int(value)
    except (TypeError, ValueError, OverflowError):
        return fallback
    return max(minimum, min(maximum, number))


def clean_name(value):
    text = "".join(char for char in str(value or "") if char.isalnum() or char in " _-")
    return text.strip()[:16] or "Anonymous"


class BuggleHandler(BaseHTTPRequestHandler):
    server_version = "BuggleShooter/1.0"

    def do_GET(self):
        parsed = urlparse(self.path)
        if parsed.path == "/api/daily":
            self.send_json({"day": today()})
            return
        if parsed.path == "/api/highscores":
            self.handle_highscores(parsed.query)
            return
        self.handle_static(parsed.path)

    def do_HEAD(self):
        parsed = urlparse(self.path)
        self.handle_static(parsed.path, write_body=False)

    def do_POST(self):
        parsed = urlparse(self.path)
        if parsed.path == "/api/highscores":
            self.handle_score_save()
            return
        self.send_error(HTTPStatus.NOT_FOUND)

    def handle_highscores(self, query):
        params = parse_qs(query)
        limit = clamp_int(params.get("limit", [10])[0], 1, 25, 10)
        mode = params.get("mode", ["classic"])[0]
        if mode not in ("daily", "classic", "archive"):
            return self.send_json({"error": "Unknown leaderboard"}, 400)
        day = today() if mode == "daily" else ""
        with closing(sqlite3.connect(DB_PATH)) as db, db:
            db.row_factory = sqlite3.Row
            if mode == "archive":
                rows = db.execute(
                    """SELECT name, score, level, clears, shots, created_at FROM highscores
                       ORDER BY score DESC, level DESC, clears DESC, shots ASC, created_at ASC LIMIT ?""",
                    (limit,),
                ).fetchall()
            else:
                rows = db.execute(
                    """SELECT name, score, level, clears, shots, accuracy, streak, stars, created_at,
                              rank() OVER (ORDER BY score DESC, level DESC, shots ASC) AS rank
                       FROM verified_scores WHERE day=?
                       ORDER BY score DESC, level DESC, shots ASC, created_at ASC LIMIT ?""",
                    (day, limit),
                ).fetchall()
        self.send_json({"day": day, "scores": [dict(row) for row in rows]})

    def handle_score_save(self):
        length = clamp_int(self.headers.get("Content-Length"), 0, 131073, 0)
        if not 0 < length <= 131072:
            return self.send_json({"error": "Invalid replay size"}, 400)
        try:
            payload = json.loads(self.rfile.read(length).decode("utf-8"))
        except (ValueError, RecursionError):
            return self.send_json({"error": "Invalid replay"}, 400)
        if not isinstance(payload, dict) or not isinstance(payload.get("player"), str) or not re.fullmatch("[0-9a-f]{32}", payload["player"]):
            return self.send_json({"error": "Missing player ID"}, 400)
        day = payload.get("day")
        if day not in ("", today()):
            return self.send_json({"error": "Daily challenge expired. Start today’s puzzle."}, 409)
        if not isinstance(payload.get("moves"), list) or not 1 <= len(payload["moves"]) <= 5000:
            return self.send_json({"error": "Invalid move list"}, 400)
        try:
            result = verify(payload)
        except (OSError, RuntimeError, subprocess.SubprocessError, ValueError, RecursionError):
            return self.send_json({"error": "Verification unavailable. Try again."}, 503)
        if not result or result["score"] != payload.get("score"):
            return self.send_json({"error": "Replay did not match a finished game."}, 422)
        name = clean_name(payload.get("name"))
        player = hashlib.sha256(payload["player"].encode()).hexdigest()
        self.send_json(save_best(day, player, name, result), HTTPStatus.CREATED)

    def handle_static(self, request_path, write_body=True):
        relative = unquote(request_path).lstrip("/") or "index.html"
        target = (ROOT / relative).resolve()

        asset = target.parent == ROOT / "assets" and target.suffix in CONTENT_TYPES
        if target not in PUBLIC_FILES and not asset:
            self.send_error(HTTPStatus.NOT_FOUND)
            return
        if not target.exists() or not target.is_file():
            self.send_error(HTTPStatus.NOT_FOUND)
            return

        body = target.read_bytes()
        content_type = CONTENT_TYPES.get(target.suffix.lower(), "application/octet-stream")
        self.send_response(HTTPStatus.OK)
        self.send_header("Content-Type", content_type)
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        if write_body:
            self.wfile.write(body)

    def send_json(self, payload, status=HTTPStatus.OK):
        body = json.dumps(payload, separators=(",", ":")).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, format, *args):
        print(f"{self.address_string()} - {format % args}")


def main():
    init_db()
    host = os.environ.get("HOST", "127.0.0.1")
    port = int(os.environ.get("PORT", "8000"))
    server = ThreadingHTTPServer((host, port), BuggleHandler)
    print(f"Bubble Popper running at http://{host}:{port}")
    print(f"SQLite highscores: {DB_PATH}")
    server.serve_forever()


if __name__ == "__main__":
    main()
