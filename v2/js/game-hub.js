import { escapeHtml } from "./ui.js";

const $ = (selector) => document.querySelector(selector);
let active = false;

function randomDie() {
  return 1 + Math.floor(Math.random() * 6);
}

function rpsResult(user, bot) {
  if (user === bot) return "Hòa!";
  const wins = { "✊": "✌️", "✋": "✊", "✌️": "✋" };
  return wins[user] === bot ? "Bạn thắng! 🎉" : "Máy thắng 😄";
}

function renderGameStage(room) {
  const stage = $("#mediaPlayerStageV2");
  if (!stage) return;
  stage.innerHTML = `
    <div style="width:min(620px,100%);padding:24px;color:#fff;text-align:left">
      <div style="text-align:center;margin-bottom:20px"><div style="font-size:44px">🎮</div><h3 style="margin:8px 0 4px">${escapeHtml(room?.name || "Game Hub")}</h3><small style="color:#9eabc7">Mini game giải lao — không ghi dữ liệu chung</small></div>
      <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px">
        <section style="padding:16px;border:1px solid #26334f;border-radius:16px;background:#10182a">
          <strong>🎲 Xúc xắc</strong><p id="gameDiceResultV2" style="font-size:34px;margin:14px 0">⚀</p><button id="gameDiceV2" type="button" style="height:38px;border:0;border-radius:10px;padding:0 14px;font-weight:800">Lắc xúc xắc</button>
        </section>
        <section style="padding:16px;border:1px solid #26334f;border-radius:16px;background:#10182a">
          <strong>✊ Oẳn tù tì</strong><p id="gameRpsResultV2" style="min-height:34px;margin:14px 0;color:#cbd5e1">Chọn một nước</p><div style="display:flex;gap:7px"><button data-rps-v2="✊" type="button" aria-label="Búa">✊</button><button data-rps-v2="✋" type="button" aria-label="Bao">✋</button><button data-rps-v2="✌️" type="button" aria-label="Kéo">✌️</button></div>
        </section>
      </div>
    </div>`;

  $("#gameDiceV2")?.addEventListener("click", () => {
    const value = randomDie();
    const faces = ["⚀", "⚁", "⚂", "⚃", "⚄", "⚅"];
    $("#gameDiceResultV2").textContent = `${faces[value - 1]}  ${value}`;
  });
  stage.querySelectorAll("[data-rps-v2]").forEach((button) => {
    button.addEventListener("click", () => {
      const choices = ["✊", "✋", "✌️"];
      const user = button.dataset.rpsV2;
      const bot = choices[Math.floor(Math.random() * choices.length)];
      $("#gameRpsResultV2").textContent = `${user} vs ${bot} — ${rpsResult(user, bot)}`;
    });
  });
}

function openGame(room) {
  active = true;
  const modal = $("#mediaRoomModalV2");
  if (!modal) return;
  $("#mediaRoomKindV2").textContent = "🎮 Game Hub";
  $("#mediaRoomTitleV2").textContent = room?.name || "Game Hub";
  const tools = $(".media-player-tools-v2");
  if (tools) tools.hidden = true;
  const hint = $("#mediaRoomHintV2");
  if (hint) hint.textContent = "Game Hub chạy local trong trình duyệt. Không thay đổi dữ liệu chung.";
  renderGameStage(room);
  modal.hidden = false;
  modal.setAttribute("aria-hidden", "false");
}

function closeGame() {
  if (!active) return;
  active = false;
  const tools = $(".media-player-tools-v2");
  if (tools) tools.hidden = false;
}

function bind() {
  window.addEventListener("social-v2:open-media-room", (event) => {
    if (event.detail?.kind === "game") openGame(event.detail.room || null);
  });
  $("#mediaRoomCloseV2")?.addEventListener("click", closeGame);
  $("#mediaRoomModalV2")?.addEventListener("click", (event) => {
    if (event.target.id === "mediaRoomModalV2") closeGame();
  });
  window.addEventListener("keydown", (event) => {
    if (event.key === "Escape") closeGame();
  });
}

bind();
