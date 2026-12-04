"""Read a scan request from stdin and stream JSON results to the desktop app."""

import json
import re
import sys
import time
from pathlib import Path
from urllib.parse import urlsplit

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "engine"))

from scraper import config
from scraper.auth import parse_cookies, parse_curl
from scraper.logging_utils import set_sink
from feed_history import History
from knowledge import Knowledge
from reply_draft import generate_reply
import psycopg

FACEBOOK_HOSTS = {"facebook.com", "www.facebook.com", "m.facebook.com", "web.facebook.com"}
MAX_PAGES = 20
HISTORY_WINDOW = 24 * 60 * 60


def send(event, **fields):
    print(json.dumps({"kind": event, **fields}, ensure_ascii=True), flush=True)


def group_urls(lines):
    urls = {}
    for line in lines.splitlines():
        if not line.strip():
            continue
        url = urlsplit(line.strip())
        path = re.fullmatch(r"/groups/([A-Za-z0-9._-]+)/?", url.path)
        if url.scheme != "https" or url.netloc.lower() not in FACEBOOK_HOSTS or not path:
            raise ValueError("Dùng link https://www.facebook.com/groups/tên-nhóm/")
        slug = path[1]
        urls.setdefault(slug.lower(), f"https://www.facebook.com/groups/{slug}/")
    if not urls or len(urls) > 10:
        raise ValueError("Nhập từ 1 đến 10 link nhóm.")
    return list(urls.values())


def view_comment(comment):
    return {
        "comment_id": str(comment["comment_id"]) if comment.get("comment_id") is not None else None,
        "author": comment.get("author"),
        "text": comment.get("text"),
        "replies": [view_comment(reply) for reply in comment.get("replies", [])],
    }


def session_credentials(text, token):
    if re.match(r"^curl(?:\.exe)?\s", text, re.IGNORECASE):
        # Chrome's Windows copy format uses caret-escaped quotes and line breaks.
        command = re.sub(r"\^\r?\n", " ", text).replace('^"', '"').replace("^&", "&")
        text, curl_token = parse_curl(command)
        if not text:
            header = re.search(r"""(?:-H|--header)\s+(['"])cookie:\s*(.*?)\1""",
                               command, re.IGNORECASE | re.DOTALL)
            text = header[2].strip() if header else ""
        if not text:
            raise ValueError("Yêu cầu đã sao chép thiếu cookie Facebook.")
        token = token or curl_token or ""
    cookies = parse_cookies(text)
    if text and not (cookies.get("c_user") and cookies.get("xs")):
        raise ValueError("Phiên Facebook cần đủ cookie c_user và xs.")
    return cookies, token


def read_comments(post_id, fetch_comments_for_post):
    try:
        rows, _ = fetch_comments_for_post(post_id)
        return [view_comment(row) for row in rows], None
    except Exception:
        return [], "Không tải được bình luận."


def tracked_posts(request, group_url, history, seen, after):
    for item in request.get("tracked", []):
        if item["group_url"] != group_url or item["post_id"] in seen:
            continue
        saved = history.get_post(item["post_id"])
        if saved or item["created_at"] < after:
            yield saved or item


