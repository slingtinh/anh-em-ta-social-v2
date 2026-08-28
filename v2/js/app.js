import {
  APP_VERSION,
  MAX_POST_IMAGES,
  MAX_POST_LENGTH,
  REACTIONS
} from "./config.js";
import { supabase } from "./supabase.js";
import { store, setStore } from "./store.js";
import * as api from "./api.js";
import {
  createLocalPreview,
  getPostImageUrls,
  optimizeImages,
  revokeLocalPreviews
} from "./media.js";
import { reportInternalError } from "./security-data.js";
import { $, $$, avatar, escapeHtml, relativeTime, toast } from "./ui.js";

let composerItems = [];
let editingPostId = null;
let editingExistingUrls = [];
let removedExistingUrls = [];

function profileById(id) {
  return store.profiles.find((item) => String(item.id) === String(id)) || null;
}

function departmentById(id) {
  return store.departments.find((item) => String(item.id) === String(id)) || null;
}

function currentUserCanManagePost(post) {
  return Boolean(
    post &&
    store.user &&
    (String(post.author_id) === String(store.user.id) || store.profile?.role === "admin")
  );
}

function normalizeData(raw) {
  const posts = raw.posts.map((post) => ({
    ...post,
    comments: raw.comments.filter((comment) => String(comment.post_id) === String(post.id)),
    reactions: raw.reactions.filter((reaction) => String(reaction.post_id) === String(post.id))
  }));
  return { ...raw, posts };
}

function setLoading(value) {
  setStore({ loading: value });
  document.body.classList.toggle("is-loading-v2", value);
}

function renderShellAuth() {
  const loggedIn = Boolean(store.user);
  $("#authGateV2")?.classList.toggle("hidden", loggedIn);
  $("#appShellV2")?.classList.toggle("hidden", !loggedIn);
}

function clearLoginForm() {
  const form = $("#loginFormV2");
  if (!form) return;
  form.reset();
  const emailInput = $("#loginEmailV2");
  const passwordInput = $("#loginPasswordV2");
  if (emailInput) emailInput.value = "";
  if (passwordInput) passwordInput.value = "";
}

function renderCurrentUser() {
  const profile = store.profile;
  const name = profile?.full_name || "Thành viên";
  const role = profile?.job_title || departmentById(profile?.department_id)?.name || "Thành viên";

  $$("[data-current-user-avatar]").forEach((el) => {
    el.innerHTML = avatar(profile, el.dataset.currentUserAvatar || "md");
  });
  $$("[data-current-user-name]").forEach((el) => { el.textContent = name; });
  $$("[data-current-user-role]").forEach((el) => { el.textContent = role; });
}

function reactionSummary(post) {
  if (!post.reactions.length) return "Chưa có cảm xúc";
  const counts = new Map();
  post.reactions.forEach((item) => {
    counts.set(item.reaction_type, (counts.get(item.reaction_type) || 0) + 1);
  });
  return [...counts.entries()]
    .map(([type, count]) => `${REACTIONS.find((r) => r.type === type)?.emoji || "👍"} ${count}`)
    .join(" · ");
}

function renderPostMedia(post) {
  const urls = getPostImageUrls(post);
  if (!urls.length) return "";

  return `<div class="media-grid-v2 media-count-${Math.min(urls.length, 4)}">
    ${urls.map((url, index) => `
      <a href="${escapeHtml(url)}" target="_blank" rel="noopener" aria-label="Mở ảnh ${index + 1}">
        <img src="${escapeHtml(url)}" alt="Ảnh bài viết ${index + 1}" loading="lazy" decoding="async">
      </a>
    `).join("")}
  </div>`;
}

function renderComment(comment) {
  const author = profileById(comment.author_id);
  return `<div class="comment-v2">
    ${avatar(author, "sm")}
    <div class="comment-bubble-v2">
      <strong>${escapeHtml(author?.full_name || "Thành viên")}</strong>
      <p>${escapeHtml(comment.content || "").replace(/\n/g, "<br>")}</p>
      <span>${relativeTime(comment.created_at)}</span>
    </div>
  </div>`;
}

