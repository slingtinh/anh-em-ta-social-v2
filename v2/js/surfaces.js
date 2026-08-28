import { supabase } from "./supabase.js";
import { avatar, escapeHtml, relativeTime, toast } from "./ui.js";
import {
  clearV2LocalState,
  loadAdminProfilesSafe,
  loadCurrentProfileSafe,
  loadPublicProfilesSafe,
  reportInternalError
} from "./security-data.js";

const state = {
  user: null,
  profile: null,
  profiles: [],
  publicProfiles: [],
  departments: [],
  isAdmin: false,
  identityLoaded: false,
  route: "feed"
};

const $ = (selector) => document.querySelector(selector);
const UTILITY_ROUTES = new Set(["saved", "profile", "people", "admin"]);
const savedPostsByUser = new Map();

function ensureStyles() {
  if (document.querySelector('link[href="./surfaces-v2.css"]')) return;
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = "./surfaces-v2.css";
  document.head.appendChild(link);
}

function ensureView() {
  let view = $("#utilityViewV2");
  if (view) return view;
  const shell = $("#appShellV2");
  if (!shell) return null;
  view = document.createElement("section");
  view.id = "utilityViewV2";
  view.className = "utility-view-v2";
  view.hidden = true;
  const bottom = shell.querySelector(".bottom-nav-v2");
  shell.insertBefore(view, bottom || null);
  return view;
}

function departmentName(id) {
  return state.departments.find((item) => String(item.id) === String(id))?.name || "";
}

function savedBucketKey() {
  return String(state.user?.id || "guest");
}

function savedIds() {
  return [...(savedPostsByUser.get(savedBucketKey()) || [])];
}

function setSavedIds(ids) {
  savedPostsByUser.set(savedBucketKey(), [...new Set(ids.map(String))]);
}

function isSaved(postId) {
  return savedIds().includes(String(postId));
}

function syncSaveButtons(root = document) {
  root.querySelectorAll?.("[data-post-id]").forEach((post) => {
    const id = post.dataset.postId;
    const menu = post.querySelector("[data-post-menu]");
    if (!id || !menu) return;
    let button = menu.querySelector("[data-save-post-v2]");
    if (!button) {
      button = document.createElement("button");
      button.type = "button";
      button.dataset.savePostV2 = id;
      menu.prepend(button);
    }
    const saved = isSaved(id);
    button.classList.toggle("save-post-v2", true);
    button.classList.toggle("saved", saved);
    button.textContent = saved ? "★ Bỏ lưu" : "☆ Lưu bài viết";
  });
}

function toggleSaved(postId) {
  const ids = savedIds();
  const value = String(postId);
  const next = ids.includes(value) ? ids.filter((id) => id !== value) : [value, ...ids];
  setSavedIds(next);
  syncSaveButtons();
  toast(next.includes(value) ? "Đã lưu bài viết." : "Đã bỏ lưu bài viết.", "success");
  if (state.route === "saved") void renderRoute("saved");
}

async function loadIdentity(user) {
  state.identityLoaded = false;
  state.user = user || null;
  state.profile = null;
  state.profiles = [];
  state.publicProfiles = [];
  state.departments = [];
  state.isAdmin = false;

  if (!user) {
    state.identityLoaded = true;
    syncAdminNav();
    return;
  }

  const [profile, publicProfiles, departmentResult] = await Promise.all([
    loadCurrentProfileSafe(),
    loadPublicProfilesSafe(),
    supabase.from("departments").select("id,name").order("name")
  ]);
  if (departmentResult.error) throw departmentResult.error;

  state.profile = profile || null;
  state.publicProfiles = publicProfiles || [];
  state.departments = departmentResult.data || [];
  state.isAdmin = String(state.profile?.role || "").toLowerCase() === "admin";

  if (state.isAdmin) {
    state.profiles = await loadAdminProfilesSafe();
  } else if (state.profile) {
    state.profiles = [state.profile];
  }

  state.identityLoaded = true;
  syncAdminNav();
  syncSaveButtons();
}

function syncAdminNav() {
  const nav = $(".nav-v2");
  if (!nav) return;
  let link = nav.querySelector('a[href="#admin"]');
  if (state.isAdmin && !link) {
    link = document.createElement("a");
    link.href = "#admin";
    link.innerHTML = "⚙ <span>Quản trị</span>";
    nav.appendChild(link);
  }
  if (link) link.hidden = !state.isAdmin;
}

