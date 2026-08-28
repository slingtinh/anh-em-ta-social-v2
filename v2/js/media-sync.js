import { supabase } from "./supabase.js";
import { toast } from "./ui.js";
import { reportInternalError } from "./security-data.js";

const state = {
  user: null,
  room: null,
  kind: null,
  movieState: null,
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

function isMovieHost() {
  return Boolean(state.user?.id && state.movieState?.host_id && String(state.movieState.host_id) === String(state.user.id));
}

function targetTime(movieState = state.movieState) {
  if (!movieState) return 0;
  let time = Math.max(0, Number(movieState.playback_time || 0));
  if (movieState.playing && movieState.updated_at) {
    const updated = Date.parse(movieState.updated_at);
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
  if (!tools || $("#mediaSyncControlsV2")) return;
  const wrap = document.createElement("div");
  wrap.id = "mediaSyncControlsV2";
  wrap.style.cssText = "grid-column:1/-1;display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding-top:4px";
  wrap.innerHTML = `
    <button id="mediaClaimHostV2" type="button">👑 Nhận host</button>
    <button id="mediaPlayPauseV2" type="button">▶ Phát</button>
    <button id="mediaSyncNowV2" type="button">↻ Đồng bộ</button>
    <small id="mediaSyncStatusV2" style="color:var(--muted);font-size:9px"></small>
  `;
  tools.appendChild(wrap);

  $("#mediaClaimHostV2")?.addEventListener("click", claimHost);
  $("#mediaPlayPauseV2")?.addEventListener("click", togglePlayback);
  $("#mediaSyncNowV2")?.addEventListener("click", () => applyMovieState(true));
}

function renderControls() {
  ensureControls();
  const movie = state.kind === "movie";
  const controls = $("#mediaSyncControlsV2");
  if (controls) controls.hidden = !movie;
  if (!movie) return;

  const host = isMovieHost();
  const claim = $("#mediaClaimHostV2");
  const play = $("#mediaPlayPauseV2");
  const sync = $("#mediaSyncNowV2");
  const status = $("#mediaSyncStatusV2");

  if (claim) {
    claim.disabled = host;
    claim.textContent = host ? "👑 Bạn đang là host" : state.movieState?.host_id ? "👑 Host đã có" : "👑 Nhận host";
  }
  if (play) {
    play.disabled = !host || !state.movieState?.media_url;
    play.textContent = state.movieState?.playing ? "⏸ Tạm dừng" : "▶ Phát";
  }
  if (sync) sync.disabled = !state.movieState?.media_url;
  if (status) {
    status.textContent = !state.movieState
      ? "Đang tải trạng thái…"
      : host
        ? "Host · điều khiển được đồng bộ tới phòng"
        : state.movieState.host_id
          ? "Viewer · playback theo host"
          : "Phòng chưa có host";
  }

  const hint = $("#mediaRoomHintV2");
  if (hint && movie) hint.textContent = "Movie Party đồng bộ bằng trạng thái phòng hiện có. Chỉ host được đổi media/play/pause/seek; viewer tự đồng bộ realtime.";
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

async function ensureMoviePlayer() {
  const movieState = state.movieState;
  if (!movieState?.media_url || movieState.media_kind !== "youtube") return null;
  const id = youtubeId(movieState.media_url);
  if (!id) return null;

  await loadYouTubeApi();
  const stage = $("#mediaPlayerStageV2");
  if (!stage) return null;

  const existingId = stage.dataset.youtubeIdV2;
  if (state.player && existingId === id) return state.playerReady;

  destroyPlayer();
  stage.dataset.youtubeIdV2 = id;
  stage.innerHTML = `<div id="mediaYouTubePlayerV2" style="width:100%;height:100%"></div>`;

  state.playerReady = new Promise((resolve) => {
    state.player = new window.YT.Player("mediaYouTubePlayerV2", {
      videoId: id,
      playerVars: { playsinline: 1, rel: 0 },
      events: {
        onReady: () => resolve(state.player),
        onStateChange: () => {
          if (!state.applyingRemote) renderControls();
        }
      }
    });
  });
  return state.playerReady;
}

async function applyMovieState(force = false) {
  if (state.kind !== "movie" || !state.movieState?.media_url) return;
  if (state.movieState.media_kind !== "youtube") return;
  const player = await ensureMoviePlayer();
  if (!player) return;

  const target = targetTime();
  const current = playerTime();
  const drift = Math.abs(current - target);
  state.applyingRemote = true;
  try {
    if (force || drift > 2.25) player.seekTo?.(target, true);
    if (state.movieState.playing) player.playVideo?.();
    else player.pauseVideo?.();
  } finally {
    window.setTimeout(() => { state.applyingRemote = false; }, 150);
  }
  renderControls();
}

async function loadMovieState() {
  if (!state.room?.id) return;
  const { data, error } = await supabase
    .from("room_movie_state")
    .select("room_id,host_id,media_url,media_kind,media_title,playing,playback_time,updated_at")
    .eq("room_id", state.room.id)
    .maybeSingle();
  if (error) throw error;
  state.movieState = data || null;
  renderControls();
  await applyMovieState(true);
}

async function stopRealtime() {
  if (state.channel) {
    try { await supabase.removeChannel(state.channel); } catch {}
  }
  state.channel = null;
}

async function startRealtime() {
  await stopRealtime();
  if (!state.room?.id || state.kind !== "movie") return;
  state.channel = supabase
    .channel(`social-v2-movie-${state.room.id}`)
    .on("postgres_changes", {
      event: "*",
      schema: "public",
      table: "room_movie_state",
      filter: `room_id=eq.${state.room.id}`
    }, async (payload) => {
      const previousMedia = `${state.movieState?.media_kind || ""}|${state.movieState?.media_url || ""}`;
      state.movieState = payload.new || null;
      const nextMedia = `${state.movieState?.media_kind || ""}|${state.movieState?.media_url || ""}`;
      if (previousMedia !== nextMedia) destroyPlayer();
      renderControls();
      await applyMovieState(previousMedia !== nextMedia);
    })
    .subscribe();
}

async function claimHost() {
  if (!state.user || !state.room?.id || state.kind !== "movie") return;
  try {
    const { error } = await supabase.rpc("movie_claim_host", { p_room_id: state.room.id });
    if (error) throw error;
    await loadMovieState();
  } catch (error) {
    reportInternalError("movie claim host", error);
    toast("Không thể nhận quyền host.", "error");
  }
}

async function setYoutubeMedia() {
  if (state.kind !== "movie") return false;
  if (!isMovieHost()) {
    toast("Chỉ host mới có thể đổi video của phòng.", "error");
    return true;
  }
  const value = $("#mediaUrlV2")?.value?.trim() || "";
  if (!youtubeId(value)) {
    toast("Link YouTube chưa hợp lệ.", "error");
    return true;
  }
  try {
    const { error } = await supabase.rpc("movie_set_media", {
      p_room_id: state.room.id,
      p_media_url: value,
      p_media_title: "Movie Party",
      p_media_kind: "youtube"
    });
    if (error) throw error;
    await loadMovieState();
  } catch (error) {
    reportInternalError("movie set media", error);
    toast("Không thể đổi video của phòng.", "error");
  }
  return true;
}

async function pushPlayback(playing, time = playerTime()) {
  if (!isMovieHost() || !state.room?.id) return;
  const { error } = await supabase.rpc("movie_update_playback", {
    p_room_id: state.room.id,
    p_playing: Boolean(playing),
    p_current_time: Math.max(0, Number(time) || 0)
  });
  if (error) throw error;
}

async function togglePlayback() {
  if (!isMovieHost()) return toast("Chỉ host mới điều khiển playback.", "error");
  try {
    const nextPlaying = !Boolean(state.movieState?.playing);
    await pushPlayback(nextPlaying, playerTime() || targetTime());
    state.movieState = {
      ...(state.movieState || {}),
      playing: nextPlaying,
      playback_time: playerTime() || targetTime(),
      updated_at: new Date().toISOString()
    };
    await applyMovieState(true);
  } catch (error) {
    reportInternalError("movie playback", error);
    toast("Không thể cập nhật playback.", "error");
  }
}

function startHeartbeat() {
  if (state.heartbeat) clearInterval(state.heartbeat);
  state.heartbeat = setInterval(() => {
    if (state.kind !== "movie" || !isMovieHost() || !state.movieState?.media_url) return;
    void pushPlayback(playerPlaying(), playerTime()).catch((error) => reportInternalError("movie heartbeat", error));
  }, 5000);
}

async function open(detail = {}) {
  state.room = detail.room || null;
  state.kind = detail.kind || null;
  state.movieState = null;
  destroyPlayer();
  renderControls();
  if (!state.room || state.kind !== "movie") return;
  try {
    await loadMovieState();
    await startRealtime();
    startHeartbeat();
  } catch (error) {
    reportInternalError("movie sync boot", error);
    toast("Không thể tải trạng thái Movie Party.", "error");
  }
}

async function close() {
  state.room = null;
  state.kind = null;
  state.movieState = null;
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
    if (event.target.closest("#mediaYoutubePlayV2") && state.kind === "movie") {
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      void setYoutubeMedia();
    }
  }, true);
}

supabase.auth.getSession().then(({ data }) => { state.user = data.session?.user || null; });
supabase.auth.onAuthStateChange((_event, session) => {
  state.user = session?.user || null;
  if (!state.user) void close();
});
bind();
