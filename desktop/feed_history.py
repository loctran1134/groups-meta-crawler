"""Store posts once and preserve comment history across partial scans."""

import hashlib
import json

import psycopg
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb

SCHEMA = """
CREATE SCHEMA IF NOT EXISTS groups_app;
CREATE TABLE IF NOT EXISTS groups_app.groups (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    url text NOT NULL UNIQUE,
    name text,
    report jsonb,
    checked_at bigint
);
CREATE TABLE IF NOT EXISTS groups_app.posts (
    id text PRIMARY KEY,
    group_id integer NOT NULL REFERENCES groups_app.groups(id),
    created_at bigint NOT NULL,
    body text,
    permalink text,
    comment_count integer,
    comment_error text
);
CREATE INDEX IF NOT EXISTS posts_created_at_idx ON groups_app.posts (created_at DESC);
CREATE TABLE IF NOT EXISTS groups_app.comments (
    post_id text NOT NULL REFERENCES groups_app.posts(id) ON DELETE CASCADE,
    key text NOT NULL,
    parent_key text,
    author text,
    body text,
    position bigint GENERATED ALWAYS AS IDENTITY,
    unread boolean NOT NULL,
    PRIMARY KEY (post_id, key)
);
CREATE INDEX IF NOT EXISTS unread_comments_idx ON groups_app.comments (post_id) WHERE unread;
"""

POST_FIELDS = """
    p.id AS post_id, p.created_at, p.body AS text, p.permalink, p.comment_count,
    p.comment_error, g.url AS group_url, g.name AS group_name
"""


def comment_rows(comments, parent_key=None):
    for comment in comments:
        identifier = comment.get("comment_id")
        author, body = comment.get("author"), comment.get("text")
        if identifier:
            key = "id:" + identifier
        else:
            source = json.dumps([parent_key, author, body], ensure_ascii=False).encode()
            key = "body:" + hashlib.blake2b(source, digest_size=16).hexdigest()
        yield key, identifier, parent_key, author, body
        yield from comment_rows(comment.get("replies", []), key)