function renderPost(post) {
  const author = profileById(post.author_id);
  const dept = departmentById(author?.department_id);
  const ownReaction = post.reactions.find((item) => item.user_id === store.user?.id);
  const canManage = currentUserCanManagePost(post);

  return `<article class="post-card-v2" data-post-id="${escapeHtml(post.id)}" id="post-${escapeHtml(post.id)}">
    <header class="post-head-v2">
      ${avatar(author)}
      <div class="post-author-v2">
        <strong>${escapeHtml(author?.full_name || "Thành viên")}</strong>
        <span>${escapeHtml(author?.job_title || dept?.name || "Thành viên")} · ${relativeTime(post.created_at)} · ${post.audience_type === "department" ? "👥 Phòng ban" : "🌐 Công ty"}</span>
      </div>
      <div class="post-menu-wrap-v2">
        <button class="icon-btn-v2" type="button" data-post-menu-toggle="${post.id}" aria-label="Tùy chọn bài viết" aria-expanded="false">•••</button>
        <div class="post-menu-v2" data-post-menu="${post.id}" hidden>
          <button type="button" data-copy-post="${post.id}">📋 Sao chép nội dung</button>
          <button type="button" data-share-post="${post.id}">↗ Sao chép liên kết</button>
          ${canManage ? `<button type="button" data-edit-post="${post.id}">✏️ Chỉnh sửa</button>` : ""}
          ${canManage ? `<button class="danger" type="button" data-delete-post="${post.id}">🗑️ Xóa bài viết</button>` : ""}
        </div>
      </div>
    </header>
    ${post.content ? `<div class="post-copy-v2">${escapeHtml(post.content).replace(/\n/g, "<br>")}</div>` : ""}
    ${renderPostMedia(post)}
    <div class="post-stats-v2"><span>${reactionSummary(post)}</span><span>${post.comments.length ? `${post.comments.length} bình luận` : ""}</span></div>
    <div class="post-actions-v2">
      <div class="reaction-picker-v2">
        <button class="post-action-v2 ${ownReaction ? "active" : ""}" type="button">${REACTIONS.find((r) => r.type === ownReaction?.reaction_type)?.emoji || "👍"} Cảm xúc</button>
        <div class="reaction-menu-v2">
          ${REACTIONS.map((reaction) => `<button type="button" data-react-post="${post.id}" data-reaction="${reaction.type}" title="${reaction.label}">${reaction.emoji}</button>`).join("")}
        </div>
      </div>
      <button class="post-action-v2" type="button" data-focus-comment="${post.id}">💬 Bình luận</button>
      <button class="post-action-v2" type="button" data-share-post="${post.id}">↗ Chia sẻ</button>
    </div>
    <div class="comments-v2">${post.comments.slice(-4).map(renderComment).join("")}</div>
    <form class="comment-form-v2" data-comment-form="${post.id}">
      ${avatar(store.profile, "sm")}
      <input name="content" maxlength="500" autocomplete="off" placeholder="Viết bình luận..." aria-label="Viết bình luận">
      <button type="submit">Gửi</button>
    </form>
  </article>`;
}

function renderFeed() {
  const container = $("#feedV2");
  if (!container) return;
  if (!store.posts.length) {
    container.innerHTML = `<div class="empty-v2"><strong>Feed đang trống</strong><span>Hãy đăng bài đầu tiên cho mọi người.</span></div>`;
    return;
  }
  container.innerHTML = store.posts.map(renderPost).join("");
}

function renderPeople() {
  const container = $("#peopleListV2");
  if (!container) return;
  container.innerHTML = store.profiles.slice(0, 10).map((profile) => `
    <div class="person-row-v2">
      ${avatar(profile, "sm")}
      <div><strong>${escapeHtml(profile.full_name || "Thành viên")}</strong><span>${escapeHtml(profile.job_title || departmentById(profile.department_id)?.name || "")}</span></div>
    </div>
  `).join("");
}

