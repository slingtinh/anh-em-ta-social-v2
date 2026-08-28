import { supabase } from "./supabase.js";
import { optimizeImage } from "./media.js";
import { escapeHtml, toast } from "./ui.js";
import {
  loadCurrentProfileSafe,
  loadPublicProfilesSafe,
  reportInternalError
} from "./security-data.js";

const MESSAGE_REACTIONS = ["👍", "❤️", "😂", "😮", "😢", "🔥", "👏", "🎉"];
const CHAT_EMOJIS = [
  "😀", "😃", "😄", "😁", "😆", "😅", "😂", "🤣", "😊", "🙂", "😉", "😍", "🥰", "😘", "😎", "🤓",
  "🥳", "🤩", "😢", "😭", "😡", "🤯", "😱", "😴", "🤔", "🙄", "😏", "😇", "🤗", "🫡", "🤭", "🫠",
  "👍", "👎", "👌", "✌️", "🤞", "🤝", "🙏", "💪", "👏", "🙌", "🫶", "👊", "🤙", "💅", "💯", "✅",
  "❤️", "🧡", "💛", "💚", "💙", "💜", "🖤", "🤍", "💔", "💕", "💖", "💘", "✨", "⭐", "🔥", "🎉",
  "🎊", "🎂", "🎁", "🚀", "⚡", "☕", "🍻", "🍿", "🍜", "⚽", "🏸", "🎮", "🎵", "🎤", "📣", "💡"
];

const CHAT_IMAGE_PUBLIC_MARKER = "/storage/v1/object/public/chat-images/";

const chatState = {
  user: null,
  profile: null,
  profiles: [],
  departments: [],
  rooms: [],
  reads: {},
  unread: {},
  currentRoomId: null,
  messages: [],
  reactions: [],
  channel: null,
  presence: null,
  onlineIds: new Set(),
  bootedForUser: null,
  imageFile: null,
  imagePreviewUrl: null,
  messageObjectUrls: new Set(),
  mentionItems: [],
  mentionIndex: 0,
  mentionStart: -1
};

const $ = (selector) => document.querySelector(selector);

function profileById(id) {
  return chatState.profiles.find((item) => String(item.id) === String(id)) || null;
}

function roomById(id) {
  return chatState.rooms.find((item) => String(item.id) === String(id)) || null;
}

function canAccessRoom(room) {
  if (!room) return false;
  if (room.scope === "company") return true;
  return String(room.department_id || "") === String(chatState.profile?.department_id || "");
}

function roomProfiles(room = roomById(chatState.currentRoomId)) {
  if (!room || room.scope === "company") return chatState.profiles;
  return chatState.profiles.filter(
    (profile) => String(profile.department_id || "") === String(room.department_id || "")
  );
}

function approvedProfiles() {
  // social_public_profiles_v2() already removes disabled/rejected/unapproved
  // identities server-side, so the browser never needs approval metadata.
  return roomProfiles();
}

