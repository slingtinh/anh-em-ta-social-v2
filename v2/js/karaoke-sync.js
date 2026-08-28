import { supabase } from "./supabase.js";
import { toast } from "./ui.js";
import { reportInternalError } from "./security-data.js";

const state = {
  user: null,
  room: null,
  kind: null,
  musicState: null,
  queue: [],
  channel: null,
  player: null,
  playerReady: null,
  heartbeat: null,
  applyingRemote: false
};

const $ = (selector) => document.querySelector(selector);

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

function isHost() {
  return Boolean(state.user?.id && state.musicState?.host_id && String(state.musicState.host_id) === String(state.user.id));
}

function currentTrack() {
  const id = state.musicState?.current_track_id;
  if (!id) return null;
  return state.queue.find((item) => String(item.id) === String(id)) || null;
}

function targetTime() {
  if (!state.musicState) return 0;
  let time = Math.max(0, Number(state.musicState.playback_time || 0));
  if (state.musicState.playing && state.musicState.updated_at) {
    const updated = Date.parse(state.musicState.updated_at);
    if (Number.isFinite(updated)) time += Math.max(0, (Date.now() - updated) / 1000);
  }
  return time;
}

function playerTime() {
  try { return Math.max(0, Number(state.player?.getCurrentTime?.() || 0)); } catch { return 0; }
}

function playerPlaying() {
  try { return state.player?.getPlayerState?.() === window.YT?.PlayerState?.PLAYING; } catch { return false; }
}

function ensureControls() {
  const tools = $(".media-player-tools-v2");
  if (!tools || $("#karaokeSyncControlsV2")) return;
  const wrap = document.createElement("div");
  wrap.id = "karaokeSyncControlsV2";
  wrap.hidden = true;
  wrap.style.cssText = "grid-column:1/-1;display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding-top:4px";
  wrap.innerHTML = `
    <button id="karaokeClaimHostV2" type="button">👑 Nhận host</button>
    <button id="karaokePlayPauseV2" type="button">▶ Phát</button>
    <button id="karaokeNextV2" type="button">⏭ Bài tiếp</button>
    <small id="karaokeSyncStatusV2" style="color:var(--muted);font-size:9px"></small>
  `;
  tools.appendChild(wrap);
  $("#karaokeClaimHostV2")?.addEventListener("click", claimHost);
  $("#karaokePlayPauseV2")?.addEventListener("click", togglePlayback);
  $("#karaokeNextV2")?.addEventListener("click", advanceQueue);
}

function renderControls() {
  ensureControls();
  const karaoke = state.kind === "karaoke";
  const controls = $("#karaokeSyncControlsV2");
  if (controls) controls.hidden = !karaoke;
  if (!karaoke) return;

  const host = isHost();
  const track = currentTrack();
  const claim = $("#karaokeClaimHostV2");
  const play = $("#karaokePlayPauseV2");
  const next = $("#karaokeNextV2");
  const status = $("#karaokeSyncStatusV2");

  if (claim) {
    claim.disabled = host;
    claim.textContent = host ? "👑 Bạn đang là host" : state.musicState?.host_id ? "👑 Host đã có" : "👑 Nhận host";
  }
  if (play) {
    play.disabled = !host || !track;
    play.textContent = state.musicState?.playing ? "⏸ Tạm dừng" : "▶ Phát";
  }
  if (next) next.disabled = !host || state.queue.length < 2;
  if (status) status.textContent = track
    ? `${host ? "Host" : "Viewer"} · ${track.title || "Bài hát"} · ${state.queue.length} bài trong hàng chờ`
    : `${host ? "Host" : "Viewer"} · Chưa có bài trong hàng chờ`;

  const hint = $("#mediaRoomHintV2");
  if (hint) hint.textContent = "Karaoke Party đồng bộ hàng chờ và playback bằng trạng thái phòng hiện có. Dán YouTube rồi bấm YouTube để thêm bài; host điều khiển phát/tạm dừng/bài tiếp.";
}