function notificationText(item) {
  const actor = profileById(item.actor_id);
  const name = actor?.full_name || "Một thành viên";
  if (item.notification_type === "comment") return `${name} đã bình luận bài viết của bạn.`;
  if (item.notification_type === "reaction") return `${name} đã gửi cảm xúc cho bài viết của bạn.`;
  return `${name} có hoạt động mới.`;
}

function renderNotifications() {
  const unread = store.notifications.filter((item) => !item.is_read).length;
  const badge = $("#notificationBadgeV2");
  if (badge) {
    badge.textContent = unread > 99 ? "99+" : String(unread);
    badge.hidden = unread === 0;
  }
  const container = $("#notificationsV2");
  if (!container) return;
  container.innerHTML = store.notifications.slice(0, 20).map((item) => `
    <button class="notification-row-v2 ${item.is_read ? "" : "unread"}" type="button" data-notification-id="${item.id}">
      <span class="notification-dot-v2"></span>
      <span>${escapeHtml(notificationText(item))}<small>${relativeTime(item.created_at)}</small></span>
    </button>
  `).join("") || `<div class="empty-v2">Chưa có thông báo.</div>`;
}

function renderAll() {
  renderShellAuth();
  if (!store.user) return;
  renderCurrentUser();
  renderFeed();
  renderPeople();
  renderNotifications();
  const version = $("#versionV2");
  if (version) version.textContent = `Social ${APP_VERSION}`;
}

async function refresh() {
  if (!store.user) return;
  setLoading(true);
  try {
    const raw = await api.loadBootstrapData();
    const data = normalizeData(raw);
    setStore(data);
    setStore({
      profile: data.profiles.find((item) => item.id === store.user.id) || store.profile
    });
    renderAll();
  } catch (error) {
    reportInternalError("feed refresh", error);
    toast("Không thể tải dữ liệu Social 2.0.", "error");
  } finally {
    setLoading(false);
  }
}

async function enterSession(session) {
  const user = session?.user || null;
  setStore({ session, user });
  if (!user) {
    setStore({ profile: null, profiles: [], departments: [], posts: [], notifications: [] });
    clearLoginForm();
    renderAll();
    return;
  }

  try {
    setStore({ profile: await api.loadProfile(user.id) });
    await refresh();
  } catch (error) {
    reportInternalError("account bootstrap", error);
    toast("Không thể khởi tạo tài khoản.", "error");
  }
}

function updateComposerHeading() {
  const title = $("#composerTitleV2");
  const eyebrow = $("#composerEyebrowV2");
  const submit = $("#composerSubmitV2");
  if (title) title.textContent = editingPostId ? "Chỉnh sửa bài viết" : "Chia sẻ với mọi người";
  if (eyebrow) eyebrow.textContent = editingPostId ? "CHỈNH SỬA" : "TẠO BÀI VIẾT";
  if (submit) submit.textContent = editingPostId ? "Lưu thay đổi" : "Đăng bài";
}

function renderComposerPreview() {
  const preview = $("#composerPreviewV2");
  if (!preview) return;

  const existing = editingExistingUrls.filter((url) => !removedExistingUrls.includes(url));
  const items = [
    ...existing.map((url) => ({ type: "existing", url })),
    ...composerItems.map((item) => ({ type: "new", url: item.previewUrl }))
  ];

  preview.innerHTML = items.map((item, index) => `
    <div class="composer-preview-item-v2">
      <img src="${escapeHtml(item.url)}" alt="Ảnh xem trước ${index + 1}">
      <button type="button" data-remove-composer-image="${index}" data-image-kind="${item.type}" aria-label="Bỏ ảnh">×</button>
    </div>
  `).join("");

  preview.dataset.count = String(items.length);
}

