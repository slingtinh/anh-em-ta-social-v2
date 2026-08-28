export const $ = (selector, root = document) => root.querySelector(selector);
export const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

const BACKEND_DETAIL_PATTERN = /(?:row[- ]level security|permission denied|violates|duplicate key|foreign key|postgres|postgrest|pgrst\d*|sqlstate|relation\s+['"]|column\s+['"]|schema\s+['"]|jwt|rls|service[_ -]?role|security definer|function\s+[\w.]+\(|could not find the function|schema cache|42703|42501|23505|23503)/i;

export function escapeHtml(value = "") {
  return String(value).replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
  })[char]);
}

export function initials(name = "") {
  return String(name).trim().split(/\s+/).slice(-2).map((part) => part[0]?.toUpperCase() || "").join("") || "?";
}

export function relativeTime(value) {
  if (!value) return "";
  const date = new Date(value);
  const seconds = Math.max(0, Math.floor((Date.now() - date.getTime()) / 1000));
  if (seconds < 60) return "Vừa xong";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} phút trước`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} giờ trước`;
  const days = Math.floor(hours / 24);
  if (days === 1) return "Hôm qua";
  if (days < 7) return `${days} ngày trước`;
  return date.toLocaleDateString("vi-VN");
}

export function privacySafeToastMessage(message) {
  const text = String(message ?? "").trim();
  if (!text) return "Không thể hoàn tất yêu cầu. Vui lòng thử lại.";

  // User-visible UI is sanitized even during localhost testing. Detailed
  // Supabase/Postgres/RLS/auth diagnostics must never appear in a toast.
  if (/invalid login credentials|email or password/i.test(text)) {
    return "Email hoặc mật khẩu không đúng.";
  }
  if (/email not confirmed/i.test(text)) {
    return "Tài khoản chưa được xác nhận.";
  }
  if (/network|failed to fetch|load failed/i.test(text)) {
    return "Không thể kết nối máy chủ. Vui lòng thử lại.";
  }
  if (BACKEND_DETAIL_PATTERN.test(text)) {
    return "Không thể hoàn tất yêu cầu. Vui lòng thử lại.";
  }
  if (/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i.test(text) || /https?:\/\//i.test(text)) {
    return "Không thể hoàn tất yêu cầu. Vui lòng thử lại.";
  }
  return text.length > 280 ? "Không thể hoàn tất yêu cầu. Vui lòng thử lại." : text;
}

export function toast(message, type = "info") {
  const el = $("#toastV2");
  if (!el) return;
  el.textContent = privacySafeToastMessage(message);
  el.dataset.type = type;
  el.classList.add("show");
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => el.classList.remove("show"), 2600);
}

export function avatar(profile, size = "md") {
  const name = profile?.full_name || "Thành viên";
  if (profile?.avatar_url) {
    return `<span class="avatar-v2 avatar-${size}"><img src="${escapeHtml(profile.avatar_url)}" alt="${escapeHtml(name)}" loading="lazy"></span>`;
  }
  return `<span class="avatar-v2 avatar-${size}" aria-label="${escapeHtml(name)}">${escapeHtml(initials(name))}</span>`;
}
