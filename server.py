#!/usr/bin/env python3
import json
import os
import sqlite3
from http import HTTPStatus
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlparse


ROOT = Path(__file__).resolve().parent
DATA_DIR = ROOT / "data"
DB_PATH = DATA_DIR / "highscores.sqlite3"

CONTENT_TYPES = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".png": "image/png",
    ".webp": "image/webp",
    ".ttf": "font/ttf",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".svg": "image/svg+xml",
}


def init_db():
    DATA_DIR.mkdir(exist_ok=True)
    with sqlite3.connect(DB_PATH) as db:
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


def clamp_int(value, minimum, maximum, fallback):
    try:
        number = int(value)
    except (TypeError, ValueError):
        return fallback
    return max(minimum, min(maximum, number))


def clean_name(value):
    text = "".join(char for char in str(value or "") if char.isalnum() or char in " _-")
    return text.strip()[:16] or "Anonymous"


class BuggleHandler(BaseHTTPRequestHandler):
    server_version = "BuggleShooter/1.0"

    def do_GET(self):
        parsed = urlparse(self.path)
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
        with sqlite3.connect(DB_PATH) as db:
            db.row_factory = sqlite3.Row
            rows = db.execute(
                """
                SELECT name, score, level, clears, shots, created_at
                FROM highscores
                ORDER BY score DESC, level DESC, clears DESC, shots ASC, created_at ASC
                LIMIT ?
                """,
                (limit,),
            ).fetchall()
        self.send_json({"scores": [dict(row) for row in rows]})

    def handle_score_save(self):
        length = clamp_int(self.headers.get("Content-Length"), 0, 4096, 0)
        if length <= 0:
            self.send_json({"error": "Missing JSON body"}, HTTPStatus.BAD_REQUEST)
            return

        try:
            payload = json.loads(self.rfile.read(length).decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            self.send_json({"error": "Invalid JSON"}, HTTPStatus.BAD_REQUEST)
            return

        name = clean_name(payload.get("name"))
        score = clamp_int(payload.get("score"), 0, 999_999_999, 0)
        level = clamp_int(payload.get("level"), 1, 999, 1)
        clears = clamp_int(payload.get("clears"), 0, 999, 0)
        shots = clamp_int(payload.get("shots"), 0, 99_999, 0)

        if score <= 0:
            self.send_json({"error": "Score must be positive"}, HTTPStatus.BAD_REQUEST)
            return

        with sqlite3.connect(DB_PATH) as db:
            cursor = db.execute(
                """
                INSERT INTO highscores (name, score, level, clears, shots)
                VALUES (?, ?, ?, ?, ?)
                """,
                (name, score, level, clears, shots),
            )
            score_id = cursor.lastrowid

        self.send_json(
            {
                "id": score_id,
                "name": name,
                "score": score,
                "level": level,
                "clears": clears,
                "shots": shots,
            },
            HTTPStatus.CREATED,
        )

    def handle_static(self, request_path, write_body=True):
        relative = unquote(request_path).lstrip("/") or "index.html"
        target = (ROOT / relative).resolve()

        if ROOT not in target.parents and target != ROOT:
            self.send_error(HTTPStatus.NOT_FOUND)
            return
        if target.is_dir():
            target = target / "index.html"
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
    print(f"Buggle Shooter running at http://{host}:{port}")
    print(f"SQLite highscores: {DB_PATH}")
    server.serve_forever()


if __name__ == "__main__":
    main()
