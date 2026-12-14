"""Exercise the actual HTTP handlers, SQLite and Node verifier without a live socket."""
import io
import json
import sqlite3
import tempfile
import unittest
from contextlib import closing
from pathlib import Path
from unittest.mock import patch

import server


class Request:
    def __init__(self, path, body):
        method = "POST" if body is not None else "GET"
        data = b"" if body is None else json.dumps(body).encode()
        self.input = io.BytesIO(
            f"{method} {path} HTTP/1.0\r\nContent-Length: {len(data)}\r\n\r\n".encode() + data
        )
        self.output = io.BytesIO()

    def makefile(self, *args):
        return self.input

    def sendall(self, data):
        self.output.write(data)


class Scores(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        data = Path(directory.name)
        self.daily = json.loads(Path(__file__).with_name("daily.json").read_text())
        self.daily.update(name="Mira", player="a"*32)
        self.classic = dict(day="", score=210, cols=9, moves=[[0,0,21138]]*8, player="b"*32, name="Leo")
        for key, value in [("DATA_DIR",data),("DB_PATH",data/"test.sqlite3"),("today",lambda: self.daily["day"])]:
            change = patch.object(server, key, value)
            change.start()
            self.addCleanup(change.stop)
        server.init_db()

    def request(self, path="/api/highscores", body=None, expected=200):
        request = Request(path,body)
        with patch.object(server.BuggleHandler,"log_message"):
            server.BuggleHandler(request, ("127.0.0.1",0), None)
        header, data = request.output.getvalue().split(b"\r\n\r\n",1)
        self.assertEqual(int(header.split()[1]),expected, data)
        return json.loads(data) if "application/json" in header.decode() else data

    def test_offline_app_shell_and_install_icons_are_public(self):
        manifest = json.loads(self.request("/manifest.webmanifest"))
        self.assertEqual(manifest["display"], "standalone")
        for icon in manifest["icons"]:
            data = self.request("/" + icon["src"])
            self.assertTrue(data.startswith(b"\x89PNG"))
            width = int.from_bytes(data[16:20], "big")
            height = int.from_bytes(data[20:24], "big")
            self.assertEqual(icon["sizes"], f"{width}x{height}")
        self.assertIn(b"cache.addAll", self.request("/sw.js"))
        self.assertIn(b"BubbleProfile", self.request("/profile.js"))
        self.assertIn(b"manifest.webmanifest", self.request("/?profile"))

    def test_old_scores_only_appear_in_archive(self):
        with closing(sqlite3.connect(server.DB_PATH)) as db, db:
            db.execute("INSERT INTO highscores (name,score,level,clears,shots) VALUES ('Old',999999,9,8,90)")
        server.init_db()
        self.assertEqual(self.request()["scores"],[])
        self.assertEqual(self.request("/api/highscores?mode=archive")["scores"][0]["name"],"Old")
        self.request("/data/test.sqlite3", expected=404)
        self.request("/verify.js", expected=404)

    def test_daily_results_are_replayed_and_deduplicated(self):
        result = self.request(body=self.daily,expected=201)
        self.assertTrue(result["improved"])
        self.assertEqual(result["rank"],1)
        self.assertEqual(result["accuracy"],93)
        self.assertFalse(self.request(body=self.daily,expected=201)["improved"])
        scores = self.request("/api/highscores?mode=daily")["scores"]
        self.assertEqual(len(scores),1)
        self.assertNotIn("player",scores[0])
        self.assertEqual(self.request()["scores"],[])
        with patch.object(server,"today",lambda:"2026-12-15"):
            self.assertEqual(self.request("/api/daily")["day"],"2026-12-15")
            self.assertEqual(self.request("/api/highscores?mode=daily")["scores"],[])
            self.request(body=self.daily,expected=409)

    def test_classic_ignores_claimed_metadata(self):
        self.request(body=dict(self.classic,level=77,shots=42),expected=201)
        row = self.request()["scores"][0]
        self.assertEqual((row["score"],row["level"],row["shots"]),(210,1,8))

    def test_classic_replays_level_transitions_and_keeps_each_best(self):
        first_level = [
            (-9706, 0), (-7353, 1), (-1765, 0), (-9412, 0), (-9706, 0),
            (-7647, 1), (-9412, 1), (-10000, 0), (-9706, 0), (-9706, 0),
        ]
        moves = [[aim, swap, 21138] for aim, swap in first_level] + self.classic["moves"]
        self.request(body=self.classic, expected=201)
        higher = self.request(body=dict(self.classic, score=14121, moves=moves), expected=201)
        self.assertEqual((higher["level"], higher["clears"], higher["shots"]), (2, 1, 18))
        self.assertTrue(higher["improved"])
        lower = self.request(body=self.classic, expected=201)
        self.assertFalse(lower["improved"])
        self.assertEqual(lower["best"], 14121)
        second = self.request(body=dict(self.classic, player="d"*32), expected=201)
        self.assertEqual(second["rank"], 2)
        self.assertEqual([row["score"] for row in self.request()["scores"]], [14121, 210])

    def test_only_complete_matching_replays_rank(self):
        self.request(body={"name":"Test","score":100000},expected=400)
        for payload in [
            dict(self.daily,score=12345678),
            dict(self.daily,moves=self.daily["moves"][:-1]),
            dict(self.classic,moves=self.classic["moves"]+[[0,0,21138]]),
            dict(self.classic,cols=8),
        ]:
            self.request(body=payload,expected=422)
        self.assertEqual(self.request()["scores"],[])
        self.assertEqual(self.request("/api/highscores?mode=daily")["scores"],[])