class History:
    def __init__(self, connection_string):
        self.db = psycopg.connect(
            connection_string, autocommit=True, row_factory=dict_row, connect_timeout=5,
            application_name="Groups",
        )
        try:
            if not self.db.execute("SELECT to_regclass('groups_app.comments') AS comments").fetchone()["comments"]:
                with self.db.transaction():
                    self.db.execute("SELECT pg_advisory_xact_lock(96371341)")
                    self.db.execute(SCHEMA)
        except Exception:
            self.db.close()
            raise

    def close(self):
        self.db.close()

    def _posts(self, where, params):
        posts = self.db.execute(f"""
            SELECT {POST_FIELDS} FROM groups_app.posts p
            JOIN groups_app.groups g ON p.group_id = g.id
            WHERE {where} ORDER BY p.created_at DESC, p.id
        """, params).fetchall()
        by_id = {post["post_id"]: post for post in posts}
        threads = {post_id: {} for post_id in by_id}
        for post in posts:
            post.update(comments=[], unread_comment_ids=[])
        if not posts:
            return posts

        comments = self.db.execute("""
            SELECT post_id, key, parent_key, author, body, unread
            FROM groups_app.comments WHERE post_id = ANY(%s)
            ORDER BY post_id, position
        """, (list(by_id),)).fetchall()
        for row in comments:
            threads[row["post_id"]][row["key"]] = {
                "comment_id": row["key"][3:] if row["key"].startswith("id:") else None, "author": row["author"],
                "text": row["body"], "replies": [],
            }
        for row in comments:
            post = by_id[row["post_id"]]
            nodes = threads[row["post_id"]]
            parent = nodes.get(row["parent_key"])
            target = parent["replies"] if parent is not None and row["parent_key"] != row["key"] else post["comments"]
            target.append(nodes[row["key"]])
            if row["unread"]:
                post["unread_comment_ids"].append(row["key"][3:])
        for post in posts:
            post["unread_comment_ids"].sort()
        return posts

    def get_post(self, post_id):
        return next(iter(self._posts("p.id = %s", (post_id,))), None)

    def _group_id(self, url, name):
        self.db.execute("""
            INSERT INTO groups_app.groups AS g (url, name) VALUES (%s, %s)
            ON CONFLICT (url) DO UPDATE SET name = EXCLUDED.name
            WHERE EXCLUDED.name IS NOT NULL AND g.name IS DISTINCT FROM EXCLUDED.name
        """, (url, name))
        return self.db.execute(
            "SELECT id FROM groups_app.groups WHERE url = %s", (url,),
        ).fetchone()["id"]

    def save_post(self, post):
        post_id = post["post_id"]
        with self.db.transaction():
            group_id = self._group_id(post["group_url"], post.get("group_name"))
            inserted = self.db.execute("""
                INSERT INTO groups_app.posts (id, group_id, created_at)
                VALUES (%s, %s, %s) ON CONFLICT (id) DO NOTHING RETURNING id
            """, (post_id, group_id, post["created_at"])).fetchone()
            self.db.execute("SELECT id FROM groups_app.posts WHERE id = %s FOR UPDATE", (post_id,))
            self.db.execute("""
                UPDATE groups_app.posts AS p
                SET body = COALESCE(v.body, p.body), permalink = COALESCE(v.permalink, p.permalink),
                    comment_count = COALESCE(v.comment_count, p.comment_count), comment_error = v.comment_error
                FROM (VALUES (%s::text, %s::text, %s::integer, %s::text))
                    AS v(body, permalink, comment_count, comment_error)
                WHERE p.id = %s
                    AND (p.body, p.permalink, p.comment_count, p.comment_error) IS DISTINCT FROM
                        (COALESCE(v.body, p.body), COALESCE(v.permalink, p.permalink),
                         COALESCE(v.comment_count, p.comment_count), v.comment_error)
            """, (post.get("text"), post.get("permalink"), post.get("comment_count"),
                  post.get("comment_error"), post_id))
            rows = [
                (post_id, key, parent, author, body, inserted is None and identifier is not None)
                for key, identifier, parent, author, body in comment_rows(post["comments"])
            ]
            if rows:
                with self.db.cursor() as cursor:
                    cursor.executemany("""
                        INSERT INTO groups_app.comments AS c
                            (post_id, key, parent_key, author, body, unread)
                        VALUES (%s, %s, %s, %s, %s, %s)
                        ON CONFLICT (post_id, key) DO UPDATE
                        SET parent_key = COALESCE(EXCLUDED.parent_key, c.parent_key),
                            author = COALESCE(EXCLUDED.author, c.author), body = COALESCE(EXCLUDED.body, c.body)
                        WHERE (c.parent_key, c.author, c.body) IS DISTINCT FROM
                            (COALESCE(EXCLUDED.parent_key, c.parent_key), COALESCE(EXCLUDED.author, c.author),
                             COALESCE(EXCLUDED.body, c.body))
                    """, rows)
            return self.get_post(post_id)

    def mark_seen(self, post_id, comment_ids_seen):
        with self.db.transaction():
            self.db.execute("SELECT id FROM groups_app.posts WHERE id = %s FOR UPDATE", (post_id,))
            ids = ["id:" + identifier for identifier in comment_ids_seen]
            self.db.execute("""
                UPDATE groups_app.comments SET unread = false
                WHERE post_id = %s AND key = ANY(%s) AND unread
            """, (post_id, ids))
            rows = self.db.execute("""
                SELECT key FROM groups_app.comments WHERE post_id = %s AND unread
            """, (post_id,))
            return sorted(row["key"][3:] for row in rows)

    def save_group(self, report):
        snapshot = {key: report[key] for key in ("state", "posts", "notes")}
        self.db.execute("""
            INSERT INTO groups_app.groups AS g (url, name, report, checked_at) VALUES (%s, %s, %s, %s)
            ON CONFLICT (url) DO UPDATE
            SET name = COALESCE(EXCLUDED.name, g.name), report = EXCLUDED.report, checked_at = EXCLUDED.checked_at
            WHERE g.checked_at IS NULL OR g.checked_at <= EXCLUDED.checked_at
        """, (report["url"], report.get("name"), Jsonb(snapshot), report["checked_at"]))

    def feed(self, since):
        with self.db.transaction():
            self.db.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY")
            posts = self._posts("p.created_at >= %s", (since,))
            groups = self.db.execute("""
                SELECT url, name, report, checked_at FROM groups_app.groups WHERE report IS NOT NULL ORDER BY url
            """)
            unread = self.db.execute("""
                SELECT post_id, count(*) AS count FROM groups_app.comments WHERE unread GROUP BY post_id
            """)
            return {
                "posts": posts,
                "groups": [
                    {**row["report"], "url": row["url"], "name": row["name"], "checked_at": row["checked_at"]}
                    for row in groups
                ],
                "unread": {row["post_id"]: row["count"] for row in unread},
            }
