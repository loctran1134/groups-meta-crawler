"use strict";

const form = document.querySelector("#scan-form");
const groups = document.querySelector("#groups");
const cookie = document.querySelector("#cookie");
const token = document.querySelector("#token");
const button = document.querySelector("#scan-button");
const buttonLabel = button.querySelector("span");
const sourcesButton = document.querySelector("#sources-button");
const error = document.querySelector("#form-error");
const progress = document.querySelector("#progress");
const warnings = document.querySelector("#warnings");
const scanStatus = document.querySelector("#scan-status");
const scanSummary = document.querySelector("#scan-summary");
const counts = document.querySelector("#counts");
const postSearch = document.querySelector("#post-search");
const groupFilter = document.querySelector("#group-filter");
const groupList = document.querySelector("#group-list");
const allFilter = document.querySelector("#all-filter");
const unreadFilter = document.querySelector("#unread-filter");
const unreadTotal = document.querySelector("#unread-total");
const filterEmpty = document.querySelector("#filter-empty");
const empty = document.querySelector("#empty");
const emptyMessage = document.querySelector("#empty-message");
const posts = document.querySelector("#posts");
const drawer = document.querySelector("#post-drawer");
const detailHeader = document.querySelector("#detail-header");
const detailTitle = document.querySelector("#detail-title");
const detailContent = document.querySelector("#detail-content");
const detailNavigation = document.querySelector("#detail-navigation");
const detailPosition = document.querySelector("#detail-position");
const detailPrev = document.querySelector("#detail-prev");
const detailNext = document.querySelector("#detail-next");
const detailJump = document.querySelector("#detail-jump");
const session = document.querySelector("#session");
const sessionButton = document.querySelector("#session-button");
const feedView = document.querySelector("#feed-view");
const salesView = document.querySelector("#sales-view");
const knowledgeView = document.querySelector("#knowledge-view");
const feedButton = document.querySelector("#feed-button");
const salesButton = document.querySelector("#sales-button");
const knowledgeButton = document.querySelector("#knowledge-button");
const knowledgeFile = document.querySelector("#knowledge-file");
const knowledgeStatus = document.querySelector("#knowledge-status");
const knowledgeSearch = document.querySelector("#knowledge-search");
const replyComposer = document.querySelector("#reply-composer");
const replyTitle = document.querySelector("#reply-target");
const replyText = document.querySelector("#reply-text");
const replyAi = document.querySelector("#reply-ai");
const replySend = document.querySelector("#reply-send");
const replyConnect = document.querySelector("#reply-connect");
const replyStatus = document.querySelector("#reply-status");
const watchTab = document.querySelector("#watch-tab");
const approvalTab = document.querySelector("#approval-tab");
const watchView = document.querySelector("#watch-view");
const approvalView = document.querySelector("#approval-view");
const salesCount = document.querySelector("#sales-count");
const salesEmpty = document.querySelector("#sales-empty");
const salesWorkspace = document.querySelector("#sales-workspace");
const salesList = document.querySelector("#sales-list");
const salesDetail = document.querySelector("#sales-detail");
const trackingFeedback = document.querySelector("#tracking-feedback");
const drawerFeedback = document.querySelector("#drawer-feedback");
const postRows = [];
const groupOptions = new Map();
const groupControls = new Map();
const groupReports = new Map();
const unreadCounts = new Map();
const readComments = new Map();
const historyWindow = 24 * 60 * 60;
const countFormat = new Intl.NumberFormat("vi-VN");
const trackingKey = "groups.sales.watch.v1";
let watchedItems = readWatchedItems();
let selectedWatch = null;
let detailSequence = [];
let detailPostId = null;
const replyDrafts = new Map();
const replyJobs = new Set();
const uncertainReplies = new Map();
let replyTarget = null;
let sendingReply = false;

function showSources(open) {
  if (!open && form.contains(document.activeElement)) sourcesButton.focus();
  form.hidden = !open;
  sourcesButton.setAttribute("aria-expanded", String(open));
}

function showView(view) {
  const sales = view === "sales";
  const knowledge = view === "knowledge";
  feedView.hidden = view !== "feed";
  salesView.hidden = !sales;
  knowledgeView.hidden = !knowledge;
  feedButton.setAttribute("aria-pressed", String(!feedView.hidden));
  salesButton.setAttribute("aria-pressed", String(sales));
  knowledgeButton.setAttribute("aria-pressed", String(knowledge));
  if (sales) renderSales();
  if (knowledge) void loadKnowledge();
}

function showSalesTab(approval) {
  watchView.hidden = approval;
  approvalView.hidden = !approval;
  watchTab.setAttribute("aria-pressed", String(!approval));
  approvalTab.setAttribute("aria-pressed", String(approval));
  renderSales();
}

