const $ = (selector) => document.querySelector(selector);

function bindProfileChip() {
  document.addEventListener("click", (event) => {
    const chip = event.target.closest("#logoutV2");
    if (!chip) return;
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();
    location.hash = "#profile";
  }, true);
}

function bindNotificationDismiss() {
  document.addEventListener("click", (event) => {
    const panel = $("#notificationPanelV2");
    if (!panel?.classList.contains("open")) return;
    if (event.target.closest(".notification-wrap-v2")) return;
    panel.classList.remove("open");
  });
}

function improveAria() {
  $("#notificationToggleV2")?.setAttribute("aria-label", "Mở thông báo");
  $("#notificationToggleV2")?.setAttribute("aria-haspopup", "true");
  $("#logoutV2")?.setAttribute("aria-label", "Mở hồ sơ của tôi");
  $("#mediaRoomCloseV2")?.setAttribute("aria-label", "Đóng phòng giải trí");

  document.querySelectorAll(".nav-v2 a,.bottom-nav-v2 a").forEach((link) => {
    if (!link.getAttribute("aria-label")) {
      const text = link.textContent?.replace(/\s+/g, " ").trim();
      if (text) link.setAttribute("aria-label", text);
    }
  });
}

function bindModalFocus() {
  const composer = $("#composerV2");
  const media = $("#mediaRoomModalV2");
  [composer, media].filter(Boolean).forEach((modal) => {
    modal.addEventListener("keydown", (event) => {
      if (event.key !== "Tab") return;
      const focusable = [...modal.querySelectorAll('button:not([disabled]),input:not([disabled]),textarea:not([disabled]),select:not([disabled]),a[href],[tabindex]:not([tabindex="-1"])')]
        .filter((node) => !node.hidden && node.offsetParent !== null);
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable.at(-1);
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    });
  });
}

bindProfileChip();
bindNotificationDismiss();
improveAria();
bindModalFocus();
