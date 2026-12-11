from __future__ import annotations

import argparse
import os
import signal
import sys
import time
from dataclasses import dataclass
from typing import Any

import httpx
import psycopg
from psycopg.rows import dict_row

ALLOWED_CATEGORIES = {"religious_hate", "gender_based_hostility", "abusive_language"}
POLICY_VERSION = "sentinel-2026-12-11-v1"
BATCH_SIZE = 500
MAX_ATTEMPTS = 5
RUNNING = True


@dataclass(frozen=True)
class Classification:
    categories: tuple[str, ...]
    confidence: float
    model_version: str
    needs_human_review: bool


class Classifier:
    """Adapter for a privately hosted Persian/English classifier endpoint."""

    def __init__(self) -> None:
        self.url = os.environ["SENTINEL_CLASSIFIER_URL"]
        self.token = os.getenv("SENTINEL_CLASSIFIER_TOKEN", "")
        if not self.url.startswith("https://") and "localhost" not in self.url and "127.0.0.1" not in self.url:
            raise ValueError("SENTINEL_CLASSIFIER_URL must use HTTPS (localhost is allowed).")
        self.client = httpx.Client(timeout=25.0)

    def analyze(self, text: str, language: str, content_type: str) -> Classification:
        headers = {"Authorization": f"Bearer {self.token}"} if self.token else {}
        response = self.client.post(
            self.url,
            json={"text": text, "language": language, "content_type": content_type,
                  "policy_version": POLICY_VERSION},
            headers=headers,
        )
        response.raise_for_status()
        payload: dict[str, Any] = response.json()
        categories: list[str] = []
        scores: list[float] = []
        for item in payload.get("labels", []):
            category = str(item.get("category", ""))
            score = float(item.get("confidence", 0))
            if category in ALLOWED_CATEGORIES and 0 <= score <= 1:
                categories.append(category)
                scores.append(score)
        return Classification(
            categories=tuple(sorted(set(categories))),
            confidence=min(scores, default=0.0),
            model_version=str(payload.get("model_version", "unversioned"))[:120],
            needs_human_review=bool(payload.get("needs_human_review", False)),
        )


def state_for(result: Classification) -> str:
    if result.needs_human_review:
        return "review"
    if not result.categories:
        return "clear"
    threshold = float(os.getenv("SENTINEL_FLAG_THRESHOLD", "0.82"))
    return "flagged" if result.confidence >= threshold else "review"


def enqueue_backfill(conn: psycopg.Connection[Any]) -> int:
    total = 0
    for table, kind in (("community_posts", "post"), ("community_post_comments", "comment")):
        while True:
            with conn.transaction():
                rows = conn.execute(
                    f"""
                    insert into community_private.sentinel_jobs (target_type, target_id)
                    select %s, source.id
                    from public.{table} source
                    where not exists (
                      select 1 from community_private.sentinel_jobs job
                      where job.target_type=%s and job.target_id=source.id
                    )
                    order by source.created_at, source.id
                    limit %s
                    on conflict (target_type, target_id) do nothing
                    returning id
                    """,
                    (kind, kind, BATCH_SIZE),
                ).fetchall()
            count = len(rows)
            total += count
            if count == 0:
                break
            print(f"Backfill queued {count} {kind} items (total {total}).", flush=True)
    return total


def claim_job(conn: psycopg.Connection[Any]) -> dict[str, Any] | None:
    with conn.transaction():
        conn.execute(
            """update community_private.sentinel_jobs
               set status='queued', locked_at=null, available_at=now(), updated_at=now()
               where status='processing' and locked_at < now() - interval '5 minutes'"""
        )
        row = conn.execute(
            """
            with candidate as (
              select id from community_private.sentinel_jobs
              where status='queued' and available_at<=now()
              order by id for update skip locked limit 1
            )
            update community_private.sentinel_jobs job
            set status='processing', attempts=attempts+1, locked_at=now(), updated_at=now()
            from candidate where job.id=candidate.id
            returning job.id, job.target_type, job.target_id, job.attempts
            """
        ).fetchone()
        return dict(row) if row else None