feedButton.addEventListener("click", () => showView("feed"));
salesButton.addEventListener("click", () => showView("sales"));
knowledgeButton.addEventListener("click", () => showView("knowledge"));
watchTab.addEventListener("click", () => showSalesTab(false));
approvalTab.addEventListener("click", () => showSalesTab(true));

sourcesButton.addEventListener("click", () => {
  const wasHidden = feedView.hidden;
  showView("feed");
  showSources(wasHidden || form.hidden);
});
groups.addEventListener("invalid", () => {
  showView("feed");
  showSources(true);
});

sessionButton.addEventListener("click", () => {
  session.hidden = !session.hidden;
  sessionButton.setAttribute("aria-expanded", String(!session.hidden));
});

const dateFormat = new Intl.DateTimeFormat("vi-VN", {
  dateStyle: "short",
  timeStyle: "short",
  timeZone: "Asia/Bangkok",
});
const compactDate = new Intl.DateTimeFormat("vi-VN", {
  day: "2-digit",
  month: "2-digit",
  timeZone: "Asia/Bangkok",
});
const clockTime = new Intl.DateTimeFormat("vi-VN", {
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
  timeZone: "Asia/Bangkok",
});

function element(tag, text, className) {
  const result = document.createElement(tag);
  if (text) result.textContent = text;
  if (className) result.className = className;
  return result;
}

function showError(message) {
  error.textContent = message;
  error.hidden = !message;
}

function readWatchedItems() {
  try {
    const rows = JSON.parse(localStorage.getItem(trackingKey) || "[]");
    return Array.isArray(rows)
      ? rows.filter((item) => item?.key && item.postId && item.group && Number.isFinite(item.createdAt))
      : [];
  } catch {
    return [];
  }
}

function saveTracking(item, add) {
  const feedback = drawer.open ? drawerFeedback : trackingFeedback;
  const next = readWatchedItems().filter((row) => row.key !== item.key);
  if (add) next.unshift(item);
  try {
    localStorage.setItem(trackingKey, JSON.stringify(next));
  } catch {
    feedback.textContent = "Không lưu được thay đổi. Vui lòng thử lại.";
    feedback.hidden = false;
    return false;
  }
  feedback.hidden = true;
  watchedItems = next;
  if (add) selectedWatch = item.key;
  renderSales();
  return true;
}

function watchItem(post, group, comment = null) {
  const commentId = comment?.comment_id || null;
  return {
    key: JSON.stringify([post.group_url, post.post_id, commentId]),
    postId: post.post_id,
    commentId,
    group,
    createdAt: post.created_at,
    permalink: post.permalink,
    postText: (post.text || "").slice(0, 350),
    author: comment?.author || "",
    commentText: comment?.text || "",
  };
}

function trackButton(item) {
  const control = element("button", "", "track-button");
  control.type = "button";
  control.dataset.trackKey = item.key;
  control.dataset.trackLabel = item.commentId ? "Theo dõi" : "Theo dõi đơn hàng";
  control.setAttribute("aria-label", item.commentId
    ? "Theo dõi bình luận trong Đơn hàng"
    : "Theo dõi bài viết trong Đơn hàng");
  control.addEventListener("click", () => {
    const add = !readWatchedItems().some((row) => row.key === item.key);
    saveTracking(item, add);
  });
  return control;
}

function updateTrackButtons() {
  const watchedKeys = new Set(watchedItems.map((row) => row.key));
  for (const control of detailContent.querySelectorAll("[data-track-key]")) {
    const active = watchedKeys.has(control.dataset.trackKey);
    control.setAttribute("aria-pressed", String(active));
    control.textContent = active ? "Đang theo dõi" : control.dataset.trackLabel;
  }
}

function facebookLink(url) {
  const open = element("button", "Mở trên Facebook ↗", "link");
  open.type = "button";
  open.addEventListener("click", async () => {
    try {
      await window.__TAURI__.core.invoke("open_post", { url });
    } catch (message) {
      const linkError = element("span", String(message), "error");
      linkError.setAttribute("role", "alert");
      open.replaceWith(linkError);
    }
  });
  return open;
}

function replyButton(post, comment = null) {
  const control = element("button", comment ? "Trả lời" : "Viết bình luận", "reply-button");
  control.type = "button";
  control.addEventListener("click", () => {
    const key = JSON.stringify([post.post_id, comment?.comment_id || null]);
    replyTarget = { key, post, comment, control };
    replyTitle.textContent = comment ? `Trả lời ${comment.author || "bình luận"}` : "Bình luận bài viết";
    replyText.value = replyDrafts.get(key) || "";
    replyComposer.hidden = false;
    showReplyStatus("");
    updateReplyActions();
    replyText.focus();
  });
  return control;
}

function showReplyStatus(message) {
  replyStatus.textContent = message;
  replyStatus.hidden = !message;
}

