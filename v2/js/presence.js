import { supabase } from "./supabase.js";
import { escapeHtml } from "./ui.js";
import { loadPublicProfilesSafe, reportInternalError } from "./security-data.js";

const state = { user: null, profiles: [], onlineIds: new Set(), channel: null, timer: null, observer: null, rendering: false };
const $ = (selector) => document.querySelector(selector);

function initials(name = "") {
  return String(name).trim().split(/\s+/).slice(-2).map((part) => part.charAt(0).toUpperCase()).join("") || "?";
}

function observeContainer() {
  const container = $("#peopleListV2");
  if (!container || state.observer) return;
  state.observer = new MutationObserver(() => {
    if (state.rendering || !state.user) return;
    queueMicrotask(render);
  });
  state.observer.observe(container, { childList: true });
}

function render() {
  const container = $("#peopleListV2");
  if (!container || !state.user || state.rendering) return;
  state.rendering = true;
  state.observer?.disconnect();
  try {
    const online = state.profiles.filter((profile) => state.onlineIds.has(String(profile.id)));
    const sorted = online.sort((a, b) => {
      if (String(a.id) === String(state.user.id)) return -1;
      if (String(b.id) === String(state.user.id)) return 1;
      return String(a.full_name || "").localeCompare(String(b.full_name || ""), "vi");
    }).slice(0, 10);

    container.innerHTML = sorted.map((profile) => {
      const name = profile.full_name || "Thành viên";
      const avatar = profile.avatar_url
        ? `<span class="avatar-v2 avatar-sm"><img src="${escapeHtml(profile.avatar_url)}" alt="${escapeHtml(name)}" loading="lazy"></span>`
        : `<span class="avatar-v2 avatar-sm">${escapeHtml(initials(name))}</span>`;
      return `<div class="person-row-v2" data-online-user-v2="${escapeHtml(profile.id)}">${avatar}<div><strong>${escapeHtml(name)}${String(profile.id) === String(state.user.id) ? " · Bạn" : ""}</strong><span>${escapeHtml(profile.job_title || "Đang hoạt động")}</span></div><i aria-label="Đang online" title="Đang online" style="width:7px;height:7px;border-radius:50%;background:#18a66a;margin-left:auto"></i></div>`;
    }).join("") || `<div class="empty-v2"><strong>Chưa thấy ai online</strong><span>Trạng thái sẽ cập nhật realtime.</span></div>`;
  } finally {
    state.rendering = false;
    state.observer?.observe(container, { childList: true });
  }
}

async function stop() {
  if (state.channel) {
    try { await supabase.removeChannel(state.channel); } catch {}
  }
  state.channel = null;
  state.onlineIds.clear();
  if (state.timer) clearInterval(state.timer);
  state.timer = null;
}

async function start(user) {
  await stop();
  state.user = user || null;
  state.profiles = [];
  if (!user) return;

  try {
    state.profiles = await loadPublicProfilesSafe();
  } catch (error) {
    reportInternalError("presence profiles", error);
    return;
  }
  render();

  const channel = supabase.channel("social-v2-feed-presence", {
    config: { presence: { key: user.id } }
  });
  const sync = () => {
    state.onlineIds = new Set(Object.keys(channel.presenceState()).map(String));
    render();
  };
  channel
    .on("presence", { event: "sync" }, sync)
    .on("presence", { event: "join" }, sync)
    .on("presence", { event: "leave" }, sync)
    .subscribe(async (status) => {
      if (status === "SUBSCRIBED") {
        const profile = state.profiles.find((item) => String(item.id) === String(user.id));
        await channel.track({ user_id: user.id, full_name: profile?.full_name || "", online_at: new Date().toISOString() });
      }
    });
  state.channel = channel;

  state.timer = setInterval(render, 8000);
}

observeContainer();
supabase.auth.onAuthStateChange((_event, session) => {
  window.setTimeout(() => void start(session?.user || null), 0);
});
supabase.auth.getSession().then(({ data }) => start(data.session?.user || null));