function utilityHeader(title, description) {
  return `<header class="utility-head-v2"><div><h2>${escapeHtml(title)}</h2><p>${escapeHtml(description)}</p></div></header>`;
}

function renderWaiting(view, title) {
  view.innerHTML = `${utilityHeader(title, "Đang xác thực quyền truy cập...")}<div class="utility-card-v2"><div class="empty-v2">Đang tải...</div></div>`;
}

async function renderSaved(view) {
  const ids = savedIds();
  view.innerHTML = `${utilityHeader("Đã lưu", "Bài viết bạn đánh dấu trên thiết bị này.")}<div class="utility-card-v2"><div class="utility-list-v2" id="savedListV2"><div class="empty-v2">Đang tải...</div></div></div>`;
  const list = $("#savedListV2");
  if (!ids.length) {
    list.innerHTML = `<div class="empty-v2"><strong>Chưa có bài đã lưu</strong><span>Mở menu ••• của bài viết và chọn “Lưu bài viết”.</span></div>`;
    return;
  }

  const { data, error } = await supabase
    .from("posts")
    .select("id,author_id,content,created_at")
    .in("id", ids);
  if (error) throw error;
  const posts = (data || []).sort((a, b) => ids.indexOf(String(a.id)) - ids.indexOf(String(b.id)));
  const authorById = new Map(state.publicProfiles.map((author) => [String(author.id), author]));

  list.innerHTML = posts.map((post) => {
    const author = authorById.get(String(post.author_id));
    return `<article class="utility-saved-v2"><div><strong>${escapeHtml(author?.full_name || "Thành viên")}</strong><small>${relativeTime(post.created_at)}</small><p>${escapeHtml(post.content || "(Bài viết có ảnh)")}</p></div><button class="icon-btn-v2" type="button" data-remove-saved-v2="${escapeHtml(post.id)}" title="Bỏ lưu" aria-label="Bỏ lưu bài viết">★</button></article>`;
  }).join("") || `<div class="empty-v2">Các bài đã lưu không còn khả dụng.</div>`;
}

function renderProfile(view) {
  if (!state.identityLoaded) return renderWaiting(view, "Hồ sơ của tôi");
  const profile = state.profile;
  view.innerHTML = `${utilityHeader("Hồ sơ của tôi", "Chỉ hiển thị thông tin hồ sơ cần cho mạng xã hội nội bộ.")}<div class="utility-card-v2 utility-profile-v2">${avatar(profile, "md")}<div><h3>${escapeHtml(profile?.full_name || "Thành viên")}</h3><p>${escapeHtml(profile?.job_title || departmentName(profile?.department_id) || "Thành viên")}</p>${state.isAdmin ? '<span class="admin-pill-v2">QUẢN TRỊ VIÊN</span>' : ""}<div style="margin-top:14px"><button class="primary-btn-v2 compact" type="button" data-profile-logout-v2>Đăng xuất</button></div></div></div>`;
}

function renderPeople(view) {
  if (!state.identityLoaded) return renderWaiting(view, "Danh sách nhân viên");
  if (!state.isAdmin) {
    location.hash = "#feed";
    return;
  }
  view.innerHTML = `${utilityHeader("Danh sách nhân viên", "Chỉ quản trị viên được truy cập; dữ liệu cá nhân nhạy cảm không được tải xuống trình duyệt.")}<div class="utility-card-v2"><div class="utility-list-v2">${state.profiles.map((profile) => `<div class="utility-person-v2">${avatar(profile, "sm")}<div><strong>${escapeHtml(profile.full_name || "Thành viên")}</strong><small>${escapeHtml(profile.job_title || departmentName(profile.department_id) || "")}</small></div>${String(profile.role || "").toLowerCase() === "admin" ? '<span class="admin-pill-v2">ADMIN</span>' : ""}</div>`).join("")}</div></div>`;
}