function updateReplyActions() {
  const working = replyJobs.has(replyTarget?.key);
  const draft = replyText.value.trim();
  replyAi.disabled = working || Boolean(replyText.value.trim());
  replyAi.textContent = working ? "Đang soạn…" : "AI soạn";
  replySend.disabled = !draft || sendingReply || uncertainReplies.get(replyTarget?.key) === draft;
  replySend.textContent = sendingReply ? "Đang gửi…" : "Gửi";
  replyConnect.disabled = sendingReply;
}

function hideReply() {
  replyComposer.hidden = true;
  replyTarget = null;
}

document.querySelector("#reply-collapse").addEventListener("click", () => {
  replyTarget?.control.focus();
  hideReply();
});

replyText.addEventListener("input", () => {
  if (replyTarget) replyDrafts.set(replyTarget.key, replyText.value);
  updateReplyActions();
});

replyAi.addEventListener("click", async () => {
  const target = replyTarget;
  const core = window.__TAURI__?.core;
  if (!target || !core || replyJobs.has(target.key) || replyText.value.trim()) return;
  replyJobs.add(target.key);
  showReplyStatus("");
  updateReplyActions();
  try {
    const { draft, sources } = await core.invoke("draft_reply", {
      postId: target.post.post_id, commentId: target.comment?.comment_id || null,
    });
    if (!replyDrafts.get(target.key)?.trim()) {
      replyDrafts.set(target.key, draft);
      if (replyTarget?.key === target.key) replyText.value = draft;
    }
    if (replyTarget?.key === target.key) {
      const names = [...new Set(sources.map((source) => source.title))];
      showReplyStatus(names.length ? `Nguồn: ${names.join(", ")}` : "Đã soạn nháp từ cuộc trao đổi.");
    }
  } catch (message) {
    if (replyTarget?.key === target.key) showReplyStatus(String(message));
  } finally {
    replyJobs.delete(target.key);
    updateReplyActions();
  }
});

replyConnect.addEventListener("click", async () => {
  const core = window.__TAURI__?.core;
  if (!core) return;
  try {
    await core.invoke("connect_facebook");
    showReplyStatus("Đăng nhập trong Chrome của Groups rồi đóng cửa sổ Chrome đó.");
  } catch (message) {
    showReplyStatus(String(message));
  }
});

replySend.addEventListener("click", async () => {
  const target = replyTarget;
  const core = window.__TAURI__?.core;
  const draft = replyText.value.trim();
  if (!target || !core || !draft || sendingReply || uncertainReplies.get(target.key) === draft) return;
  sendingReply = true;
  showReplyStatus("");
  updateReplyActions();
  try {
    const { outcome } = await core.invoke("send_reply", {
      postId: target.post.post_id, commentId: target.comment?.comment_id || null, body: draft,
    });
    if (outcome === "sent") {
      if (replyDrafts.get(target.key)?.trim() === draft) replyDrafts.delete(target.key);
      if (replyTarget?.key === target.key) {
        if (replyText.value.trim() === draft) replyText.value = "";
        showReplyStatus("Đã gửi trên Facebook.");
      }
    } else {
      uncertainReplies.set(target.key, draft);
      if (replyTarget?.key === target.key) showReplyStatus("Facebook chưa xác nhận đã gửi. Hãy mở bài để kiểm tra.");
    }
  } catch (message) {
    if (replyTarget?.key === target.key) showReplyStatus(String(message));
  } finally {
    sendingReply = false;
    updateReplyActions();
  }
});

function showKnowledgeStatus(message) {
  knowledgeStatus.textContent = message;
  knowledgeStatus.hidden = !message;
}

function renderDocuments(documents) {
  const list = document.querySelector("#knowledge-list");
  list.replaceChildren();
  for (const doc of documents) {
    const row = element("li");
    row.append(element("strong", doc.title), element("span", `${doc.chunks} đoạn`, "hint"));
    list.append(row);
  }
  document.querySelector("#knowledge-empty").hidden = Boolean(documents.length);
}

async function loadKnowledge() {
  const core = window.__TAURI__?.core;
  if (!core) return;
  try {
    const { documents } = await core.invoke("knowledge", { action: "knowledge_list" });
    renderDocuments(documents);
  } catch (message) {
    showKnowledgeStatus(String(message));
  }
}

