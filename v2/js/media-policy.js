import { toast } from "./ui.js";

let activeKind = null;

function syncLocalMediaControl() {
  const label = document.querySelector('.media-player-tools-v2 label');
  if (!label) return;
  const shared = activeKind === "movie" || activeKind === "karaoke";
  label.hidden = shared;
  label.title = shared ? "Video local chưa hỗ trợ đồng bộ đa thiết bị" : "Chọn video local";
}

window.addEventListener("social-v2:open-media-room", (event) => {
  activeKind = event.detail?.kind || null;
  syncLocalMediaControl();
});

document.querySelector("#mediaRoomCloseV2")?.addEventListener("click", () => {
  activeKind = null;
  syncLocalMediaControl();
});

document.querySelector("#mediaRoomModalV2")?.addEventListener("click", (event) => {
  if (event.target.id !== "mediaRoomModalV2") return;
  activeKind = null;
  syncLocalMediaControl();
});

document.addEventListener("change", (event) => {
  if (event.target?.id !== "mediaLocalInputV2") return;
  if (activeKind !== "movie" && activeKind !== "karaoke") return;
  event.preventDefault();
  event.stopPropagation();
  event.stopImmediatePropagation();
  event.target.value = "";
  toast("Video local chưa thể đồng bộ an toàn giữa nhiều thiết bị. Hãy dùng YouTube cho phòng chung.", "info");
}, true);

syncLocalMediaControl();
