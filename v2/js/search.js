import { supabase } from "./supabase.js";
import { escapeHtml, relativeTime } from "./ui.js";
import { loadPublicProfilesSafe, reportInternalError } from "./security-data.js";

const input = document.querySelector(".search-v2 input");
const host = document.querySelector(".search-v2");
let profiles = [];
let posts = [];
let timer = null;

function normalize(value = "") {
  return String(value).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
}

function ensurePanel() {
  if (!host) return null;
  let panel = document.querySelector("#searchResultsV2");
  if (panel) return panel;
  host.style.position = "relative";
  panel = document.createElement("div");
  panel.id = "searchResultsV2";
  panel.hidden = true;
  panel.style.cssText = "position:absolute;left:0;right:0;top:48px;z-index:180;max-height:440px;overflow:auto;padding:8px;border:1px solid var(--line);border-radius:14px;background:#fff;box-shadow:var(--shadow)";
  host.appendChild(panel);
  return panel;
}

async function loadIndex() {
  try {
    const [profileData, postResult] = await Promise.all([
      loadPublicProfilesSafe(),
      supabase.from("posts").select("id,author_id,content,created_at").order("created_at", { ascending: false }).limit(80)
    ]);
    profiles = profileData || [];
    if (!postResult.error) posts = postResult.data || [];
    else reportInternalError("search posts", postResult.error);
  } catch (error) {
    reportInternalError("search index", error);
    profiles = [];
    posts = [];
  }
}

function personRow(profile) {
  const name = profile.full_name || "Thành viên";
  return `<div style="display:flex;align-items:center;gap:9px;padding:9px;border-radius:10px"><span class="avatar-v2 avatar-sm">${profile.avatar_url ? `<img src="${escapeHtml(profile.avatar_url)}" alt="">` : escapeHtml(name.trim().split(/\s+/).at(-1)?.charAt(0)?.toUpperCase() || "?")}</span><span style="display:grid"><strong style="font-size:10px">${escapeHtml(name)}</strong><small style="font-size:8px;color:var(--muted)">${escapeHtml(profile.job_title || "Thành viên")}</small></span></div>`;
}

function postRow(post) {
  const author = profiles.find((item) => String(item.id) === String(post.author_id));
  const excerpt = String(post.content || "Bài viết có ảnh").replace(/\s+/g, " ").slice(0, 100);
  return `<button type="button" data-search-post-v2="${escapeHtml(post.id)}" style="width:100%;display:grid;gap:3px;padding:10px;border:0;border-radius:10px;background:transparent;text-align:left"><strong style="font-size:9px">${escapeHtml(author?.full_name || "Thành viên")} · ${relativeTime(post.created_at)}</strong><span style="font-size:9px;color:#4c5870;line-height:1.45">${escapeHtml(excerpt)}</span></button>`;
}

function render(query) {
  const panel = ensurePanel();
  if (!panel) return;
  const needle = normalize(query);
  if (needle.length < 2) {
    panel.hidden = true;
    panel.innerHTML = "";
    return;
  }

  const people = profiles.filter((profile) => normalize(`${profile.full_name || ""} ${profile.job_title || ""}`).includes(needle)).slice(0, 5);
  const matchedPosts = posts.filter((post) => normalize(post.content || "").includes(needle)).slice(0, 8);
  panel.innerHTML = `
    ${people.length ? `<div style="padding:6px 8px;color:var(--muted);font-size:8px;font-weight:800">THÀNH VIÊN</div>${people.map(personRow).join("")}` : ""}
    ${matchedPosts.length ? `<div style="padding:8px;color:var(--muted);font-size:8px;font-weight:800">BÀI VIẾT</div>${matchedPosts.map(postRow).join("")}` : ""}
    ${!people.length && !matchedPosts.length ? '<div class="empty-v2" style="padding:20px">Không tìm thấy kết quả.</div>' : ""}
  `;
  panel.hidden = false;
}

function bind() {
  if (!input) return;
  ensurePanel();
  input.setAttribute("aria-label", "Tìm kiếm trong Social 2.0");
  input.addEventListener("input", () => {
    clearTimeout(timer);
    timer = setTimeout(() => render(input.value), 120);
  });
  document.addEventListener("click", (event) => {
    const post = event.target.closest("[data-search-post-v2]");
    if (post) {
      location.hash = `#post-${post.dataset.searchPostV2}`;
      const panel = ensurePanel();
      if (panel) panel.hidden = true;
      input.value = "";
      return;
    }
    if (!event.target.closest(".search-v2")) {
      const panel = ensurePanel();
      if (panel) panel.hidden = true;
    }
  });
}

supabase.auth.onAuthStateChange((_event, session) => {
  if (session?.user) window.setTimeout(() => void loadIndex(), 0);
  else { profiles = []; posts = []; }
});
supabase.auth.getSession().then(({ data }) => { if (data.session?.user) void loadIndex(); });
bind();