const knowledgeAdd = document.querySelector("#knowledge-add");
knowledgeAdd.addEventListener("click", () => knowledgeFile.click());
knowledgeFile.addEventListener("change", async () => {
  const file = knowledgeFile.files[0];
  const core = window.__TAURI__?.core;
  if (!file || !core) return;
  knowledgeFile.value = "";
  if (file.size > 3_000_000 || !/\.(txt|md|csv)$/i.test(file.name)) {
    showKnowledgeStatus("Chọn tệp TXT, Markdown hoặc CSV dưới 3 MB.");
    return;
  }
  knowledgeAdd.disabled = true;
  showKnowledgeStatus("Đang lập chỉ mục…");
  try {
    const { added, documents } = await core.invoke("knowledge", {
      action: "knowledge_import", title: file.name, text: await file.text(),
    });
    renderDocuments(documents);
    showKnowledgeStatus(added ? "Đã lập chỉ mục tài liệu." : "Tài liệu này đã có.");
  } catch (message) {
    showKnowledgeStatus(String(message));
  } finally {
    knowledgeAdd.disabled = false;
  }
});

knowledgeSearch.addEventListener("submit", async (event) => {
  event.preventDefault();
  const core = window.__TAURI__?.core;
  if (!core) return;
  const button = knowledgeSearch.querySelector("button");
  const output = document.querySelector("#knowledge-hits");
  button.disabled = true;
  output.replaceChildren();
  try {
    const { hits } = await core.invoke("knowledge", {
      action: "knowledge_search", text: document.querySelector("#knowledge-query").value,
    });
    for (const hit of hits) {
      const row = element("li");
      row.append(element("strong", `${hit.title} · Đoạn ${hit.position}`), element("p", hit.text));
      output.append(row);
    }
    if (!hits.length) output.append(element("li", "Chưa có đoạn phù hợp.", "hint"));
  } catch (message) {
    output.append(element("li", String(message), "hint"));
  } finally {
    button.disabled = false;
  }
});

function renderSalesDetail() {
  const item = watchedItems.find((row) => row.key === selectedWatch);
  salesDetail.replaceChildren();
  for (const control of salesList.querySelectorAll("button")) {
    control.setAttribute("aria-pressed", String(control.dataset.key === selectedWatch));
  }
  if (!item) return;
  const top = element("div", "", "sales-detail-head");
  const identity = element("div");
  identity.append(element("h3", item.group), postTime(item.createdAt));
  const remove = element("button", "Bỏ theo dõi", "track-button");
  remove.type = "button";
  remove.addEventListener("click", () => {
    if (saveTracking(item, false)) {
      (salesList.querySelector('[aria-pressed="true"]') || watchTab).focus();
    }
  });
  top.append(identity, remove);
  salesDetail.append(top, element("p", item.postText || "Bài đăng không có văn bản.", "post-text"));
  if (item.commentId) {
    const comment = element("div", "", "sales-comment");
    comment.append(element("h4", item.author || "Bình luận"), element("p", item.commentText));
    salesDetail.append(comment);
  }
  const thread = element("button", "Xem thảo luận", "link");
  thread.type = "button";
  thread.addEventListener("click", async () => {
    const core = window.__TAURI__?.core;
    if (!core) return;
    thread.disabled = true;
    trackingFeedback.hidden = true;
    try {
      const { post } = await core.invoke("read_history", { action: "get_post", postId: item.postId });
      if (selectedWatch !== item.key || salesView.hidden) return;
      if (!post) throw new Error("Bài này chưa có trong lịch sử. Hãy quét lại nhóm.");
      const tone = (setGroupOption(post.group_url, post.group_name).index - 1) % 4;
      openDetails(post, post.group_name || item.group, countComments(post.comments), tone);
    } catch (message) {
      trackingFeedback.textContent = message.message || String(message);
      trackingFeedback.hidden = false;
    } finally {
      thread.disabled = false;
    }
  });
  const actions = element("div", "", "sales-actions");
  if (item.permalink) {
    try {
      const url = new URL(item.permalink, "https://www.facebook.com");
      if (item.commentId) url.searchParams.set("comment_id", item.commentId);
      actions.append(facebookLink(url.href));
    } catch {
      salesDetail.append(element("p", "Link bài viết không hợp lệ.", "hint"));
    }
  }
  actions.append(thread);
  salesDetail.append(actions);
}

function renderSales() {
  const hasItems = watchedItems.length > 0;
  salesCount.textContent = approvalView.hidden
    ? `${watchedItems.length} mục theo dõi`
    : "0 nháp cần duyệt";
  salesEmpty.hidden = hasItems;
  salesWorkspace.hidden = !hasItems;
  if (!watchedItems.some((item) => item.key === selectedWatch)) selectedWatch = watchedItems[0]?.key;
  salesList.replaceChildren();
  for (const item of watchedItems) {
    const entry = element("button", "", "sales-item");
    entry.type = "button";
    entry.dataset.key = item.key;
    entry.append(
      element("strong", item.group),
      element("span", item.commentId ? item.commentText || "Bình luận" : item.postText || "Bài viết", "sales-excerpt"),
      element("span", unreadCounts.get(item.postId)
        ? `${unreadCounts.get(item.postId)} bình luận mới`
        : item.commentId ? "Bình luận" : "Bài viết", "sales-kind"),
    );
    entry.addEventListener("click", () => {
      selectedWatch = item.key;
      renderSalesDetail();
    });
    salesList.append(entry);
  }
  renderSalesDetail();
  updateTrackButtons();
}