let ytPromise = null;
function loadYouTubeApi() {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (ytPromise) return ytPromise;
  ytPromise = new Promise((resolve, reject) => {
    const previous = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      try { previous?.(); } catch {}
      resolve(window.YT);
    };
    if (!document.querySelector('script[src="https://www.youtube.com/iframe_api"]')) {
      const script = document.createElement("script");
      script.src = "https://www.youtube.com/iframe_api";
      script.onerror = () => reject(new Error("YouTube API unavailable"));
      document.head.appendChild(script);
    }
  });
  return ytPromise;
}

function destroyPlayer() {
  try { state.player?.destroy?.(); } catch {}
  state.player = null;
  state.playerReady = null;
}

async function ensurePlayer() {
  const track = currentTrack();
  const id = youtubeId(track?.youtube_id || track?.youtube_url || "");
  if (!track || !id) return null;
  await loadYouTubeApi();
  const stage = $("#mediaPlayerStageV2");
  if (!stage) return null;

  if (state.player && stage.dataset.karaokeTrackV2 === String(track.id)) return state.playerReady;
  destroyPlayer();
  stage.dataset.karaokeTrackV2 = String(track.id);
  stage.innerHTML = `<div id="karaokeYouTubePlayerV2" style="width:100%;height:100%"></div>`;
  state.playerReady = new Promise((resolve) => {
    state.player = new window.YT.Player("karaokeYouTubePlayerV2", {
      videoId: id,
      playerVars: { playsinline: 1, rel: 0 },
      events: { onReady: () => resolve(state.player) }
    });
  });
  return state.playerReady;
}

async function applyState(force = false) {
  if (state.kind !== "karaoke" || !currentTrack()) return;
  const player = await ensurePlayer();
  if (!player) return;
  const target = targetTime();
  const drift = Math.abs(playerTime() - target);
  state.applyingRemote = true;
  try {
    if (force || drift > 2.25) player.seekTo?.(target, true);
    if (state.musicState?.playing) player.playVideo?.();
    else player.pauseVideo?.();
  } finally {
    window.setTimeout(() => { state.applyingRemote = false; }, 150);
  }
  renderControls();
}

async function loadData() {
  if (!state.room?.id) return;
  const [music, queue] = await Promise.all([
    supabase
      .from("room_music_state")
      .select("room_id,host_id,current_track_id,playing,playback_time,updated_at")
      .eq("room_id", state.room.id)
      .maybeSingle(),
    supabase
      .from("room_music_queue")
      .select("id,room_id,youtube_id,youtube_url,title,created_at")
      .eq("room_id", state.room.id)
      .order("created_at", { ascending: true })
  ]);
  if (music.error) throw music.error;
  if (queue.error) throw queue.error;
  const oldTrack = state.musicState?.current_track_id;
  state.musicState = music.data || null;
  state.queue = queue.data || [];
  if (String(oldTrack || "") !== String(state.musicState?.current_track_id || "")) destroyPlayer();
  renderControls();
  await applyState(true);
}

async function stopRealtime() {
  if (state.channel) {
    try { await supabase.removeChannel(state.channel); } catch {}
  }
  state.channel = null;
}

async function startRealtime() {
  await stopRealtime();
  if (!state.room?.id || state.kind !== "karaoke") return;
  const roomId = state.room.id;
  state.channel = supabase
    .channel(`social-v2-karaoke-${roomId}`)
    .on("postgres_changes", { event: "*", schema: "public", table: "room_music_state", filter: `room_id=eq.${roomId}` }, () => void loadData())
    .on("postgres_changes", { event: "*", schema: "public", table: "room_music_queue", filter: `room_id=eq.${roomId}` }, () => void loadData())
    .subscribe();
}

async function claimHost() {
  if (!state.user || !state.room?.id) return;
  try {
    const { error } = await supabase.rpc("music_claim_host", { p_room_id: state.room.id });
    if (error) throw error;
    await loadData();
  } catch (error) {
    reportInternalError("karaoke claim host", error);
    toast("Không thể nhận quyền host karaoke.", "error");
  }
}

