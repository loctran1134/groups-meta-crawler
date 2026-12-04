"""Apply desktop-specific pagination rules to the pinned upstream crawler."""

from pathlib import Path

path = Path(__file__).resolve().parents[1] / "engine/scraper/group_posts.py"
source = path.read_text(encoding="utf-8")

changes = [
    ("group_name_state=None, start_date=None, end_date=None):",
     """group_name_state=None, start_date=None, end_date=None,
                scan_page_limit=None, scan_status=None):"""),
    ("    if not group_id:\n        return []",
     """    if not group_id:
        if scan_status is not None:
            scan_status["incomplete"] = True
        return []"""),
    ("    reached_start = False\n", "    reached_start = False\n    cursors_seen = set()\n"),
    ('            log("  No data received after retries, stopping pagination")\n',
     '''            log("  No data received after retries, stopping pagination")
            if scan_status is not None:
                scan_status["incomplete"] = True
'''),
    ("        next_cursor = None\n", "        next_cursor = None\n        has_feed_data = False\n"),
    ('            for node in _story_nodes(item):',
     '''            item_node = item.get("node") or {}
            group_feed = item_node.get("group_feed") or {}
            if item_node.get("__typename") == "Story" or "edges" in group_feed or "page_info" in item:
                has_feed_data = True
            for node in _story_nodes(item):'''),
    ("                    if is_reel_or_video_post(node):",
     "                    if scan_page_limit is None and is_reel_or_video_post(node):"),
    ('''                    if start_date and created and created < start_date:
                        log("  Reached posts older than start date — stopping")''',
     '''                    if scan_page_limit is not None and not isinstance(created, int):
                        if scan_status is not None:
                            scan_status["incomplete"] = True
                        continue
                    if start_date and created and created < start_date:
                        if scan_page_limit is not None:
                            continue
                        log("  Reached posts older than start date — stopping")'''),
    ('                    if post_exists("group_post", name_folder, post_id):',
     '                    if scan_page_limit is None and post_exists("group_post", name_folder, post_id):'),
    ('            page_info = item.get("page_info")',
     '            page_info = item.get("page_info") or group_feed.get("page_info")'),
    ("        cursor = next_cursor",
     """        if next_cursor in cursors_seen or (scan_page_limit is not None and page_num >= scan_page_limit):
            if scan_status is not None:
                scan_status["incomplete"] = True
            break
        cursors_seen.add(next_cursor)
        cursor = next_cursor"""),
    ("        if not next_cursor or len(all_posts) >= limit:",
     """        if scan_status is not None and not has_feed_data:
            scan_status["incomplete"] = True
        if not next_cursor or len(all_posts) >= limit:"""),
]

if "scan_page_limit=None, scan_status=None" not in source:
    for before, after in changes:
        if source.count(before) != 1:
            raise SystemExit("Unsupported upstream revision. Expected 0dccf9f.")
        source = source.replace(before, after)

story_count = 'scan_status["stories"] = scan_status.get("stories", 0) + 1'
if story_count not in source:
    anchor = "            for node in _story_nodes(item):\n"
    if source.count(anchor) != 1:
        raise SystemExit("Cannot add the feed result counter.")
    source = source.replace(anchor, anchor + f"                if scan_status is not None:\n                    {story_count}\n")

if "def _post_creation_time(" not in source:
    timestamp_changes = [
        ("def fetch_posts(", """def _post_creation_time(node):
    created = node.get("creation_time")
    if type(created) is int:
        return created
    sections = node.get("comet_sections") or {}
    timestamp = sections.get("timestamp") or {}
    story = timestamp.get("story") or {}
    return story.get("creation_time")


def fetch_posts("""),
        ('                    created = node.get("creation_time")',
         '                    created = _post_creation_time(node)'),
        ('"created_at": node.get("creation_time"),', '"created_at": created,'),
        ('if scan_page_limit is not None and not isinstance(created, int):',
         'if scan_page_limit is not None and type(created) is not int:'),
        ('''                        if scan_status is not None:
                            scan_status["incomplete"] = True
                        continue
                    if start_date''',
         '''                        if scan_status is not None:
                            scan_status["missing_times"] = scan_status.get("missing_times", 0) + 1
                        continue
                    if start_date'''),
        ('''            if scan_status is not None:
                scan_status["incomplete"] = True
            break
        cursors_seen.add(next_cursor)''',
         '''            if scan_status is not None:
                scan_status["stop_reason"] = "cursor" if next_cursor in cursors_seen else "page_limit"
            break
        cursors_seen.add(next_cursor)'''),
    ]
    for before, after in timestamp_changes:
        if source.count(before) != 1:
            raise SystemExit("Cannot update the desktop feed reader.")
        source = source.replace(before, after)

if source != path.read_text(encoding="utf-8"):
    path.write_text(source, encoding="utf-8")