window.addEventListener("storage", (event) => {
  if (event.key !== null && event.key !== trackingKey) return;
  watchedItems = readWatchedItems();
  renderSales();
});

function normalizeSearch(text) {
  return text.toLocaleLowerCase("vi")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/đ/g, "d")
    .replace(/\s+/g, " ")
    .trim();
}

function* threadComments(comments) {
  for (const comment of comments) {
    yield comment;
    yield* threadComments(comment.replies);
  }
}

function discussionPreview(post) {
  const newIds = new Set(post.unread_comment_ids);
  let first;
  for (const comment of threadComments(post.comments)) {
    if (!comment.text?.trim()) continue;
    if (newIds.has(comment.comment_id)) return comment;
    first ??= comment;
  }
  return first;
}

function renderComment(comment, query, post, group, newIds) {
  const row = element("div", "", "comment");
  const header = element("div", "", "comment-head");
  header.append(element("strong", comment.author || "Người dùng"));
  if (newIds.has(comment.comment_id)) {
    header.append(element("span", "Mới", "unread-label"));
  }
  if (post.post_id && comment.comment_id) {
    const actions = element("span", "", "comment-actions");
    actions.append(trackButton(watchItem(post, group, comment)), replyButton(post, comment));
    header.append(actions);
  }
  row.append(header);
  if (comment.text) {
    const text = element("p", comment.text);
    if (query && normalizeSearch(comment.text).includes(query)) text.classList.add("comment-match");
    row.append(text);
  }
  for (const reply of comment.replies) row.append(renderComment(reply, query, post, group, newIds));
  return row;
}

function countComments(comments) {
  return comments.reduce((total, comment) => total + 1 + countComments(comment.replies), 0);
}

function postTime(timestamp, compact = false) {
  const date = new Date(timestamp * 1000);
  const full = dateFormat.format(date);
  const label = compact ? `${clockTime.format(date)} · ${compactDate.format(date)}` : full;
  const time = element("time", label);
  time.dateTime = date.toISOString();
  time.title = `${full} (GMT+7)`;
  return time;
}

function openDetails(post, group, loaded, tone, sequence = []) {
  if (detailPostId !== post.post_id) hideReply();
  detailSequence = sequence;
  detailPostId = post.post_id;
  const index = sequence.indexOf(post.post_id);
  detailNavigation.hidden = index < 0 || sequence.length < 2;
  detailPosition.textContent = index < 0 ? "" : `${index + 1} / ${sequence.length}`;
  detailPrev.setAttribute("aria-disabled", String(index <= 0));
  detailNext.setAttribute("aria-disabled", String(index < 0 || index >= sequence.length - 1));
  detailTitle.textContent = group;
  detailHeader.dataset.groupTone = tone;
  const postHeader = element("div", "", "detail-meta");
  postHeader.append(postTime(post.created_at));
  const actions = element("div", "", "detail-actions");
  if (post.post_id) actions.append(replyButton(post));
  if (post.post_id) actions.append(trackButton(watchItem(post, group)));
  if (post.permalink) actions.append(facebookLink(post.permalink));
  postHeader.append(actions);

  const thread = element("section", "", "detail-thread");
  const title = element("h3", `${loaded} bình luận`);
  title.id = "detail-thread-title";
  thread.setAttribute("aria-labelledby", title.id);
  thread.append(title);
  if (post.comment_error) {
    thread.append(element("p", post.comment_error, "comment-error"));
  } else if (!loaded) {
    thread.append(element("p", "Chưa có bình luận.", "hint"));
  }
  const query = normalizeSearch(postSearch.value);
  const newIds = new Set(post.unread_comment_ids);
  for (const comment of post.comments) thread.append(renderComment(comment, query, post, group, newIds));
  detailJump.hidden = !loaded;
  detailJump.textContent = newIds.size ? "Bình luận mới ↓" : "Bình luận ↓";

  detailContent.replaceChildren(
    postHeader,
    element("p", post.text || "Bài đăng không có văn bản.", "post-text"),
    thread,
  );
  drawerFeedback.hidden = true;
  updateTrackButtons();
  if (!drawer.open) drawer.showModal();
  detailContent.scrollTop = 0;
  void markPostRead(post);
}

function moveDetail(step) {
  const index = detailSequence.indexOf(detailPostId);
  if (index < 0) return;
  const id = detailSequence[index + step];
  const entry = postRows.find((row) => row.id === id);
  if (entry) openDetails(entry.post, entry.groupName, entry.comments, entry.tone, detailSequence);
}

