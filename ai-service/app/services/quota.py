"""One provider request budget for all workers sharing the service's data directory."""
import sqlite3
import time
from contextlib import closing
from math import ceil

from app.config import Settings


class QuotaExceeded(Exception):
    def __init__(self, retry_after: int):
        super().__init__("AI request limit reached")
        self.retry_after = retry_after


def reserve_request(config: Settings, *, now: float | None = None) -> None:
    config.openai_quota_dir.mkdir(parents=True, exist_ok=True)
    path = config.openai_quota_dir / "requests.sqlite3"
    with closing(sqlite3.connect(path, timeout=1)) as db, db:
        # Hold the write lock across both checks and commit before calling OpenAI.
        db.execute("BEGIN IMMEDIATE")
        now = time.time() if now is None else now
        midnight = now - now % 86400
        db.execute("CREATE TABLE IF NOT EXISTS requests (at REAL NOT NULL)")
        # Keep the last minute of yesterday until it leaves the rolling window.
        db.execute("DELETE FROM requests WHERE at < ? AND at <= ?", (midnight, now - 60))
        daily = db.execute("SELECT count(*) FROM requests WHERE at >= ?", (midnight,)).fetchone()[0]
        oldest = db.execute(
            "SELECT at FROM requests WHERE at > ? ORDER BY at DESC LIMIT 1 OFFSET ?",
            (now - 60, config.openai_requests_per_minute - 1),
        ).fetchone()
        resume = midnight + 86400 if daily >= config.openai_requests_per_day else now
        if oldest:
            resume = max(resume, oldest[0] + 60)
        if resume > now:
            raise QuotaExceeded(ceil(resume - now))
        db.execute("INSERT INTO requests VALUES (?)", (now,))
