"""Send one user-confirmed reply through Facebook's visible page controls."""

import re
from urllib.parse import parse_qs, urlencode, urlsplit

from playwright.sync_api import Error as BrowserError, sync_playwright


def reply_url(post, comment_id):
    if not post:
        raise ValueError("Bài viết chưa có trong lịch sử.")
    group = urlsplit(post["group_url"]).path
    match = re.fullmatch(r"/groups/([A-Za-z0-9._-]+)/?", group)
    post_id = str(post["post_id"])
    if not match or not re.fullmatch(r"[0-9]+", post_id):
        raise ValueError("Chưa xác định được bài viết trong nhóm.")
    url = f"https://www.facebook.com/groups/{match[1]}/posts/{post_id}/"
    if comment_id is not None:
        path = find_target(post["comments"], comment_id)
        if path is None:
            raise ValueError("Bình luận chưa có trong lịch sử.")
        url += "?" + urlencode(path)
    return url


def find_target(comments, wanted_id, root=None):
    for comment in comments:
        identifier = comment["comment_id"]
        if identifier == wanted_id:
            if not re.fullmatch(r"[0-9]+", identifier):
                raise ValueError("Bình luận chưa có định danh Facebook.")
            return {"comment_id": root, "reply_comment_id": identifier} if root else {"comment_id": identifier}
        nested = find_target(comment["replies"], wanted_id, root or identifier)
        if nested is not None:
            return nested
    return None


def locate_editor(page, comment_id):
    if comment_id is None:
        editor = page.locator(
            '[contenteditable="true"][role="textbox"][aria-label*="Write a comment" i],'
            '[contenteditable="true"][role="textbox"][aria-label*="Write a public comment" i],'
            '[contenteditable="true"][role="textbox"][aria-label*="Viết bình luận" i],'
            '[contenteditable="true"][role="textbox"][aria-placeholder*="Viết bình luận" i],'
            '[contenteditable="true"][role="textbox"][aria-placeholder*="Write a comment" i]'
        ).filter(visible=True)
        editor.first.wait_for(timeout=9000)
    else:
        matches = []
        anchors = page.locator(f'a[href*="comment_id={comment_id}"]').filter(visible=True)
        anchors.first.wait_for(timeout=9000)
        for anchor in anchors.all():
            query = parse_qs(urlsplit(anchor.get_attribute("href") or "").query)
            candidates = query.get("reply_comment_id") or query.get("comment_id") or []
            if candidates != [comment_id]:
                continue
            article = anchor.locator("xpath=ancestor::*[@role='article'][1]")
            control = article.get_by_role("button", name=re.compile(r"^(Reply|Trả lời)$", re.I)).filter(visible=True)
            if control.count() == 1:
                matches.append(control)
        if len(matches) != 1:
            raise ValueError("Chưa xác định được nút Trả lời của bình luận đã chọn.")
        matches[0].click()
        editor = page.locator('[contenteditable="true"][role="textbox"]:focus')
        editor.first.wait_for(timeout=5000)
        label = editor.get_attribute("aria-label") or editor.get_attribute("aria-placeholder") or ""
        if not re.search(r"reply|phản hồi|trả lời", label, re.I):
            raise ValueError("Facebook chưa mở đúng ô trả lời bình luận.")
    if editor.count() != 1:
        raise ValueError("Facebook hiển thị nhiều ô viết. Chưa thể xác định đúng đích.")
    return editor


def submit_reply(page, comment_id, body):
    editor = locate_editor(page, comment_id)
    if editor.inner_text().strip():
        raise ValueError("Ô viết Facebook đã có nội dung. Hãy kiểm tra trước khi gửi.")
    published = page.get_by_role("article").get_by_text(body, exact=True).filter(visible=True)
    previous = published.count()
    editor.fill(body)
    if editor.inner_text().strip() != body:
        raise ValueError("Facebook chưa nhận đúng nội dung đã soạn.")
    try:
        # Use the selected editor's standard submit key once.
        editor.press("Enter")
        for _ in range(24):
            page.wait_for_timeout(250)
            if published.count() > previous:
                remaining = editor.all_inner_texts()
                if not any(value.strip() for value in remaining):
                    return "sent"
    except BrowserError:
        pass
    return "uncertain"


def send_reply(post, comment_id, body, profile):
    body = body.strip()
    if not body or len(body) > 4000:
        raise ValueError("Nhập phản hồi từ 1 đến 4.000 ký tự.")
    url = reply_url(post, comment_id)
    try:
        with sync_playwright() as playwright:
            browser = playwright.chromium.launch_persistent_context(
                profile, channel="chrome", headless=True, chromium_sandbox=True, timeout=15000,
            )
            try:
                page = browser.pages[0] if browser.pages else browser.new_page()
                page.set_default_timeout(9000)
                page.goto(url, wait_until="domcontentloaded", timeout=16000)
                target = urlsplit(url)
                actual = urlsplit(page.url)
                if (actual.hostname not in ("www.facebook.com", "facebook.com")
                        or actual.path.rstrip("/") != target.path.rstrip("/")):
                    raise ValueError("Facebook chưa mở đúng bài. Hãy kiểm tra phiên đăng nhập và quyền vào nhóm.")
                return submit_reply(page, comment_id, body)
            finally:
                try:
                    browser.close()
                except BrowserError:
                    pass
    except BrowserError as exc:
        raise ValueError(
            "Chưa mở được ô gửi trên Facebook. Kiểm tra đăng nhập và đóng cửa sổ Chrome của Groups trước khi thử lại."
        ) from exc