function normalizeSearch(value = "") {
  return String(value)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function escapeRegExp(value = "") {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function formatTime(value) {
  if (!value) return "";
  const date = new Date(value);
  const now = new Date();
  const sameDay = date.toDateString() === now.toDateString();
  return sameDay
    ? date.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })
    : date.toLocaleString("vi-VN", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
}

function avatarMarkup(profile) {
  const name = profile?.full_name || "Thành viên";
  if (profile?.avatar_url) {
    return `<div class="chat-avatar-v2"><img src="${escapeHtml(profile.avatar_url)}" alt="${escapeHtml(name)}" loading="lazy"></div>`;
  }
  const initial = name.trim().split(/\s+/).at(-1)?.charAt(0)?.toUpperCase() || "?";
  return `<div class="chat-avatar-v2">${escapeHtml(initial)}</div>`;
}

function onlineCountForRoom(room) {
  if (!room) return 0;
  if (room.scope === "company") return chatState.onlineIds.size;
  return chatState.profiles.filter(
    (profile) =>
      String(profile.department_id || "") === String(room.department_id || "") &&
      chatState.onlineIds.has(String(profile.id))
  ).length;
}

function messageMentionsCurrentUser(content = "") {
  if (!content || !chatState.profile?.full_name) return false;
  const normalized = normalizeSearch(content);
  return normalized.includes("@all") || normalized.includes(`@${normalizeSearch(chatState.profile.full_name)}`);
}

function mentionTokens() {
  const names = approvedProfiles()
    .map((profile) => profile.full_name)
    .filter(Boolean)
    .sort((a, b) => b.length - a.length);
  return ["all", ...names];
}

function renderMessageText(content = "") {
  const raw = String(content || "");
  if (!raw) return "";

  const tokens = mentionTokens();
  if (!tokens.length) return escapeHtml(raw).replace(/\n/g, "<br>");

  const pattern = new RegExp(`@(${tokens.map(escapeRegExp).join("|")})(?=$|[\\s.,!?;:()])`, "giu");
  let html = "";
  let cursor = 0;
  let match;

  while ((match = pattern.exec(raw))) {
    html += escapeHtml(raw.slice(cursor, match.index)).replace(/\n/g, "<br>");
    const token = match[0];
    const isAll = normalizeSearch(match[1]) === "all";
    const isMe = isAll || normalizeSearch(match[1]) === normalizeSearch(chatState.profile?.full_name || "");
    html += `<span class="chat-mention-v2 ${isMe ? "for-me" : ""}">${escapeHtml(token)}</span>`;
    cursor = match.index + token.length;
  }

  html += escapeHtml(raw.slice(cursor)).replace(/\n/g, "<br>");
  return html;
}

function reactionsForMessage(messageId) {
  return chatState.reactions.filter((item) => String(item.message_id) === String(messageId));
}

function renderReactionSummary(messageId) {
  const items = reactionsForMessage(messageId);
  if (!items.length) return "";

  const counts = new Map();
  items.forEach((item) => {
    const emoji = item.reaction_type || "👍";
    counts.set(emoji, (counts.get(emoji) || 0) + 1);
  });

  const own = items.find((item) => String(item.user_id) === String(chatState.user?.id));
  return `<div class="chat-reaction-summary-v2">
    ${[...counts.entries()].map(([emoji, count]) => `
      <button type="button" class="chat-reaction-chip-v2 ${own?.reaction_type === emoji ? "active" : ""}" data-message-react-v2="${escapeHtml(messageId)}" data-emoji-v2="${escapeHtml(emoji)}" title="${count} cảm xúc">
        <span>${escapeHtml(emoji)}</span>${count > 1 ? `<b>${count}</b>` : ""}
      </button>
    `).join("")}
  </div>`;
}

function renderMessageActions(messageId) {
  return `<div class="chat-message-actions-v2">
    <button type="button" data-message-reaction-toggle-v2="${escapeHtml(messageId)}" aria-label="Thả cảm xúc" title="Thả cảm xúc">😊</button>
    <div class="chat-message-reaction-picker-v2" data-message-reaction-picker-v2="${escapeHtml(messageId)}" hidden>
      ${MESSAGE_REACTIONS.map((emoji) => `<button type="button" data-message-react-v2="${escapeHtml(messageId)}" data-emoji-v2="${escapeHtml(emoji)}" title="${escapeHtml(emoji)}">${escapeHtml(emoji)}</button>`).join("")}
    </div>
  </div>`;
}

function renderBadge() {
  const total = Object.values(chatState.unread).reduce((sum, value) => sum + Number(value || 0), 0);
  document.querySelectorAll("[data-chat-badge-v2]").forEach((badge) => {
    badge.textContent = total > 99 ? "99+" : String(total);
    badge.hidden = total <= 0;
  });
}

function renderRooms() {
  const container = $("#chatRoomsV2");
  if (!container) return;

  const rooms = chatState.rooms.filter(canAccessRoom);
  container.innerHTML = rooms.map((room) => {
    const unread = chatState.unread[String(room.id)] || 0;
    const active = String(room.id) === String(chatState.currentRoomId);
    const department = chatState.departments.find((item) => String(item.id) === String(room.department_id));
    return `<button class="chat-room-v2 ${active ? "active" : ""}" type="button" data-chat-room-v2="${escapeHtml(room.id)}">
      <span class="chat-room-icon-v2">${room.scope === "company" ? "🏢" : "👥"}</span>
      <span><strong>${escapeHtml(room.name || (room.scope === "company" ? "Toàn công ty" : department?.name || "Phòng ban"))}</strong><small>${room.scope === "company" ? "Kênh chung" : department?.name || "Phòng ban"}</small></span>
      ${unread ? `<b>${unread > 99 ? "99+" : unread}</b>` : ""}
    </button>`;
  }).join("") || `<div class="empty-v2">Chưa có phòng chat khả dụng.</div>`;
  renderBadge();
}

function renderHeader() {
  const room = roomById(chatState.currentRoomId);
  const title = $("#chatTitleV2");
  const meta = $("#chatMetaV2");
  if (title) title.textContent = room?.name || "Trò chuyện";
  if (meta) {
    meta.textContent = room
      ? `${room.scope === "company" ? "Toàn công ty" : "Phòng ban"} · ${onlineCountForRoom(room)} online`
      : "Chọn một phòng để bắt đầu";
  }
}

function chatImagePath(value = "") {
  const raw = String(value || "");
  const markerIndex = raw.indexOf(CHAT_IMAGE_PUBLIC_MARKER);
  if (markerIndex < 0) return null;
  try {
    return decodeURIComponent(raw.slice(markerIndex + CHAT_IMAGE_PUBLIC_MARKER.length).split("?")[0]);
  } catch {
    return null;
  }
}

async function resolveChatImageUrl(value) {
  if (!value) return null;
  const path = chatImagePath(value);
  if (!path) return String(value);

  // Download through the authenticated Supabase client and render from a
  // memory-only blob URL. No signed access token is placed in the DOM, address
  // bar, service-worker cache or browser history.
  const { data, error } = await supabase.storage
    .from("chat-images")
    .download(path);
  if (error || !data) {
    reportInternalError("chat image download", error);
    return null;
  }
  const objectUrl = URL.createObjectURL(data);
  chatState.messageObjectUrls.add(objectUrl);
  return objectUrl;
}

function revokeMessageObjectUrls() {
  chatState.messageObjectUrls.forEach((url) => URL.revokeObjectURL(url));
  chatState.messageObjectUrls.clear();
}

async function hydrateMessageImages(messages = []) {
  return Promise.all(messages.map(async (message) => {
    if (!message?.image_url) return message;
    try {
      return { ...message, _display_image_url: await resolveChatImageUrl(message.image_url) };
    } catch (error) {
      reportInternalError("chat image hydrate", error);
      return { ...message, _display_image_url: null };
    }
  }));
}

function renderMessages({ preserveScroll = false } = {}) {
  const container = $("#chatMessagesV2");
  if (!container) return;
  const oldBottomDistance = container.scrollHeight - container.scrollTop;

  if (!chatState.currentRoomId) {
    container.innerHTML = `<div class="chat-empty-v2"><span>💬</span><strong>Chọn một phòng chat</strong><small>Trò chuyện realtime với đồng nghiệp.</small></div>`;
    return;
  }
  if (!chatState.messages.length) {
    container.innerHTML = `<div class="chat-empty-v2"><span>👋</span><strong>Chưa có tin nhắn</strong><small>Hãy bắt đầu cuộc trò chuyện.</small></div>`;
    return;
  }

  container.innerHTML = chatState.messages.map((message) => {
    const mine = String(message.sender_id) === String(chatState.user?.id);
    const profile = profileById(message.sender_id);
    const name = profile?.full_name || "Thành viên";
    const mentioned = !mine && messageMentionsCurrentUser(message.content);
    const imageUrl = message._display_image_url || (!chatImagePath(message.image_url) ? message.image_url : null);

    return `<div class="chat-message-v2 ${mine ? "mine" : ""} ${mentioned ? "mentioned-v2" : ""}" data-chat-message-v2="${escapeHtml(message.id)}">
      ${mine ? "" : avatarMarkup(profile)}
      <div class="chat-message-content-v2">
        ${mine ? "" : `<strong>${escapeHtml(name)}</strong>`}
        <div class="chat-bubble-wrap-v2">
          ${renderMessageActions(message.id)}
          <div class="chat-bubble-v2">
            ${message.content ? `<p>${renderMessageText(message.content)}</p>` : ""}
            ${imageUrl ? `<a href="${escapeHtml(imageUrl)}" target="_blank" rel="noopener noreferrer"><img src="${escapeHtml(imageUrl)}" alt="Ảnh chat" loading="lazy" decoding="async"></a>` : ""}
          </div>
        </div>
        ${renderReactionSummary(message.id)}
        <small>${formatTime(message.created_at)}</small>
      </div>
    </div>`;
  }).join("");

  requestAnimationFrame(() => {
    if (preserveScroll) container.scrollTop = Math.max(0, container.scrollHeight - oldBottomDistance);
    else container.scrollTop = container.scrollHeight;
  });
}

async function refreshMessageReactions() {
  const ids = chatState.messages.map((message) => String(message.id)).filter(Boolean);
  if (!ids.length) {
    chatState.reactions = [];
    return;
  }

  const { data, error } = await supabase
    .from("room_message_reactions")
    .select("message_id,user_id,reaction_type")
    .in("message_id", ids);

  if (error) {
    reportInternalError("chat reactions", error);
    chatState.reactions = [];
    return;
  }
  chatState.reactions = data || [];
}

async function toggleMessageReaction(messageId, emoji) {
  if (!chatState.user || !messageId || !emoji) return;
  try {
    const { error } = await supabase.rpc("toggle_room_message_reaction_v1331", {
      p_message_id: String(messageId),
      p_reaction_type: emoji
    });
    if (error) throw error;
    await refreshMessageReactions();
    renderMessages({ preserveScroll: true });
  } catch (error) {
    reportInternalError("chat reaction RPC", error);
    const detail = String(error?.message || "").toLowerCase();
    if (detail.includes("toggle_room_message_reaction_v1331") || detail.includes("function")) {
      toast("Máy chủ chưa có RPC cảm xúc tương thích.", "error");
      return;
    }
    if (detail.includes("permission") || detail.includes("access") || detail.includes("join") || detail.includes("forbidden")) {
      toast("Bạn chưa có quyền thả cảm xúc trong phòng này.", "error");
      return;
    }
    toast("Không thể thả cảm xúc cho tin nhắn.", "error");
  }
}

function hideReactionPickers(exceptId = null) {
  document.querySelectorAll("[data-message-reaction-picker-v2]").forEach((picker) => {
    if (exceptId && String(picker.dataset.messageReactionPickerV2) === String(exceptId)) return;
    picker.hidden = true;
  });
}

function renderEmojiPicker() {
  const picker = $("#chatEmojiPickerV2");
  if (!picker || picker.childElementCount) return;
  picker.innerHTML = CHAT_EMOJIS.map(
    (emoji) => `<button type="button" data-chat-emoji-v2="${escapeHtml(emoji)}" title="${escapeHtml(emoji)}">${escapeHtml(emoji)}</button>`
  ).join("");
}

function insertAtCaret(input, text) {
  if (!input) return;
  const start = Number(input.selectionStart ?? input.value.length);
  const end = Number(input.selectionEnd ?? start);
  input.value = `${input.value.slice(0, start)}${text}${input.value.slice(end)}`;
  const next = start + text.length;
  input.setSelectionRange(next, next);
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.focus();
}

function mentionCandidates(query = "") {
  const needle = normalizeSearch(query);
  const candidates = [];

  if (!needle || "all".includes(needle)) {
    candidates.push({ kind: "all", label: "all", subtitle: "Nhắc mọi người trong phòng", icon: "📣" });
  }

  approvedProfiles()
    .filter((profile) => String(profile.id) !== String(chatState.user?.id))
    .filter((profile) => {
      const haystack = normalizeSearch(`${profile.full_name || ""} ${profile.job_title || ""}`);
      return !needle || haystack.includes(needle);
    })
    .slice(0, 8)
    .forEach((profile) => {
      const department = chatState.departments.find((item) => String(item.id) === String(profile.department_id));
      candidates.push({
        kind: "person",
        id: profile.id,
        label: profile.full_name || "Thành viên",
        subtitle: profile.job_title || department?.name || "Thành viên",
        avatarUrl: profile.avatar_url || null
      });
    });

  return candidates;
}

function hideMentionPicker() {
  const picker = $("#chatMentionPickerV2");
  if (picker) picker.hidden = true;
  chatState.mentionItems = [];
  chatState.mentionIndex = 0;
  chatState.mentionStart = -1;
}

function renderMentionPicker() {
  const picker = $("#chatMentionPickerV2");
  if (!picker || !chatState.mentionItems.length) return hideMentionPicker();

  picker.innerHTML = chatState.mentionItems.map((item, index) => {
    const avatar = item.kind === "all"
      ? `<span class="chat-mention-avatar-v2">${item.icon}</span>`
      : item.avatarUrl
        ? `<span class="chat-mention-avatar-v2"><img src="${escapeHtml(item.avatarUrl)}" alt=""></span>`
        : `<span class="chat-mention-avatar-v2">${escapeHtml(item.label.trim().split(/\s+/).at(-1)?.charAt(0)?.toUpperCase() || "?")}</span>`;
    return `<button type="button" class="chat-mention-option-v2 ${index === chatState.mentionIndex ? "active" : ""}" data-chat-mention-index-v2="${index}">
      ${avatar}<span><strong>${item.kind === "all" ? "@all" : escapeHtml(item.label)}</strong><small>${escapeHtml(item.subtitle || "")}</small></span>
    </button>`;
  }).join("");
  picker.hidden = false;
}

function updateMentionPicker(input) {
  const caret = Number(input.selectionStart ?? input.value.length);
  const prefix = input.value.slice(0, caret);
  const at = prefix.lastIndexOf("@");

  if (at < 0 || (at > 0 && !/\s/.test(prefix[at - 1]))) return hideMentionPicker();
  const query = prefix.slice(at + 1);
  if (query.includes("\n") || query.length > 50) return hideMentionPicker();

  chatState.mentionStart = at;
  chatState.mentionItems = mentionCandidates(query);
  chatState.mentionIndex = 0;
  renderMentionPicker();
}

function chooseMention(index) {
  const input = $("#chatInputV2");
  const item = chatState.mentionItems[index];
  if (!input || !item || chatState.mentionStart < 0) return;

  const caret = Number(input.selectionStart ?? input.value.length);
  const token = item.kind === "all" ? "@all" : `@${item.label}`;
  input.value = `${input.value.slice(0, chatState.mentionStart)}${token} ${input.value.slice(caret)}`;
  const next = chatState.mentionStart + token.length + 1;
  input.setSelectionRange(next, next);
  hideMentionPicker();
  input.focus();
}

function clearChatImage() {
  if (chatState.imagePreviewUrl) URL.revokeObjectURL(chatState.imagePreviewUrl);
  chatState.imageFile = null;
  chatState.imagePreviewUrl = null;
  const input = $("#chatImageInputV2");
  if (input) input.value = "";
  const preview = $("#chatImagePreviewV2");
  const image = $("#chatImagePreviewImgV2");
  if (image) image.removeAttribute("src");
  if (preview) preview.hidden = true;
}

async function selectChatImage(file) {
  if (!file) return;
  try {
    toast("Đang tối ưu ảnh chat...", "info");
    const optimized = await optimizeImage(file);
    clearChatImage();
    chatState.imageFile = optimized;
    chatState.imagePreviewUrl = URL.createObjectURL(optimized);
    const image = $("#chatImagePreviewImgV2");
    const preview = $("#chatImagePreviewV2");
    if (image) image.src = chatState.imagePreviewUrl;
    if (preview) preview.hidden = false;
  } catch (error) {
    reportInternalError("chat image processing", error);
    toast("Không thể xử lý ảnh chat.", "error");
  }
}

async function uploadChatImage() {
  if (!chatState.imageFile || !chatState.user || !chatState.currentRoomId) return null;
  const file = chatState.imageFile;
  const ext = (file.name.split(".").pop() || "webp").toLowerCase().replace(/[^a-z0-9]/g, "") || "webp";
  const path = `${chatState.user.id}/${chatState.currentRoomId}/${crypto.randomUUID()}.${ext}`;
  const { error } = await supabase.storage.from("chat-images").upload(path, file, {
    cacheControl: "3600",
    upsert: false,
    contentType: file.type
  });
  if (error) throw error;

  // Keep the historical URL-shaped DB value so pre-cutover data remains
  // parseable. After the bucket is private this URL is not publicly readable;
  // V2 downloads it with the active in-memory session and renders a blob URL.
  const { data } = supabase.storage.from("chat-images").getPublicUrl(path);
  return data?.publicUrl || null;
}

async function loadUnread(roomId) {
  if (!chatState.user || !roomId) return;
  const lastRead = chatState.reads[String(roomId)] || "1970-01-01T00:00:00.000Z";
  const { count, error } = await supabase
    .from("room_messages")
    .select("id", { count: "exact", head: true })
    .eq("room_id", roomId)
    .neq("sender_id", chatState.user.id)
    .gt("created_at", lastRead);
  if (!error) chatState.unread[String(roomId)] = count || 0;
  else reportInternalError("chat unread", error);
}

async function refreshUnread() {
  await Promise.all(chatState.rooms.filter(canAccessRoom).map((room) => loadUnread(room.id)));
  renderRooms();
}

async function markRead(roomId) {
  if (!chatState.user || !roomId) return;
  const now = new Date().toISOString();
  const { error } = await supabase.from("room_reads").upsert({
    room_id: roomId,
    user_id: chatState.user.id,
    last_read_at: now
  }, { onConflict: "room_id,user_id" });
  if (!error) {
    chatState.reads[String(roomId)] = now;
    chatState.unread[String(roomId)] = 0;
    renderRooms();
  } else {
    reportInternalError("chat mark read", error);
  }
}

async function loadMessages(roomId) {
  if (!roomId) return;
  revokeMessageObjectUrls();
  const container = $("#chatMessagesV2");
  if (container) container.innerHTML = `<div class="chat-loading-v2">Đang tải tin nhắn...</div>`;

  const { data, error } = await supabase
    .from("room_messages")
    .select("id,room_id,sender_id,content,image_url,created_at")
    .eq("room_id", roomId)
    .order("created_at", { ascending: false })
    .limit(100);
  if (error) throw error;

  chatState.messages = await hydrateMessageImages((data || []).reverse());
  await refreshMessageReactions();
  renderMessages();
}

async function selectRoom(roomId) {
  const room = roomById(roomId);
  if (!room || !canAccessRoom(room)) return;
  chatState.currentRoomId = room.id;
  chatState.messages = [];
  chatState.reactions = [];
  clearChatImage();
  hideMentionPicker();
  renderRooms();
  renderHeader();
  await loadMessages(room.id);
  await markRead(room.id);
}

async function sendMessage(event) {
  event.preventDefault();
  if (!chatState.user || !chatState.currentRoomId) return;

  const form = event.currentTarget;
  const input = form.elements.content;
  const content = input.value.trim();
  if (!content && !chatState.imageFile) return;

  const button = form.querySelector("button[type=submit]");
  button.disabled = true;
  hideMentionPicker();

  try {
    const imageUrl = chatState.imageFile ? await uploadChatImage() : null;
    const { data, error } = await supabase.from("room_messages").insert({
      room_id: chatState.currentRoomId,
      sender_id: chatState.user.id,
      content: content || null,
      image_url: imageUrl
    }).select("id,room_id,sender_id,content,image_url,created_at").single();
    if (error) throw error;

    input.value = "";
    clearChatImage();
    if (data && !chatState.messages.some((item) => String(item.id) === String(data.id))) {
      const [hydrated] = await hydrateMessageImages([data]);
      chatState.messages.push(hydrated || data);
      renderMessages();
    }
    await markRead(chatState.currentRoomId);
  } catch (error) {
    reportInternalError("chat send", error);
    toast("Không gửi được tin nhắn.", "error");
  } finally {
    button.disabled = false;
    input.focus();
  }
}

async function stopChannels() {
  for (const channel of [chatState.channel, chatState.presence]) {
    if (!channel) continue;
    try { await supabase.removeChannel(channel); } catch (error) { reportInternalError("chat channel cleanup", error); }
  }
  chatState.channel = null;
  chatState.presence = null;
  chatState.onlineIds.clear();
}

async function startRealtime() {
  await stopChannels();
  if (!chatState.user || !chatState.rooms.length) return;

  const channel = supabase.channel(`social-v2-chat-${chatState.user.id}`);
  chatState.rooms.filter(canAccessRoom).forEach((room) => {
    channel.on("postgres_changes", {
      event: "INSERT",
      schema: "public",
      table: "room_messages",
      filter: `room_id=eq.${room.id}`
    }, async (payload) => {
      const message = payload.new;
      const current = String(message.room_id) === String(chatState.currentRoomId);
      if (current && location.hash === "#chat") {
        if (!chatState.messages.some((item) => String(item.id) === String(message.id))) {
          const [hydrated] = await hydrateMessageImages([message]);
          chatState.messages.push(hydrated || message);
          renderMessages();
        }
        await markRead(message.room_id);
      } else if (String(message.sender_id) !== String(chatState.user.id)) {
        await loadUnread(message.room_id);
        renderRooms();
      }
    });
  });

  channel.on("postgres_changes", {
    event: "*",
    schema: "public",
    table: "room_message_reactions"
  }, async (payload) => {
    const messageId = payload.new?.message_id || payload.old?.message_id;
    if (!messageId || !chatState.messages.some((item) => String(item.id) === String(messageId))) return;
    await refreshMessageReactions();
    renderMessages({ preserveScroll: true });
  });

  channel.subscribe();
  chatState.channel = channel;

  const presence = supabase.channel("social-v2-online-users", {
    config: { presence: { key: chatState.user.id } }
  });
  const syncPresence = () => {
    chatState.onlineIds = new Set(Object.keys(presence.presenceState()).map(String));
    renderHeader();
  };
  presence.on("presence", { event: "sync" }, syncPresence)
    .on("presence", { event: "join" }, syncPresence)
    .on("presence", { event: "leave" }, syncPresence)
    .subscribe(async (status) => {
      if (status === "SUBSCRIBED") {
        // Presence payload is deliberately pseudonymous/minimal. Names and job
        // titles come from the safe public-profile RPC, not arbitrary presence.
        await presence.track({
          user_id: chatState.user.id,
          online_at: new Date().toISOString()
        });
      }
    });
  chatState.presence = presence;
}

async function loadChatData(user) {
  if (!user) return;
  const [profile, profiles, departments, rooms, reads] = await Promise.all([
    loadCurrentProfileSafe(),
    loadPublicProfilesSafe(),
    supabase.from("departments").select("id,name").order("name"),
    supabase.from("rooms").select("id,name,room_type,scope,department_id").eq("room_type", "chat").order("scope").order("name"),
    supabase.from("room_reads").select("room_id,user_id,last_read_at").eq("user_id", user.id)
  ]);
  const error = [departments.error, rooms.error, reads.error].find(Boolean);
  if (error) throw error;

  chatState.user = user;
  chatState.profile = profile || null;
  chatState.profiles = profiles || [];
  chatState.departments = departments.data || [];
  chatState.rooms = rooms.data || [];
  chatState.reads = Object.fromEntries((reads.data || []).map((item) => [String(item.room_id), item.last_read_at]));
  chatState.currentRoomId = chatState.rooms.find((room) => canAccessRoom(room) && room.scope === "company")?.id
    || chatState.rooms.find(canAccessRoom)?.id
    || null;

  renderRooms();
  renderHeader();
  renderEmojiPicker();
  await refreshUnread();
  await startRealtime();
  if (location.hash === "#chat" && chatState.currentRoomId) await selectRoom(chatState.currentRoomId);
}

function syncRoute() {
  const chatView = $("#chatViewV2");
  const feedLayout = $("#mainLayoutV2");
  const hash = location.hash || "#feed";
  const isChat = hash === "#chat";
  if (chatView) chatView.hidden = !isChat;

  if (feedLayout && (isChat || hash === "#feed" || hash.startsWith("#post-"))) {
    feedLayout.hidden = isChat;
  }

  if (isChat && chatState.currentRoomId) {
    void loadMessages(chatState.currentRoomId).then(() => markRead(chatState.currentRoomId));
  }
}

function bind() {
  const form = $("#chatFormV2");
  const input = $("#chatInputV2");
  const messages = $("#chatMessagesV2");
  const emojiPicker = $("#chatEmojiPickerV2");

  $("#chatRoomsV2")?.addEventListener("click", (event) => {
    const button = event.target.closest("[data-chat-room-v2]");
    if (button) void selectRoom(button.dataset.chatRoomV2);
  });

  form?.addEventListener("submit", sendMessage);

  input?.addEventListener("input", () => updateMentionPicker(input));
  input?.addEventListener("keydown", (event) => {
    const picker = $("#chatMentionPickerV2");
    if (picker && !picker.hidden && chatState.mentionItems.length) {
      if (event.key === "ArrowDown") {
        event.preventDefault();
        chatState.mentionIndex = (chatState.mentionIndex + 1) % chatState.mentionItems.length;
        renderMentionPicker();
        return;
      }
      if (event.key === "ArrowUp") {
        event.preventDefault();
        chatState.mentionIndex = (chatState.mentionIndex - 1 + chatState.mentionItems.length) % chatState.mentionItems.length;
        renderMentionPicker();
        return;
      }
      if (event.key === "Enter" && !event.shiftKey) {
        event.preventDefault();
        chooseMention(chatState.mentionIndex);
        return;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        hideMentionPicker();
        return;
      }
    }

    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      form?.requestSubmit();
    }
  });

  $("#chatMentionPickerV2")?.addEventListener("mousedown", (event) => event.preventDefault());
  $("#chatMentionPickerV2")?.addEventListener("click", (event) => {
    const button = event.target.closest("[data-chat-mention-index-v2]");
    if (button) chooseMention(Number(button.dataset.chatMentionIndexV2));
  });

  $("#chatEmojiToggleV2")?.addEventListener("click", (event) => {
    event.stopPropagation();
    if (emojiPicker) emojiPicker.hidden = !emojiPicker.hidden;
    hideMentionPicker();
  });

  emojiPicker?.addEventListener("click", (event) => {
    const button = event.target.closest("[data-chat-emoji-v2]");
    if (!button) return;
    insertAtCaret(input, button.dataset.chatEmojiV2 || "");
  });

  $("#chatImageInputV2")?.addEventListener("change", (event) => {
    void selectChatImage(event.target.files?.[0] || null);
  });
  $("#chatImageRemoveV2")?.addEventListener("click", clearChatImage);

  input?.addEventListener("paste", (event) => {
    const image = [...(event.clipboardData?.files || [])].find((file) => file.type.startsWith("image/"));
    if (image) {
      event.preventDefault();
      void selectChatImage(image);
    }
  });

  messages?.addEventListener("click", (event) => {
    const toggle = event.target.closest("[data-message-reaction-toggle-v2]");
    if (toggle) {
      event.stopPropagation();
      const id = toggle.dataset.messageReactionToggleV2;
      const picker = document.querySelector(`[data-message-reaction-picker-v2="${CSS.escape(id)}"]`);
      const willOpen = Boolean(picker?.hidden);
      hideReactionPickers(id);
      if (picker) picker.hidden = !willOpen;
      return;
    }

    const reaction = event.target.closest("[data-message-react-v2]");
    if (reaction) {
      event.stopPropagation();
      hideReactionPickers();
      void toggleMessageReaction(reaction.dataset.messageReactV2, reaction.dataset.emojiV2);
    }
  });

  document.addEventListener("click", (event) => {
    if (!event.target.closest(".chat-emoji-wrap-v2") && emojiPicker) emojiPicker.hidden = true;
    if (!event.target.closest(".chat-message-actions-v2") && !event.target.closest(".chat-reaction-summary-v2")) hideReactionPickers();
    if (!event.target.closest(".chat-input-wrap-v2")) hideMentionPicker();
  });

  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    hideMentionPicker();
    hideReactionPickers();
    if (emojiPicker) emojiPicker.hidden = true;
  });

  window.addEventListener("hashchange", syncRoute);
  syncRoute();
}

