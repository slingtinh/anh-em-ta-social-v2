import { supabase } from "./supabase.js";
import { loadCurrentProfileSafe, reportInternalError } from "./security-data.js";

const mentionButton = document.querySelector("#chatMentionToggleV2");
const chatInput = document.querySelector("#chatInputV2");
let currentUserIsAdminV2 = false;

mentionButton?.addEventListener("click", () => {
  if (!chatInput) return;

  const start = Number(chatInput.selectionStart ?? chatInput.value.length);
  const end = Number(chatInput.selectionEnd ?? start);
  const before = chatInput.value.slice(0, start);
  const needsSpace = before && !/\s$/.test(before);
  const token = `${needsSpace ? " " : ""}@`;

  chatInput.value = `${before}${token}${chatInput.value.slice(end)}`;
  const next = start + token.length;
  chatInput.setSelectionRange(next, next);
  chatInput.focus();
  chatInput.dispatchEvent(new Event("input", { bubbles: true }));
});

function applyAdminVisibilityV2(isAdmin) {
  currentUserIsAdminV2 = Boolean(isAdmin);

  const memberNav = document.querySelector('.nav-v2 a[href="#people"]');
  if (memberNav) memberNav.hidden = !currentUserIsAdminV2;

  const viewAllMembers = document.querySelector("#people .panel-head-v2 button");
  if (viewAllMembers) viewAllMembers.hidden = !currentUserIsAdminV2;

  if (!currentUserIsAdminV2 && location.hash === "#people") {
    location.hash = "#feed";
  }
}

async function syncAdminVisibilityV2(user) {
  if (!user?.id) {
    applyAdminVisibilityV2(false);
    return;
  }

  try {
    const profile = await loadCurrentProfileSafe();
    applyAdminVisibilityV2(String(profile?.role || "").toLowerCase() === "admin");
  } catch (error) {
    reportInternalError("admin visibility", error);
    applyAdminVisibilityV2(false);
  }
}

function bindAdminVisibilityV2() {
  applyAdminVisibilityV2(false);

  supabase.auth.onAuthStateChange((_event, session) => {
    window.setTimeout(() => void syncAdminVisibilityV2(session?.user || null), 0);
  });

  void supabase.auth.getSession().then(({ data }) => syncAdminVisibilityV2(data.session?.user || null));

  window.addEventListener("hashchange", () => {
    if (!currentUserIsAdminV2 && location.hash === "#people") location.hash = "#feed";
  });
}

bindAdminVisibilityV2();
void import("./enhancements.js");