def load_content(conn: psycopg.Connection[Any], job: dict[str, Any]) -> tuple[str, str] | None:
    if job["target_type"] == "post":
        row = conn.execute(
            "select body, language from public.community_posts where id=%s",
            (job["target_id"],),
        ).fetchone()
    else:
        row = conn.execute(
            """select c.body, coalesce(p.language,'fa') as language
               from public.community_post_comments c
               join public.community_posts p on p.id=c.post_id where c.id=%s""",
            (job["target_id"],),
        ).fetchone()
    return (row["body"], row["language"]) if row else None


def save_result(conn: psycopg.Connection[Any], job: dict[str, Any], result: Classification) -> None:
    table = "community_posts" if job["target_type"] == "post" else "community_post_comments"
    with conn.transaction():
        conn.execute(
            f"""update public.{table}
                set sentinel_status=%s, sentinel_categories=%s, sentinel_confidence=%s,
                    sentinel_checked_at=now(), sentinel_model_version=%s where id=%s""",
            (state_for(result), list(result.categories), result.confidence,
             result.model_version, job["target_id"]),
        )
        conn.execute(
            """update community_private.sentinel_jobs
               set status='completed', locked_at=null, last_error=null, updated_at=now()
               where id=%s""",
            (job["id"],),
        )


def retry_job(conn: psycopg.Connection[Any], job: dict[str, Any], error: Exception) -> None:
    attempts = int(job["attempts"])
    terminal = attempts >= MAX_ATTEMPTS
    delay = min(900, 15 * (2 ** max(0, attempts - 1)))
    message = f"{type(error).__name__}: {error}"[:1000]
    with conn.transaction():
        if terminal:
            table = "community_posts" if job["target_type"] == "post" else "community_post_comments"
            conn.execute(f"update public.{table} set sentinel_status='review' where id=%s",
                         (job["target_id"],))
        conn.execute(
            """update community_private.sentinel_jobs
               set status=%s, available_at=now()+(%s * interval '1 second'),
                   locked_at=null, last_error=%s, updated_at=now() where id=%s""",
            ("failed" if terminal else "queued", delay, message, job["id"]),
        )


def process_one(conn: psycopg.Connection[Any], classifier: Classifier) -> bool:
    job = claim_job(conn)
    if not job:
        return False
    try:
        content = load_content(conn, job)
        if content is None:
            with conn.transaction():
                conn.execute(
                    "update community_private.sentinel_jobs set status='completed',updated_at=now() where id=%s",
                    (job["id"],),
                )
            return True
        body, language = content
        result = classifier.analyze(body, language, job["target_type"])
        save_result(conn, job, result)
        print(f"Sentinel checked {job['target_type']} {job['target_id']}: "
              f"{state_for(result)} {','.join(result.categories)}", flush=True)
    except Exception as error:
        retry_job(conn, job, error)
        print(f"Sentinel job {job['id']} failed: {error}", file=sys.stderr, flush=True)
    return True


def stop_worker(_signum: int, _frame: Any) -> None:
    global RUNNING
    RUNNING = False


def main() -> int:
    parser = argparse.ArgumentParser(description="LangBlue Sentinel background content-label worker")
    parser.add_argument("--backfill", action="store_true",
                        help="enqueue existing posts and comments in bounded batches")
    parser.add_argument("--once", action="store_true", help="process at most one queued item and exit")
    args = parser.parse_args()
    database_url = os.getenv("DATABASE_URL")
    if not database_url:
        print("DATABASE_URL is required (private server-side connection string).", file=sys.stderr)
        return 2
    if not os.getenv("SENTINEL_CLASSIFIER_URL"):
        print("SENTINEL_CLASSIFIER_URL is required; no content is processed without a classifier.",
              file=sys.stderr)
        return 2
    signal.signal(signal.SIGTERM, stop_worker)
    signal.signal(signal.SIGINT, stop_worker)
    classifier = Classifier()
    with psycopg.connect(database_url, row_factory=dict_row) as conn:
        if args.backfill:
            enqueue_backfill(conn)
        if args.once:
            process_one(conn, classifier)
            return 0
        while RUNNING:
            if not process_one(conn, classifier):
                time.sleep(2)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