async function renderAdmin(view) {
  if (!state.identityLoaded) return renderWaiting(view, "Trung tâm quản trị");
  if (!state.isAdmin) {
    location.hash = "#feed";
    return;
  }
  view.innerHTML = `${utilityHeader("Trung tâm quản trị", "Tổng quan an toàn; mọi quyền nhạy cảm phải được xác thực ở database/RPC.")}<div class="utility-grid-v2" id="adminStatsV2"><div class="utility-stat-v2"><strong>…</strong><span>Thành viên</span></div><div class="utility-stat-v2"><strong>…</strong><span>Bài viết</span></div><div class="utility-stat-v2"><strong>…</strong><span>Phòng ban</span></div></div><div class="utility-card-v2" style="margin-top:14px"><strong>Quyền truy cập</strong><p class="muted-v2" style="font-size:10px;line-height:1.6">Giao diện không phải lớp bảo mật. Tất cả thao tác quản trị phải qua RLS/RPC có kiểm tra quyền.</p></div>`;
  const [posts, departments] = await Promise.all([
    supabase.from("posts").select("id", { count: "exact", head: true }),
    supabase.from("departments").select("id", { count: "exact", head: true })
  ]);
  const counts = [state.profiles.length, posts.count ?? 0, departments.count ?? state.departments.length];
  const stats = $("#adminStatsV2");
  if (!stats) return;
  stats.innerHTML = [
    [counts[0], "Thành viên"],
    [counts[1], "Bài viết"],
    [counts[2], "Phòng ban"]
  ].map(([count, label]) => `<div class="utility-stat-v2"><strong>${Number(count || 0)}</strong><span>${escapeHtml(label)}</span></div>`).join("");
}

async function renderRoute(route) {
  state.route = route;
  const view = ensureView();
  if (!view || !UTILITY_ROUTES.has(route)) return;
  view.hidden = false;
  try {
    if (route === "saved") await renderSaved(view);
    else if (route === "profile") renderProfile(view);
    else if (route === "people") renderPeople(view);
    else if (route === "admin") await renderAdmin(view);
  } catch (error) {
    reportInternalError("utility view", error);
    view.innerHTML = `${utilityHeader("Không thể tải nội dung", "Dữ liệu hiện chưa khả dụng.")}<div class="utility-card-v2"><div class="empty-v2">Không thể tải dữ liệu. Vui lòng thử lại.</div></div>`;
  }
}

function hideUtilityForOtherRoute(route) {
  const view = ensureView();
  if (view && !UTILITY_ROUTES.has(route)) view.hidden = true;
}

function bind() {
  ensureStyles();
  ensureView();

  document.addEventListener("click", (event) => {
    const save = event.target.closest("[data-save-post-v2]");
    if (save) {
      event.preventDefault();
      event.stopPropagation();
      toggleSaved(save.dataset.savePostV2);
      return;
    }
    const remove = event.target.closest("[data-remove-saved-v2]");
    if (remove) {
      toggleSaved(remove.dataset.removeSavedV2);
      return;
    }
    const logout = event.target.closest("[data-profile-logout-v2]");
    if (logout) {
      const userId = state.user?.id || null;
      logout.disabled = true;
      void supabase.auth.signOut()
        .then(({ error }) => {
          if (error) throw error;
          if (userId) savedPostsByUser.delete(String(userId));
          clearV2LocalState(userId);
          location.hash = "#feed";
        })
        .catch((error) => {
          reportInternalError("logout", error);
          logout.disabled = false;
          toast("Không thể đăng xuất. Vui lòng thử lại.", "error");
        });
    }
  }, true);

  const feed = $("#feedV2");
  if (feed) new MutationObserver(() => syncSaveButtons(feed)).observe(feed, { childList: true, subtree: true });

  window.addEventListener("social-v2:route", (event) => {
    const route = event.detail?.name || "feed";
    hideUtilityForOtherRoute(route);
    void renderRoute(route);
  });

  supabase.auth.onAuthStateChange((_event, session) => {
    const previousUserId = state.user?.id || null;
    if (!session?.user) {
      if (previousUserId) savedPostsByUser.delete(String(previousUserId));
      clearV2LocalState(previousUserId);
    }
    window.setTimeout(() => void loadIdentity(session?.user || null)
      .then(() => renderRoute(state.route))
      .catch((error) => reportInternalError("identity auth change", error)), 0);
  });

  void supabase.auth.getSession()
    .then(({ data }) => loadIdentity(data.session?.user || null))
    .then(() => renderRoute(state.route))
    .catch((error) => reportInternalError("identity bootstrap", error));
}

bind();
