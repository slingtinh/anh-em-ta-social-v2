import { supabase } from "./supabase.js";
import { escapeHtml, relativeTime, toast } from "./ui.js";
import {
  loadBirthdaysSafe,
  loadCurrentProfileSafe,
  reportInternalError
} from "./security-data.js";

const $ = (selector) => document.querySelector(selector);
const state = { user: null, profile: null, birthdays: [], announcements: [], channel: null };

function birthdaysThisMonth(items = []) {
  const month = new Date().getMonth() + 1;
  return items
    .filter((item) => Number(item.birth_month) === month && Number(item.birth_day) >= 1)
    .sort((a, b) => Number(a.birth_day) - Number(b.birth_day))
    .slice(0, 4);
}

function visibleAnnouncements() {
  return state.announcements.filter((item) => {
    if (item.target_scope === "company" || !item.target_scope) return true;
    if (String(state.profile?.role || "").toLowerCase() === "admin") return true;
    return item.target_scope === "department" && String(item.department_id || "") === String(state.profile?.department_id || "");
  });
}

function announcementSummary(item) {
  const when = item.event_at || item.published_at || item.created_at;
  const time = when ? relativeTime(when) : "";
  const scope = item.target_scope === "department" ? "Phòng ban" : "Toàn công ty";
  return [scope, time].filter(Boolean).join(" · ");
}

function renderPanel() {
  const panels = document.querySelectorAll(".right-rail-v2 .side-panel-v2");
  const panel = [...panels].find((item) => item.querySelector(".panel-head-v2 strong")?.textContent?.includes("Nhịp công ty"));
  if (!panel) return;

  const birthdays = birthdaysThisMonth(state.birthdays);
  const announcements = visibleAnnouncements().slice(0, 3);
  panel.innerHTML = `
    <div class="panel-head-v2"><strong>Nhịp công ty</strong></div>
    <button class="pulse-row-v2" type="button" data-pulse-announcements-v2 style="width:100%;border:0;background:transparent;text-align:left">
      <span>📣</span><div><strong>Thông báo nội bộ</strong><small>${announcements.length ? `${announcements.length} cập nhật mới nhất` : "Chưa có thông báo đang hoạt động"}</small></div>
    </button>
    <button class="pulse-row-v2" type="button" data-pulse-birthdays-v2 style="width:100%;border:0;background:transparent;text-align:left">
      <span>🎂</span><div><strong>Sinh nhật tháng này</strong><small>${birthdays.length ? birthdays.map((item) => escapeHtml(item.full_name || "Thành viên")).join(" · ") : "Chưa có dữ liệu sinh nhật"}</small></div>
    </button>
    <a class="pulse-row-v2" href="#media" style="text-decoration:none;color:inherit"><span>🎮</span><div><strong>Game Hub</strong><small>Movie, Karaoke và mini game đồng nghiệp</small></div></a>
  `;

  panel.querySelector("[data-pulse-announcements-v2]")?.addEventListener("click", () => {
    if (!announcements.length) return toast("Chưa có thông báo nội bộ đang hoạt động.", "info");
    const text = announcements.map((item) => `${item.icon || "📣"} ${item.title || "Thông báo"}${announcementSummary(item) ? ` · ${announcementSummary(item)}` : ""}`).join("\n");
    toast(text, "info");
  });
  panel.querySelector("[data-pulse-birthdays-v2]")?.addEventListener("click", () => {
    if (!birthdays.length) return toast("Chưa có dữ liệu sinh nhật trong tháng này.", "info");
    toast(`🎂 Sinh nhật tháng này: ${birthdays.map((item) => item.full_name || "Thành viên").join(", ")}`, "success");
  });
}

async function refresh() {
  if (!state.user) return;
  try {
    const [profile, birthdays, announcementResult] = await Promise.all([
      loadCurrentProfileSafe(),
      loadBirthdaysSafe(),
      supabase
        .from("company_announcements_v139")
        .select("id,title,icon,target_scope,department_id,event_at,published_at,created_at,is_active")
        .eq("is_active", true)
        .order("published_at", { ascending: false })
        .limit(20)
    ]);

    state.profile = profile || null;
    state.birthdays = birthdays || [];

    if (announcementResult.error) {
      reportInternalError("company announcements", announcementResult.error);
      state.announcements = [];
    } else {
      state.announcements = announcementResult.data || [];
    }
    renderPanel();
  } catch (error) {
    reportInternalError("company pulse", error);
    state.birthdays = [];
    state.announcements = [];
    renderPanel();
  }
}

async function stopRealtime() {
  if (!state.channel) return;
  try { await supabase.removeChannel(state.channel); } catch {}
  state.channel = null;
}

async function startRealtime() {
  await stopRealtime();
  if (!state.user) return;
  state.channel = supabase
    .channel(`social-v2-company-pulse-${state.user.id}`)
    .on("postgres_changes", { event: "*", schema: "public", table: "company_announcements_v139" }, () => void refresh())
    .subscribe();
}

async function enter(user) {
  state.user = user || null;
  state.profile = null;
  state.birthdays = [];
  state.announcements = [];
  await stopRealtime();
  if (!state.user) {
    renderPanel();
    return;
  }
  await refresh();
  await startRealtime();
}

supabase.auth.onAuthStateChange((_event, session) => {
  window.setTimeout(() => void enter(session?.user || null), 0);
});
supabase.auth.getSession().then(({ data }) => enter(data.session?.user || null));