detailPrev.addEventListener("click", () => moveDetail(-1));
detailNext.addEventListener("click", () => moveDetail(1));
function jumpToDiscussion() {
  const newLabel = detailContent.querySelector(".comment-head .unread-label");
  const target = newLabel?.closest(".comment") || detailContent.querySelector("#detail-thread-title");
  if (!target) return;
  target.tabIndex = -1;
  target.focus({ preventScroll: true });
  target.scrollIntoView({ block: "start" });
}

detailJump.addEventListener("click", jumpToDiscussion);

async function markPostRead(post) {
  const core = window.__TAURI__?.core;
  const ids = post.unread_comment_ids;
  if (!core || !ids?.length) return;
  try {
    const { unread } = await core.invoke("read_history", {
      action: "mark_seen", postId: post.post_id, commentIds: ids,
    });
    const read = readComments.get(post.post_id) || new Set();
    ids.forEach((id) => read.add(id));
    readComments.set(post.post_id, read);
    const entry = postRows.find((row) => row.id === post.post_id);
    if (entry) {
      entry.post.unread_comment_ids = entry.post.unread_comment_ids.filter((id) => !read.has(id));
      entry.unread.textContent = unreadLabel(entry.post.unread_comment_ids.length);
      entry.unread.hidden = !entry.post.unread_comment_ids.length;
    }
    const remaining = unread.filter((id) => !read.has(id)).length;
    unreadCounts.set(post.post_id, Math.max(remaining, entry?.post.unread_comment_ids.length || 0));
    updateResults();
    if (!salesView.hidden) renderSales();
  } catch {
    if (!drawer.open || detailPostId !== post.post_id) return;
    drawerFeedback.textContent = "Chưa cập nhật được trạng thái đã đọc.";
    drawerFeedback.hidden = false;
  }
}

function unreadLabel(count) {
  return count ? `${count} bình luận mới` : "";
}

document.querySelector(".drawer-close").addEventListener("click", () => drawer.close());
let backdropDown = false;
drawer.addEventListener("pointerdown", (event) => {
  backdropDown = event.target === drawer && event.clientX < drawer.getBoundingClientRect().left;
});
drawer.addEventListener("click", (event) => {
  if (backdropDown && event.target === drawer && event.clientX < drawer.getBoundingClientRect().left) drawer.close();
  backdropDown = false;
});
drawer.addEventListener("close", () => {
  hideReply();
  detailPostId = null;
  detailSequence = [];
  if (document.activeElement === document.body && unreadFilter.getAttribute("aria-pressed") === "true") {
    unreadFilter.focus();
  }
});

function createGroupControl(url, name, tone) {
  const control = element("button", "", "group-choice");
  control.type = "button";
  control.title = name;
  if (tone !== undefined) control.dataset.groupTone = tone;
  const label = element("span", name, "group-name");
  const badge = element("span", "", "group-unread");
  badge.hidden = true;
  badge.setAttribute("aria-hidden", "true");
  control.append(label, badge);
  control.setAttribute("aria-pressed", String(groupFilter.value === url));
  control.addEventListener("click", () => {
    groupFilter.value = url;
    updateResults();
  });
  groupList.append(control);
  groupControls.set(url, { control, label, badge });
}

function setGroupOption(url, name) {
  const current = groupOptions.get(url);
  if (current) {
    if (name) {
      const { control, label } = groupControls.get(url);
      current.textContent = label.textContent = control.title = name;
    }
    return current;
  }
  const slug = new URL(url).pathname.split("/")[2];
  const option = element("option", name || `Nhóm ${slug}`);
  option.value = url;
  groupFilter.append(option);
  groupOptions.set(url, option);
  createGroupControl(url, option.textContent, (option.index - 1) % 4);
  groupFilter.disabled = false;
  return option;
}

function updateGroupControls(totals, selected) {
  for (const [url, { control, label, badge }] of groupControls) {
    const { posts = 0, unread = 0 } = totals.get(url) || {};
    const report = groupReports.get(url);
    const warning = { partial: "Một phần", error: "Lỗi" }[report?.state];
    const postCount = `${countFormat.format(posts)} bài`;
    badge.hidden = !unread;
    badge.textContent = countFormat.format(unread);
    const description = [label.textContent, postCount, warning,
      unread ? `${countFormat.format(unread)} bình luận mới` : ""].filter(Boolean).join(", ");
    control.title = description;
    control.setAttribute("aria-label", description);
    control.setAttribute("aria-pressed", String(url === selected));
  }
}

function setGroupReport(report) {
  groupReports.set(report.url, report);
  setGroupOption(report.url, report.name);
}

