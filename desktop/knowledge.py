"""Index document passages and retrieve the best matches from PostgreSQL."""

import hashlib
import re
import unicodedata

SCHEMA = """
CREATE TABLE IF NOT EXISTS groups_app.knowledge_documents (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    title text NOT NULL,
    digest text NOT NULL UNIQUE,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS groups_app.knowledge_chunks (
    document_id bigint NOT NULL REFERENCES groups_app.knowledge_documents(id) ON DELETE CASCADE,
    position integer NOT NULL,
    body text NOT NULL,
    terms tsvector NOT NULL,
    PRIMARY KEY (document_id, position)
);
CREATE INDEX IF NOT EXISTS knowledge_chunks_lookup ON groups_app.knowledge_chunks USING gin (terms);
"""
STOP_WORDS = set("ban cho minh toi em anh chi co la va thi duoc ve nhu the nao voi khong nha cua mot nhung".split())
MAX_DOCUMENT = 1_000_000


def normalize(text):
    value = unicodedata.normalize("NFKD", text.lower()).replace("đ", "d")
    return "".join(char for char in value if not unicodedata.combining(char))


def passages(text, limit=850, overlap=100):
    start = 0
    while start < len(text):
        end = min(start + limit, len(text))
        if end < len(text):
            boundary = max(text.rfind("\n", start + limit // 2, end),
                           text.rfind(". ", start + limit // 2, end),
                           text.rfind(" ", start + limit // 2, end))
            if boundary > start:
                end = boundary + 1
        yield text[start:end].strip()
        if end == len(text):
            break
        start = end - overlap


class Knowledge:
    def __init__(self, db):
        self.db = db
        if not db.execute("SELECT to_regclass('groups_app.knowledge_chunks') AS chunks").fetchone()["chunks"]:
            with db.transaction():
                db.execute("SELECT pg_advisory_xact_lock(96371342)")
                db.execute(SCHEMA)

    def documents(self):
        return self.db.execute("""
            SELECT title, count(c.position) AS chunks
            FROM groups_app.knowledge_documents d
            JOIN groups_app.knowledge_chunks c ON c.document_id = d.id
            GROUP BY d.id ORDER BY d.created_at DESC, d.id DESC
        """).fetchall()

    def import_text(self, title, text):
        title = (title or "").replace("\x00", "").strip()[:180]
        text = (text or "").replace("\x00", "").strip()
        if not title or not text or len(text) > MAX_DOCUMENT:
            raise ValueError("Cần tài liệu văn bản hợp lệ, tối đa 1 triệu ký tự.")
        digest = hashlib.sha256(text.encode("utf-8")).hexdigest()
        chunks = [chunk for chunk in passages(text) if chunk]
        with self.db.transaction():
            doc = self.db.execute("""
                INSERT INTO groups_app.knowledge_documents (title, digest) VALUES (%s, %s)
                ON CONFLICT (digest) DO NOTHING RETURNING id
            """, (title, digest)).fetchone()
            if doc is None:
                return False
            rows = [(doc["id"], i, chunk, normalize(chunk)) for i, chunk in enumerate(chunks, 1)]
            with self.db.cursor() as cursor:
                cursor.executemany("""
                    INSERT INTO groups_app.knowledge_chunks (document_id, position, body, terms)
                    VALUES (%s, %s, %s, to_tsvector('simple', %s))
                """, rows)
        return True

    def retrieve(self, text, limit=4):
        tokens = dict.fromkeys(re.findall(r"[a-z0-9]{2,}", normalize(text or "")))
        words = [token for token in tokens if token not in STOP_WORDS][:36]
        if not words:
            return []
        return self.db.execute("""
            SELECT d.title, c.position, c.body AS text
            FROM groups_app.knowledge_chunks c
            JOIN groups_app.knowledge_documents d ON c.document_id = d.id
            CROSS JOIN to_tsquery('simple', %s) AS q
            WHERE c.terms @@ q
            ORDER BY ts_rank_cd(c.terms, q, 32) DESC, d.id, c.position
            LIMIT %s
        """, (" | ".join(words), limit)).fetchall()
