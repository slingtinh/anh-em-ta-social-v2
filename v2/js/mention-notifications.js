import { supabase } from "./supabase.js";
import { escapeHtml, relativeTime } from "./ui.js";
import { loadPublicProfilesSafe, reportInternalError } from "./security-data.js";

let currentUser = null;
let mentions = [];
let profiles = new Map();
let channel = null;
let rendering = false;
let notificationsObserver = null;

const $ = (selector) => document.querySelector(selector);

function contextLabel(item) {
  if (item.context_type === "post") return "bài viết";
  if (item.context_type === "comment") return "bình luận";
  if (item.context_type === "room_message") return "trò chuyện";
  return "nội dung";
}

function actorName(item) {
  return profiles.get(String(item.actor_id))?.full_name || "Một thành viên";
}

function renderMentionRows() {
  const container = $("#notificationsV2");
  if (!container || rendering) return;

  rendering = true;
  notificationsObserver?.disconnect();
  try {
    container.querySelector("#mentionNotificationsV2")?.remove();
    if (!mentions.length) {
      updateBadge();
      return;
    }

    const wrap = document.createElement("div");
    wrap.id = "mentionNotificationsV2";
    wrap.className = "mention-notifications-v2";
    wrap.innerHTML = mentions.map((item) => {
      const all = item.mention_kind === "all";
      const name = actorName(item);
      return `
        <button class="notification-row-v2 mention-notification-v2 ${item.is_read ? "" : "unread"}" type="button" data-mention-notification-v2="${escapeHtml(item.id)}" data-context-type-v2="${escapeHtml(item.context_type || "")}">
          <span class="mention-notification-icon-v2">@</span>
          <span>
            <strong>${escapeHtml(all ? "Nhắc mọi người" : "Bạn được nhắc tên")}</strong>
            <span>${escapeHtml(name)} đã nhắc bạn${all ? " bằng @all" : ""} trong ${escapeHtml(contextLabel(item))}.</span>
            ${item.excerpt ? `<em>${escapeHtml(item.excerpt)}</em>` : ""}
            <small>${relativeTime(item.created_at)}</small>
          </span>
        </button>
      `;
    }).join("");
    container.prepend(wrap);
    updateBadge();
  } finally {
    rendering = false;
    notificationsObserver?.observe(container, { childList: true });
  }
}

function updateBadge() {
  const badge = $("#notificationBadgeV2");
  if (!badge) return;
  const normalUnread = document.querySelectorAll("#notificationsV2 > .notification-row-v2.unread").length;
  const mentionUnread = mentions.filter((item) => !item.is_read).length;
  const total = normalUnread + mentionUnread;
  badge.textContent = total > 99 ? "99+" : String(total);
  badge.hidden = total <= 0;
}

async function loadProfiles(actorIds) {
  const ids = new Set(actorIds.map(String).filter(Boolean));
  if (!ids.size) return;
  try {
    const data = await loadPublicProfilesSafe();
    profiles = new Map(
      data
        .filter((profile) => ids.has(String(profile.id)))
        .map((profile) => [String(profile.id), profile])
    );
  } catch (error) {
    reportInternalError("mention profiles", error);
  }
}

async function refreshMentions() {
  if (!currentUser) return;
  const { data, error } = await supabase
    .from("mention_notifications")
    .select("id,recipient_id,actor_id,mention_kind,context_type,excerpt,is_read,created_at")
    .eq("recipient_id", currentUser.id)
    .order("created_at", { ascending: false })
    .limit(40);
  if (error) {
    reportInternalError("mention notifications", error);
    mentions = [];
    renderMentionRows();
    return;
  }
  mentions = data || [];
  await loadProfiles(mentions.map((item) => item.actor_id));
  renderMentionRows();
}

async function markRead(id) {
  if (!currentUser || !id) return;
  const { error } = await supabase
    .from("mention_notifications")
    .update({ is_read: true })
    .eq("id", id)
    .eq("recipient_id", currentUser.id);
  if (error) {
    reportInternalError("mark mention read", error);
    return;
  }
  const item = mentions.find((entry) => String(entry.id) === String(id));
  if (item) item.is_read = true;
  renderMentionRows();

  if (item?.context_type === "room_message") location.hash = "#chat";
  else if (item?.context_type === "post" || item?.context_type === "comment") location.hash = "#feed";
}

async function stopRealtime() {
  if (!channel) return;
  try { await supabase.removeChannel(channel); } catch {}
  channel = null;
}

async function startRealtime() {
  await stopRealtime();
  if (!currentUser) return;
  channel = supabase
    .channel(`social-v2-mentions-${currentUser.id}`)
    .on("postgres_changes", {
      event: "*",
      schema: "public",
      table: "mention_notifications",
      filter: `recipient_id=eq.${currentUser.id}`
    }, () => void refreshMentions())
    .subscribe();
}

function observeBaseNotifications() {
  const container = $("#notificationsV2");
  if (!container || notificationsObserver) return;

  notificationsObserver = new MutationObserver(() => {
    if (rendering) return;
    window.queueMicrotask(renderMentionRows);
  });
  notificationsObserver.observe(container, { childList: true });
}

function bind() {
  $("#notificationsV2")?.addEventListener("click", (event) => {
    const button = event.target.closest("[data-mention-notification-v2]");
    if (button) void markRead(button.dataset.mentionNotificationV2);
  });
  observeBaseNotifications();
}

async function enter(user) {
  if (!user) {
    currentUser = null;
    mentions = [];
    profiles.clear();
    await stopRealtime();
    renderMentionRows();
    return;
  }
  if (currentUser?.id === user.id) return;
  currentUser = user;
  await refreshMentions();
  await startRealtime();
}

bind();
supabase.auth.onAuthStateChange((_event, session) => void enter(session?.user || null));
const { data } = await supabase.auth.getSession();
await enter(data.session?.user || null);