function renderGroupReports() {
  warnings.replaceChildren();
  let partial = 0;
  for (const report of groupReports.values()) {
    const group = groupOptions.get(report.url).textContent;
    const state = { ok: "Đã đọc", partial: "Một phần", error: "Lỗi" }[report.state];
    const row = element("li", `${group} · ${state} · ${report.posts} bài`);
    if (report.state !== "ok") partial++;
    if (report.notes.length) row.append(element("small", report.notes.join(" ")));
    warnings.append(row);
  }
  scanStatus.hidden = !groupReports.size;
  scanStatus.classList.toggle("has-issues", partial > 0);
  scanSummary.textContent = partial ? `${partial} nhóm cần kiểm tra` : `${groupReports.size} nhóm đã đọc`;
  updateResults();
}

function updateResults() {
  const query = normalizeSearch(postSearch.value);
  const group = groupFilter.value;
  const unreadOnly = unreadFilter.getAttribute("aria-pressed") === "true";
  let visiblePosts = 0;
  let comments = 0;
  let unread = 0;
  let pendingPosts = 0;
  const overall = { posts: postRows.length, unread: 0 };
  const totals = new Map([["", overall]]);
  for (const entry of postRows) {
    const newComments = entry.post.unread_comment_ids.length;
    const groupTotal = totals.get(entry.group) || { posts: 0, unread: 0 };
    groupTotal.posts++;
    groupTotal.unread += newComments;
    totals.set(entry.group, groupTotal);
    overall.unread += newComments;
    const matches = (!group || entry.group === group) && entry.searchText.includes(query);
    if (matches && newComments) pendingPosts++;
    entry.row.hidden = !matches || (unreadOnly && !newComments);
    if (!entry.row.hidden) {
      visiblePosts++;
      comments += entry.comments;
      unread += newComments;
    }
  }
  posts.hidden = !visiblePosts;
  empty.hidden = Boolean(postRows.length || group || unreadOnly || button.disabled);
  filterEmpty.hidden = Boolean(visiblePosts) || !(group || unreadOnly || (query && postRows.length));
  filterEmpty.textContent = query
    ? "Không tìm thấy bài phù hợp. Thử từ khóa khác."
    : unreadOnly ? "Chưa có bình luận mới." : "Chưa có bài cho nhóm này.";
  counts.textContent = `${countFormat.format(visiblePosts)} bài · ${countFormat.format(comments)} bình luận`;
  if (unread) {
    counts.append(" · ", element("span", `${countFormat.format(unread)} mới`, "count-unread"));
  }
  unreadTotal.hidden = !pendingPosts;
  unreadTotal.textContent = countFormat.format(pendingPosts);
  unreadFilter.setAttribute("aria-label", pendingPosts
    ? `Chưa xem, ${countFormat.format(pendingPosts)} bài` : "Chưa xem");
  updateGroupControls(totals, group);
}

groupFilter.addEventListener("change", updateResults);
postSearch.addEventListener("input", updateResults);
function setFeedScope(unreadOnly) {
  unreadFilter.setAttribute("aria-pressed", String(unreadOnly));
  allFilter.setAttribute("aria-pressed", String(!unreadOnly));
  updateResults();
}

allFilter.addEventListener("click", () => setFeedScope(false));
unreadFilter.addEventListener("click", () => setFeedScope(true));
document.addEventListener("keydown", (event) => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k" &&
      !drawer.open && !postSearch.disabled) {
    event.preventDefault();
    showView("feed");
    postSearch.focus();
  }
});

