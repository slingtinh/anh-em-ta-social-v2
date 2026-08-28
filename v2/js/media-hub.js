import { supabase } from "./supabase.js";
import { escapeHtml, toast } from "./ui.js";
import { loadCurrentProfileSafe, reportInternalError } from "./security-data.js";

const LOCAL_GAME_ROOM = { id: "local-game-hub", name: "Game Hub", room_type: "game", scope: "company", local_only: true };
const mediaState = { user: null, profile: null, rooms: [], loading: false };
const $ = (selector) => document.querySelector(selector);

function mediaKind(room) {
  const raw = String(room?.room_type || room?.type || room?.kind || room?.name || "").toLowerCase();
  if (/karaoke|music|nhạc|hat|hát/.test(raw)) return "karaoke";
  if (/movie|film|phim|watch/.test(raw)) return "movie";
  return "game";
}

function mediaKindMeta(kind) {
  if (kind === "movie") return { icon: "🎬", label: "Movie Party" };
  if (kind === "karaoke") return { icon: "🎤", label: "Karaoke Party" };
  return { icon: "🎮", label: "Game Hub" };
}

function candidateRooms(data = []) {
  const rooms = data.filter((room) => {
    const type = String(room?.room_type || "").toLowerCase();
    if (type === "chat") return false;
    if (["movie", "music", "karaoke", "game", "media"].includes(type)) return true;
    return /movie|film|phim|karaoke|music|nhạc|game/i.test(String(room?.name || ""));
  });
  if (!rooms.some((room) => mediaKind(room) === "game")) rooms.push(LOCAL_GAME_ROOM);
  return rooms;
}

function renderRooms() {
  const container = $("#mediaRoomsV2");
  const status = $("#mediaStatusV2");
  if (!container) return;

  if (mediaState.loading) {
    container.innerHTML = `<div class="media-empty-v2">Đang tải các phòng giải trí...</div>`;
    return;
  }

  container.innerHTML = mediaState.rooms.map((room) => {
    const kind = mediaKind(room);
    const meta = mediaKindMeta(kind);
    const scope = room.local_only ? "Trên thiết bị này" : room.scope === "company" ? "Toàn công ty" : "Phòng ban";
    return `<article class="media-room-card-v2"><span class="media-room-icon-v2">${meta.icon}</span><div><strong>${escapeHtml(room.name || meta.label)}</strong><small>${escapeHtml(meta.label)} · ${escapeHtml(scope)}</small></div><button type="button" data-media-room-v2="${escapeHtml(room.id)}" data-media-kind-v2="${kind}">Mở phòng</button></article>`;
  }).join("") || `<div class="media-empty-v2">Khu giải trí chưa có phòng khả dụng.</div>`;

  if (status) {
    const shared = mediaState.rooms.filter((room) => !room.local_only).length;
    status.textContent = `${shared} phòng dùng dữ liệu chung · Game Hub local luôn sẵn sàng.`;
  }
}

async function loadMediaRooms() {
  if (!mediaState.user || mediaState.loading) return;
  mediaState.loading = true;
  renderRooms();
  try {
    const { data, error } = await supabase
      .from("rooms")
      .select("id,name,room_type,scope,department_id")
      .order("name");
    if (error) throw error;
    mediaState.rooms = candidateRooms(data || []);
  } catch (error) {
    reportInternalError("media hub", error);
    mediaState.rooms = [LOCAL_GAME_ROOM];
    toast("Không thể tải phòng dùng dữ liệu chung; Game Hub local vẫn khả dụng.", "error");
  } finally {
    mediaState.loading = false;
    renderRooms();
  }
}

function syncMediaRoute() {
  const isMedia = (location.hash || "#feed") === "#media";
  if (isMedia) void loadMediaRooms();
}

function bindMediaHub() {
  $("#mediaRoomsV2")?.addEventListener("click", (event) => {
    const button = event.target.closest("[data-media-room-v2]");
    if (!button) return;
    const kind = button.dataset.mediaKindV2;
    const room = mediaState.rooms.find((item) => String(item.id) === String(button.dataset.mediaRoomV2));
    if (!room) return;
    window.dispatchEvent(new CustomEvent("social-v2:open-media-room", { detail: { room, kind } }));
  });

  window.addEventListener("hashchange", syncMediaRoute);
  window.addEventListener("social-v2:route", (event) => {
    if (event.detail?.name === "media") void loadMediaRooms();
  });
  syncMediaRoute();
}

async function bootMediaHub() {
  bindMediaHub();
  supabase.auth.onAuthStateChange((_event, session) => {
    const user = session?.user || null;
    mediaState.user = user;
    if (!user) {
      mediaState.profile = null;
      mediaState.rooms = [];
      renderRooms();
      return;
    }
    window.setTimeout(async () => {
      try {
        mediaState.profile = await loadCurrentProfileSafe();
        if (location.hash === "#media") await loadMediaRooms();
      } catch (error) {
        reportInternalError("media identity", error);
      }
    }, 0);
  });

  const { data } = await supabase.auth.getSession();
  mediaState.user = data.session?.user || null;
  if (mediaState.user) {
    try { mediaState.profile = await loadCurrentProfileSafe(); }
    catch (error) { reportInternalError("media bootstrap identity", error); }
  }
  if (mediaState.user && location.hash === "#media") await loadMediaRooms();
}

void bootMediaHub();