async function addTrack() {
  if (state.kind !== "karaoke" || !state.room?.id) return false;
  const url = $("#mediaUrlV2")?.value?.trim() || "";
  const id = youtubeId(url);
  if (!id) {
    toast("Link YouTube chưa hợp lệ.", "error");
    return true;
  }
  try {
    const { error } = await supabase.rpc("music_add_track", {
      p_room_id: state.room.id,
      p_youtube_url: url,
      p_youtube_id: id,
      p_title: `YouTube ${id}`
    });
    if (error) throw error;
    toast("Đã thêm bài vào hàng chờ.", "success");
    await loadData();
  } catch (error) {
    reportInternalError("karaoke add track", error);
    toast("Không thể thêm bài karaoke.", "error");
  }
  return true;
}

async function pushPlayback(playing, time = playerTime()) {
  if (!isHost() || !state.room?.id) return;
  const { error } = await supabase.rpc("music_update_playback", {
    p_room_id: state.room.id,
    p_playing: Boolean(playing),
    p_playback_time: Math.max(0, Number(time) || 0)
  });
  if (error) throw error;
}

async function togglePlayback() {
  if (!isHost()) return toast("Chỉ host mới điều khiển karaoke.", "error");
  try {
    const next = !Boolean(state.musicState?.playing);
    await pushPlayback(next, playerTime() || targetTime());
    state.musicState = { ...(state.musicState || {}), playing: next, playback_time: playerTime() || targetTime(), updated_at: new Date().toISOString() };
    await applyState(true);
  } catch (error) {
    reportInternalError("karaoke playback", error);
    toast("Không thể cập nhật karaoke.", "error");
  }
}

async function advanceQueue() {
  if (!isHost() || !state.room?.id) return;
  try {
    const { error } = await supabase.rpc("music_advance_queue", { p_room_id: state.room.id });
    if (error) throw error;
    await loadData();
  } catch (error) {
    reportInternalError("karaoke next", error);
    toast("Không thể chuyển bài tiếp theo.", "error");
  }
}

function startHeartbeat() {
  if (state.heartbeat) clearInterval(state.heartbeat);
  state.heartbeat = setInterval(() => {
    if (state.kind !== "karaoke" || !isHost() || !currentTrack()) return;
    void pushPlayback(playerPlaying(), playerTime()).catch((error) => reportInternalError("karaoke heartbeat", error));
  }, 5000);
}

async function open(detail = {}) {
  state.room = detail.room || null;
  state.kind = detail.kind || null;
  state.musicState = null;
  state.queue = [];
  destroyPlayer();
  renderControls();
  if (!state.room || state.kind !== "karaoke") return;
  try {
    await loadData();
    await startRealtime();
    startHeartbeat();
  } catch (error) {
    reportInternalError("karaoke sync boot", error);
    toast("Không thể tải trạng thái Karaoke.", "error");
  }
}

async function close() {
  state.room = null;
  state.kind = null;
  state.musicState = null;
  state.queue = [];
  if (state.heartbeat) clearInterval(state.heartbeat);
  state.heartbeat = null;
  await stopRealtime();
  destroyPlayer();
  renderControls();
}

function bind() {
  ensureControls();
  window.addEventListener("social-v2:open-media-room", (event) => void open(event.detail));
  $("#mediaRoomCloseV2")?.addEventListener("click", () => void close());
  $("#mediaRoomModalV2")?.addEventListener("click", (event) => {
    if (event.target.id === "mediaRoomModalV2") void close();
  });
  document.addEventListener("click", (event) => {
    if (event.target.closest("#mediaYoutubePlayV2") && state.kind === "karaoke") {
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      void addTrack();
    }
  }, true);
}

supabase.auth.getSession().then(({ data }) => { state.user = data.session?.user || null; });
supabase.auth.onAuthStateChange((_event, session) => {
  state.user = session?.user || null;
  if (!state.user) void close();
});
bind();