function renderPost(post) {
  const read = readComments.get(post.post_id);
  post.unread_comment_ids = (post.unread_comment_ids || []).filter((id) => !read?.has(id));
  unreadCounts.set(post.post_id, post.unread_comment_ids.length);
  if (!salesView.hidden) renderSales();
  if (post.created_at * 1000 < Date.now() - historyWindow * 1000) return;

  const existing = postRows.findIndex((entry) => entry.id === post.post_id);
  if (existing >= 0) postRows.splice(existing, 1)[0].row.remove();
  const row = element("article", "", "post");
  const card = element("button", "", "post-card");
  card.type = "button";
  card.setAttribute("aria-haspopup", "dialog");
  const group = post.group_name || new URL(post.group_url).pathname.split("/")[2];
  const tone = (setGroupOption(post.group_url, post.group_name).index - 1) % 4;
  card.dataset.groupTone = tone;
  const metadata = element("span", "", "post-meta");
  metadata.append(element("strong", group), postTime(post.created_at, true));
  const loaded = countComments(post.comments);
  const commentLabel = post.comment_error && !loaded ? "Bình luận chưa tải" : `${loaded} bình luận`;
  const preview = discussionPreview(post);
  const discussion = element("button", "", "post-discussion");
  discussion.type = "button";
  discussion.setAttribute("aria-haspopup", "dialog");
  const discussionHeader = element("span", "", "discussion-head");
  const unread = element("span", unreadLabel(post.unread_comment_ids.length), "unread-label");
  unread.hidden = !post.unread_comment_ids.length;
  discussionHeader.append(element("span", commentLabel, "post-count"), unread);
  discussion.append(discussionHeader);
  if (preview) {
    const quote = element("span", "", "discussion-preview");
    if (preview.author) quote.append(element("strong", `${preview.author} · `));
    quote.append(preview.text.trim());
    discussion.append(quote);
  }
  card.append(metadata, element("span", post.text || "Bài đăng không có văn bản.", "post-excerpt"));
  const showPost = (openThread) => {
    const sequence = postRows.filter((entry) => !entry.row.hidden).map((entry) => entry.id);
    openDetails(post, group, loaded, tone, sequence);
    if (openThread) jumpToDiscussion();
  };
  card.addEventListener("click", () => showPost(false));
  discussion.addEventListener("click", () => showPost(true));
  row.append(card, discussion);

  const next = postRows.findIndex((entry) => entry.time < post.created_at);
  const position = next < 0 ? postRows.length : next;
  posts.insertBefore(row, posts.children[position] || null);
  postRows.splice(position, 0, {
    id: post.post_id,
    post,
    unread,
    time: post.created_at,
    group: post.group_url,
    groupName: group,
    tone,
    comments: loaded,
    searchText: normalizeSearch([post.text || "", ...Array.from(threadComments(post.comments), (comment) => comment.text || "")].join(" ")),
    row,
  });
  postSearch.disabled = false;
  updateResults();
}

function trackedPosts() {
  const tracked = new Map();
  for (const item of watchedItems) {
    try {
      const [url] = JSON.parse(item.key);
      if (typeof url !== "string") continue;
      tracked.set(item.postId, {
        post_id: item.postId,
        group_url: url,
        group_name: item.group,
        created_at: item.createdAt,
        permalink: item.permalink,
        text: item.postText,
      });
    } catch {
      continue;
    }
  }
  return [...tracked.values()];
}

async function restoreHistory() {
  const core = window.__TAURI__?.core;
  if (!core) return;
  button.disabled = true;
  try {
    const { history } = await core.invoke("read_history", { action: "history" });
    for (const [id, count] of Object.entries(history.unread)) unreadCounts.set(id, count);
    for (const report of history.groups) setGroupReport(report);
    renderGroupReports();
    for (const post of history.posts) renderPost(post);
    if (history.groups.length) emptyMessage.textContent = "Không có bài trong 24 giờ qua.";
  } catch (message) {
    showError(String(message));
  } finally {
    button.disabled = false;
    updateResults();
  }
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  showView("feed");
  showError("");
  const core = window.__TAURI__?.core;
  if (!core) {
    showError("Mở Groups.exe để quét.");
    return;
  }

  showSources(false);
  if (drawer.open) drawer.close();
  const cutoff = Date.now() / 1000 - historyWindow;
  for (let i = postRows.length - 1; i >= 0; i--) {
    if (postRows[i].time < cutoff) postRows.splice(i, 1)[0].row.remove();
  }
  postSearch.disabled = !postRows.length;
  button.disabled = true;
  updateResults();
  groups.readOnly = cookie.readOnly = token.readOnly = true;
  buttonLabel.textContent = "Đang quét…";
  progress.hidden = false;
  progress.textContent = "Đang kết nối…";

  const updates = new core.Channel();
  updates.onmessage = (update) => {
    switch (update.kind) {
      case "groups":
        for (const url of update.groups) setGroupOption(url);
        break;
      case "progress":
        progress.textContent = update.message;
        break;
      case "post":
        renderPost(update.post);
        break;
      case "group_report":
        setGroupReport(update.report);
        renderGroupReports();
        break;
      case "error":
        showError(update.message);
        showSources(true);
        break;
    }
  };
  try {
    await core.invoke("scan", {
      groups: groups.value, cookie: cookie.value, token: token.value, tracked: trackedPosts(), updates,
    });
  } catch (message) {
    showError(String(message));
  } finally {
    button.disabled = false;
    groups.readOnly = cookie.readOnly = token.readOnly = false;
    buttonLabel.textContent = "Quét 24h";
    progress.hidden = true;
    emptyMessage.textContent = error.hidden
      ? "Không có bài trong 24 giờ qua."
      : "Chưa nhận được bài viết.";
    updateResults();
  }
});

createGroupControl("", "Tất cả nhóm");
for (const line of groups.value.split("\n")) {
  const match = line.trim().match(/^https:\/\/(?:www\.)?facebook\.com\/groups\/([A-Za-z0-9._-]+)\/?$/);
  if (match) setGroupOption(`https://www.facebook.com/groups/${match[1]}/`);
}
updateResults();
void restoreHistory();