function resetComposerState() {
  revokeLocalPreviews(composerItems);
  composerItems = [];
  editingPostId = null;
  editingExistingUrls = [];
  removedExistingUrls = [];
  const form = $("#composerFormV2");
  form?.reset();
  const count = $("#composerCountV2");
  if (count) count.textContent = `0/${MAX_POST_LENGTH}`;
  renderComposerPreview();
  updateComposerHeading();
}

function openComposer(post = null) {
  resetComposerState();

  if (post) {
    editingPostId = post.id;
    editingExistingUrls = getPostImageUrls(post);
    const text = $("#composerTextV2");
    const audience = $("#composerAudienceV2");
    if (text) text.value = post.content || "";
    if (audience) audience.value = post.audience_type === "department" ? "department" : "company";
    const count = $("#composerCountV2");
    if (count) count.textContent = `${(post.content || "").length}/${MAX_POST_LENGTH}`;
    renderComposerPreview();
    updateComposerHeading();
  }

  $("#composerV2")?.classList.add("open");
  $("#composerV2")?.setAttribute("aria-hidden", "false");
  setTimeout(() => $("#composerTextV2")?.focus(), 40);
}

function closeComposer() {
  $("#composerV2")?.classList.remove("open");
  $("#composerV2")?.setAttribute("aria-hidden", "true");
  resetComposerState();
}

async function selectComposerImages(fileList) {
  const incoming = [...(fileList || [])];
  if (!incoming.length) return;

  const currentCount = editingExistingUrls.filter((url) => !removedExistingUrls.includes(url)).length + composerItems.length;
  if (currentCount + incoming.length > MAX_POST_IMAGES) {
    toast(`Mỗi bài tối đa ${MAX_POST_IMAGES} ảnh.`, "error");
    return;
  }

  try {
    const input = $("#composerImageV2");
    if (input) input.disabled = true;
    toast("Đang tối ưu ảnh...", "info");
    const optimized = await optimizeImages(incoming);
    composerItems.push(...optimized.map(createLocalPreview));
    renderComposerPreview();
    toast(`Đã chuẩn bị ${optimized.length} ảnh.`, "success");
  } catch (error) {
    reportInternalError("post image processing", error);
    toast("Không thể xử lý ảnh.", "error");
  } finally {
    const input = $("#composerImageV2");
    if (input) {
      input.disabled = false;
      input.value = "";
    }
  }
}

async function submitPost(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const content = form.content.value.trim();
  const keptExisting = editingExistingUrls.filter((url) => !removedExistingUrls.includes(url));

  if (!content && !keptExisting.length && !composerItems.length) {
    return toast("Nhập nội dung hoặc chọn ảnh.", "error");
  }

  if (form.audience.value === "department" && !store.profile?.department_id) {
    return toast("Tài khoản chưa được gán phòng ban.", "error");
  }

  const button = form.querySelector("button[type=submit]");
  button.disabled = true;

  try {
    const uploadedUrls = composerItems.length
      ? await api.uploadPostImages(store.user.id, composerItems.map((item) => item.file))
      : [];
    const finalUrls = [...keptExisting, ...uploadedUrls].slice(0, MAX_POST_IMAGES);

    const payload = {
      content,
      audience_type: form.audience.value === "department" ? "department" : "company",
      department_id: form.audience.value === "department" ? store.profile?.department_id || null : null,
      image_url: finalUrls[0] || null,
      image_urls: finalUrls
    };

    if (editingPostId) {
      await api.updatePost(editingPostId, payload);
      if (removedExistingUrls.length) {
        try {
          await api.removePostImages(removedExistingUrls, store.user.id);
        } catch (storageError) {
          reportInternalError("old post image cleanup", storageError);
        }
      }
      toast("Đã cập nhật bài viết.", "success");
    } else {
      await api.createPost({ ...payload, author_id: store.user.id });
      toast("Đã đăng bài.", "success");
    }

    closeComposer();
    await refresh();
  } catch (error) {
    reportInternalError("post save", error);
    toast("Không thể lưu bài viết.", "error");
  } finally {
    button.disabled = false;
  }
}