async function bootChat() {
  bind();
  supabase.auth.onAuthStateChange(async (_event, session) => {
    const user = session?.user || null;
    if (!user) {
      await stopChannels();
      chatState.user = null;
      chatState.profile = null;
      chatState.profiles = [];
      chatState.departments = [];
      chatState.rooms = [];
      chatState.reads = {};
      chatState.unread = {};
      chatState.currentRoomId = null;
      chatState.messages = [];
      chatState.reactions = [];
      chatState.bootedForUser = null;
      revokeMessageObjectUrls();
      clearChatImage();
      renderRooms();
      renderMessages();
      renderBadge();
      return;
    }
    if (chatState.bootedForUser === user.id) return;
    chatState.bootedForUser = user.id;
    try {
      await loadChatData(user);
    } catch (error) {
      chatState.bootedForUser = null;
      reportInternalError("chat bootstrap", error);
      toast("Không thể khởi tạo Chat 2.0.", "error");
    }
  });

  const { data } = await supabase.auth.getSession();
  if (data.session?.user) {
    chatState.bootedForUser = data.session.user.id;
    try {
      await loadChatData(data.session.user);
    } catch (error) {
      chatState.bootedForUser = null;
      reportInternalError("chat initial bootstrap", error);
      toast("Không thể khởi tạo Chat 2.0.", "error");
    }
  }
}

void bootChat();
