import { supabase } from "./supabase.js";
import { escapeHtml, toast } from "./ui.js";

const state = { user: null, room: null, kind: null, objectUrl: null };
const $ = (s) => document.querySelector(s);

function youtubeId(value = "") {
  const raw = String(value).trim();
  if (/^[\w-]{11}$/.test(raw)) return raw;
  try {
    const url = new URL(raw);
    if (url.hostname.includes("youtu.be")) return url.pathname.split("/").filter(Boolean)[0] || null;
    if (url.hostname.includes("youtube.com")) return url.searchParams.get("v") || url.pathname.split("/").filter(Boolean).at(-1) || null;
  } catch {}
  return null;
}

function titleFor(kind) {
  return kind === "karaoke" ? "🎤 Karaoke Party" : "🎬 Movie Party";
}

function closeRoom() {
  if (state.objectUrl) URL.revokeObjectURL(state.objectUrl);
  state.objectUrl = null;
  state.room = null;
  state.kind = null;
  const modal = $("#mediaRoomModalV2");
  if (modal) {
    modal.hidden = true;
    modal.setAttribute("aria-hidden", "true");
  }
  const stage = $("#mediaPlayerStageV2");
  if (stage) stage.innerHTML = "";
}

function renderRoom() {
  const modal = $("#mediaRoomModalV2");
  if (!modal || !state.room) return;
  $("#mediaRoomTitleV2").textContent = state.room.name || titleFor(state.kind);
  $("#mediaRoomKindV2").textContent = titleFor(state.kind);
  const hint = $("#mediaRoomHintV2");
  if (hint) {
    hint.textContent = state.kind === "karaoke"
      ? "Karaoke dùng hàng chờ và trạng thái phòng hiện có để đồng bộ host/playback."
      : "Movie dùng trạng thái phòng hiện có để đồng bộ host/playback giữa các thiết bị.";
  }
  modal.hidden = false;
  modal.setAttribute("aria-hidden", "false");
}

function openRoom(detail = {}) {
  if (detail.kind === "game") return;
  state.room = detail.room || null;
  state.kind = detail.kind || "movie";
  if (!state.room) return;
  renderRoom();
}

function playYoutube() {
  // Movie/Karaoke sync modules own shared YouTube playback.
  if (state.kind === "movie" || state.kind === "karaoke") return;
  const id = youtubeId($("#mediaUrlV2")?.value || "");
  if (!id) return toast("Link YouTube chưa hợp lệ.", "error");
  const stage = $("#mediaPlayerStageV2");
  if (stage) {
    stage.innerHTML = `<iframe src="https://www.youtube.com/embed/${escapeHtml(id)}?autoplay=1&playsinline=1" title="YouTube player" allow="autoplay; encrypted-media; picture-in-picture" allowfullscreen></iframe>`;
  }
}

function playLocal(file) {
  if (!file || state.kind === "movie" || state.kind === "karaoke") return;
  if (state.objectUrl) URL.revokeObjectURL(state.objectUrl);
  state.objectUrl = URL.createObjectURL(file);
  const stage = $("#mediaPlayerStageV2");
  if (stage) stage.innerHTML = `<video src="${escapeHtml(state.objectUrl)}" controls autoplay playsinline></video>`;
}

function bind() {
  window.addEventListener("social-v2:open-media-room", (event) => openRoom(event.detail));
  $("#mediaRoomCloseV2")?.addEventListener("click", closeRoom);
  $("#mediaYoutubePlayV2")?.addEventListener("click", playYoutube);
  $("#mediaLocalInputV2")?.addEventListener("change", (event) => playLocal(event.target.files?.[0]));
  $("#mediaRoomModalV2")?.addEventListener("click", (event) => {
    if (event.target.id === "mediaRoomModalV2") closeRoom();
  });
  window.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !$("#mediaRoomModalV2")?.hidden) closeRoom();
  });
}

supabase.auth.getSession().then(({ data }) => { state.user = data.session?.user || null; });
supabase.auth.onAuthStateChange((_event, session) => {
  state.user = session?.user || null;
  if (!state.user) closeRoom();
});
bind();