async function deletePost(post) {
  if (!post || !currentUserCanManagePost(post)) return;
  if (!window.confirm("Xóa bài viết này? Hành động này không thể hoàn tác.")) return;

  try {
    const urls = getPostImageUrls(post);
    await api.deletePost(post.id);
    try {
      await api.removePostImages(urls, post.author_id);
    } catch (storageError) {
      reportInternalError("post image cleanup", storageError);
    }
    toast("Đã xóa bài viết.", "success");
    await refresh();
  } catch (error) {
    reportInternalError("post delete", error);
    toast("Không thể xóa bài viết.", "error");
  }
}

function closePostMenus(exceptId = null) {
  $$('[data-post-menu]').forEach((menu) => {
    if (exceptId && String(menu.dataset.postMenu) === String(exceptId)) return;
    menu.hidden = true;
  });
  $$('[data-post-menu-toggle]').forEach((button) => {
    if (exceptId && String(button.dataset.postMenuToggle) === String(exceptId)) return;
    button.setAttribute("aria-expanded", "false");
  });
}

async function handleDynamicClick(event) {
  const menuToggle = event.target.closest("[data-post-menu-toggle]");
  if (menuToggle) {
    const id = menuToggle.dataset.postMenuToggle;
    const menu = $(`[data-post-menu="${CSS.escape(id)}"]`);
    const willOpen = Boolean(menu?.hidden);
    closePostMenus(id);
    if (menu) menu.hidden = !willOpen;
    menuToggle.setAttribute("aria-expanded", String(willOpen));
    return;
  }

  const removeImage = event.target.closest("[data-remove-composer-image]");
  if (removeImage) {
    const index = Number(removeImage.dataset.removeComposerImage);
    if (removeImage.dataset.imageKind === "existing") {
      const activeExisting = editingExistingUrls.filter((url) => !removedExistingUrls.includes(url));
      if (activeExisting[index]) removedExistingUrls.push(activeExisting[index]);
    } else {
      const existingCount = editingExistingUrls.filter((url) => !removedExistingUrls.includes(url)).length;
      const newIndex = index - existingCount;
      const item = composerItems[newIndex];
      if (item?.previewUrl) URL.revokeObjectURL(item.previewUrl);
      composerItems.splice(newIndex, 1);
    }
    renderComposerPreview();
    return;
  }

  const edit = event.target.closest("[data-edit-post]");
  if (edit) {
    const post = store.posts.find((item) => String(item.id) === String(edit.dataset.editPost));
    closePostMenus();
    if (post) openComposer(post);
    return;
  }

  const del = event.target.closest("[data-delete-post]");
  if (del) {
    const post = store.posts.find((item) => String(item.id) === String(del.dataset.deletePost));
    closePostMenus();
    await deletePost(post);
    return;
  }

  const copy = event.target.closest("[data-copy-post]");
  if (copy) {
    const post = store.posts.find((item) => String(item.id) === String(copy.dataset.copyPost));
    if (post) {
      try {
        await navigator.clipboard.writeText(post.content || "");
        toast("Đã sao chép nội dung.", "success");
      } catch {
        toast("Không thể sao chép nội dung.", "error");
      }
    }
    closePostMenus();
    return;
  }

  const react = event.target.closest("[data-react-post]");
  if (react) {
    const post = store.posts.find((item) => String(item.id) === String(react.dataset.reactPost));
    if (!post) return;
    try {
      await api.toggleReaction({
        postId: post.id,
        userId: store.user.id,
        reactionType: react.dataset.reaction,
        existing: post.reactions.find((item) => item.user_id === store.user.id)
      });
      await refresh();
    } catch (error) {
      reportInternalError("reaction update", error);
      toast("Không thể gửi cảm xúc.", "error");
    }
    return;
  }

  const focus = event.target.closest("[data-focus-comment]");
  if (focus) {
    $(`[data-comment-form="${CSS.escape(focus.dataset.focusComment)}"] input`)?.focus();
    return;
  }

  const share = event.target.closest("[data-share-post]");
  if (share) {
    const url = `${location.origin}${location.pathname}#post-${share.dataset.sharePost}`;
    try {
      await navigator.clipboard.writeText(url);
      toast("Đã sao chép liên kết.", "success");
    } catch {
      toast("Không thể sao chép liên kết.", "error");
    }
    closePostMenus();
    return;
  }

  const notification = event.target.closest("[data-notification-id]");
  if (notification) {
    try {
      await api.markNotificationRead(notification.dataset.notificationId);
      await refresh();
    } catch (error) {
      reportInternalError("notification update", error);
      toast("Không thể cập nhật thông báo.", "error");
    }
    return;
  }

  if (!event.target.closest(".post-menu-wrap-v2")) closePostMenus();
}