def scan(request, now, history=None):
    urls = group_urls(request["groups"])
    cookies, token = session_credentials(request.get("cookie", "").strip(),
                                        request.get("token", "").strip())
    config.set_session(cookies, token)
    send("groups", groups=urls)

    # The engine imports session variables by reference at module import.
    from scraper.comments import fetch_comments_for_post
    from scraper.group_posts import fetch_posts

    after = now - HISTORY_WINDOW
    seen = set()
    warnings = []
    for number, url in enumerate(urls, 1):
        send("progress", message=f"Đang đọc nhóm {number}/{len(urls)}…")
        status = {}
        messages = []
        failed = False
        try:
            posts = fetch_posts(url, limit=float("inf"), download_images=False,
                                start_date=after, end_date=now,
                                scan_page_limit=MAX_PAGES, scan_status=status)
        except Exception:
            messages.append("Không đọc được bảng tin Facebook.")
            posts, failed = [], True

        missing = status.get("missing_times", 0)
        if missing:
            messages.append(f"Bỏ qua {missing} bài thiếu giờ đăng.")
        if status.get("stop_reason") == "page_limit":
            messages.append(f"Đã đọc {MAX_PAGES} trang, Facebook còn trang tiếp theo.")
        elif status.get("stop_reason") == "cursor":
            messages.append("Facebook lặp lại trang kết quả.")
        if status.get("incomplete"):
            messages.append("Facebook ngừng trả bảng tin trước khi quét xong.")
        elif not failed and not status.get("stories"):
            messages.append("Facebook chưa trả bài. Hãy kiểm tra phiên đăng nhập.")

        eligible = [post for post in posts if isinstance(post.get("created_at"), int)
                    and after <= post["created_at"] <= now]
        comment_errors = 0
        for index, post in enumerate(eligible, 1):
            post_id = str(post["post_id"])
            if post_id in seen:
                continue
            seen.add(post_id)
            send("progress", message=f"Nhóm {number}/{len(urls)} · Bình luận {index}/{len(eligible)}")
            comments, comment_error = [], None
            if post.get("comment_count") != 0:
                comments, comment_error = read_comments(post_id, fetch_comments_for_post)
                if not comments and not comment_error and post.get("comment_count"):
                    comment_error = "Facebook chưa trả bình luận."
            comment_errors += int(bool(comment_error))
            fields = ("post_id", "created_at", "group_name", "text", "permalink", "comment_count")
            entry = {field: post.get(field) for field in fields}
            entry["post_id"] = post_id
            entry.update(group_url=url, comments=comments, comment_error=comment_error)
            send("post", post=history.save_post(entry) if history else entry)

        if history:
            for tracked in tracked_posts(request, url, history, seen, after):
                post_id = tracked["post_id"]
                seen.add(post_id)
                send("progress", message=f"Nhóm {number}/{len(urls)} · Bài đang theo dõi")
                comments, comment_error = read_comments(post_id, fetch_comments_for_post)
                if not comments and not comment_error and tracked.get("comments"):
                    comment_error = "Facebook chưa trả bình luận."
                comment_errors += int(bool(comment_error))
                send("post", post=history.save_post({
                    **tracked, "comments": comments, "comment_error": comment_error,
                }))

        if comment_errors:
            messages.append(f"Chưa đọc được bình luận của {comment_errors} bài.")
        warnings.extend(f"Nhóm {number} · {message}" for message in messages)
        report = {
            "url": url,
            "name": next((post["group_name"] for post in eligible if post.get("group_name")), None),
            "state": "error" if failed or (status.get("incomplete") and not status.get("stories")) else
                     "partial" if messages else "ok",
            "posts": len(eligible),
            "notes": messages,
            "checked_at": now,
        }
        if history:
            history.save_group(report)
        send("group_report", report=report)

    send("done", warnings=warnings)


if __name__ == "__main__":
    set_sink(lambda _message: None)
    history = None
    try:
        request = json.load(sys.stdin)
        now = int(time.time())
        if request.get("database"):
            history = History(request["database"])
        action = request.get("action", "scan")
        if action == "history":
            send("done", history=history.feed(now - HISTORY_WINDOW))
        elif action == "get_post":
            send("done", post=history.get_post(request["post_id"]))
        elif action == "mark_seen":
            send("done", unread=history.mark_seen(request["post_id"], request["comment_ids"]))
        elif action == "draft_reply":
            draft, sources = generate_reply(
                history.get_post(request["post_id"]), request["comment_id"], Knowledge(history.db).retrieve,
            )
            send("done", draft=draft, sources=sources)
        elif action == "knowledge_list":
            send("done", documents=Knowledge(history.db).documents())
        elif action == "knowledge_import":
            knowledge = Knowledge(history.db)
            added = knowledge.import_text(request["title"], request["text"])
            send("done", added=added, documents=knowledge.documents())
        elif action == "knowledge_search":
            send("done", hits=Knowledge(history.db).retrieve(request["text"]))
        elif action == "send_reply":
            from facebook_reply import send_reply
            outcome = send_reply(
                history.get_post(request["post_id"]), request["comment_id"], request["body"], request["profile"],
            )
            send("done", outcome=outcome)
        else:
            scan(request, now, history)
    except psycopg.Error:
        send("error", message="Không thể kết nối hoặc lưu lịch sử PostgreSQL.")
    except ValueError as error:
        send("error", message=str(error))
    except Exception:
        send("error", message="Không chạy được crawler.")
    finally:
        if history:
            history.close()