async function handleDynamicSubmit(event) {
  const form = event.target.closest("[data-comment-form]");
  if (!form) return;
  event.preventDefault();

  const input = form.elements.content;
  const content = input.value.trim();
  if (!content) return;

  input.disabled = true;
  try {
    await api.createComment({
      post_id: form.dataset.commentForm,
      author_id: store.user.id,
      content
    });
    input.value = "";
    await refresh();
  } catch (error) {
    reportInternalError("comment create", error);
    toast("Không thể gửi bình luận.", "error");
  } finally {
    input.disabled = false;
  }
}

function bindStaticEvents() {
  $("#loginFormV2")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const button = form.querySelector("button[type=submit]");
    const emailInput = $("#loginEmailV2");
    const passwordInput = $("#loginPasswordV2");
    let email = String(emailInput?.value || "").trim();
    let password = String(passwordInput?.value || "");
    clearLoginForm();
    button.disabled = true;
    try {
      await api.signIn(email, password);
    } catch (error) {
      reportInternalError("login", error);
      toast("Không thể đăng nhập. Kiểm tra thông tin và thử lại.", "error");
    } finally {
      email = "";
      password = "";
      clearLoginForm();
      button.disabled = false;
    }
  });

  $$("[data-open-composer]").forEach((button) => {
    button.addEventListener("click", () => openComposer());
  });
  $$("[data-close-composer]").forEach((button) => {
    button.addEventListener("click", closeComposer);
  });

  $("#composerFormV2")?.addEventListener("submit", submitPost);
  $("#composerTextV2")?.addEventListener("input", (event) => {
    const counter = $("#composerCountV2");
    if (counter) counter.textContent = `${event.target.value.length}/${MAX_POST_LENGTH}`;
  });
  $("#composerImageV2")?.addEventListener("change", (event) => {
    void selectComposerImages(event.target.files);
  });

  $("#logoutV2")?.addEventListener("click", () => {
    api.signOut().catch((error) => {
      reportInternalError("logout", error);
      toast("Không thể đăng xuất. Vui lòng thử lại.", "error");
    });
  });
  $("#notificationToggleV2")?.addEventListener("click", () => {
    $("#notificationPanelV2")?.classList.toggle("open");
  });

  document.addEventListener("click", handleDynamicClick);
  document.addEventListener("submit", handleDynamicSubmit);
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      closePostMenus();
      if ($("#composerV2")?.classList.contains("open")) closeComposer();
    }
  });
}

async function boot() {
  clearLoginForm();
  bindStaticEvents();
  window.addEventListener("pageshow", clearLoginForm);
  window.addEventListener("pagehide", clearLoginForm);
  supabase.auth.onAuthStateChange((_event, session) => void enterSession(session));
  await enterSession(await api.getSession());

  if (location.hash.startsWith("#post-")) {
    setTimeout(() => document.querySelector(location.hash)?.scrollIntoView({ behavior: "smooth", block: "center" }), 250);
  }
}

void boot().catch((error) => {
  reportInternalError("application bootstrap", error);
  clearLoginForm();
  toast("Không thể khởi động Social 2.0. Vui lòng tải lại trang.", "error");
});
