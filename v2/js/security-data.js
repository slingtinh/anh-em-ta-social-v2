import { clearLegacyV2BrowserStorage, supabase } from "./supabase.js";

const PUBLIC_PROFILE_COLUMNS = "id,full_name,job_title,department_id,avatar_url";
const CURRENT_PROFILE_COLUMNS = `${PUBLIC_PROFILE_COLUMNS},role`;
const warnedCompat = new Set();

export function reportInternalError(scope) {
  const label = String(scope || "request").replace(/[^a-z0-9 -]/gi, "").slice(0, 48) || "request";
  console.warn(`[${label}] request failed`);
}

export function safeUserMessage(fallback = "Không thể hoàn tất yêu cầu.") {
  return fallback;
}

function isMissingRpc(error, functionName) {
  const code = String(error?.code || "").toUpperCase();
  const message = String(error?.message || "").toLowerCase();
  const fn = String(functionName || "").toLowerCase();
  return code === "PGRST202" || (
    Boolean(fn) &&
    message.includes(fn) &&
    (message.includes("could not find") || message.includes("schema cache") || message.includes("does not exist"))
  );
}

function warnCompatOnce(name) {
  if (warnedCompat.has(name)) return;
  warnedCompat.add(name);
  console.warn(`[security compatibility] ${name} chưa được cài; đang dùng fallback dữ liệu tối thiểu.`);
}

async function currentUserId() {
  const { data, error } = await supabase.auth.getSession();
  if (error) throw error;
  return data.session?.user?.id || null;
}

async function fallbackCurrentProfile() {
  const userId = await currentUserId();
  if (!userId) return null;
  const { data, error } = await supabase
    .from("profiles")
    .select(CURRENT_PROFILE_COLUMNS)
    .eq("id", userId)
    .maybeSingle();
  if (error) throw error;
  return data || null;
}

async function fallbackPublicProfiles() {
  const { data, error } = await supabase
    .from("profiles")
    .select(PUBLIC_PROFILE_COLUMNS)
    .order("full_name", { ascending: true });
  if (error) throw error;
  return Array.isArray(data) ? data : [];
}

async function fallbackAdminProfiles() {
  const current = await fallbackCurrentProfile();
  if (String(current?.role || "").toLowerCase() !== "admin") return [];
  const { data, error } = await supabase
    .from("profiles")
    .select(CURRENT_PROFILE_COLUMNS)
    .order("full_name", { ascending: true });
  if (error) throw error;
  return Array.isArray(data) ? data : [];
}

export async function loadCurrentProfileSafe() {
  const { data, error } = await supabase.rpc("social_current_profile_v2");
  if (!error) return data || null;
  if (!isMissingRpc(error, "social_current_profile_v2")) throw error;
  warnCompatOnce("social_current_profile_v2");
  return fallbackCurrentProfile();
}

export async function loadPublicProfilesSafe() {
  const { data, error } = await supabase.rpc("social_public_profiles_v2");
  if (!error) return Array.isArray(data) ? data : [];
  if (!isMissingRpc(error, "social_public_profiles_v2")) throw error;
  warnCompatOnce("social_public_profiles_v2");
  return fallbackPublicProfiles();
}

export async function loadBirthdaysSafe() {
  const { data, error } = await supabase.rpc("social_birthdays_v2");
  if (!error) return Array.isArray(data) ? data : [];
  if (!isMissingRpc(error, "social_birthdays_v2")) throw error;
  // Do not fall back to reading the legacy full DOB column in the browser.
  // Birthdays stay unavailable until the privacy-preserving RPC is installed.
  warnCompatOnce("social_birthdays_v2");
  return [];
}

export async function loadAdminProfilesSafe() {
  const { data, error } = await supabase.rpc("social_admin_profiles_v2");
  if (!error) return Array.isArray(data) ? data : [];
  if (!isMissingRpc(error, "social_admin_profiles_v2")) throw error;
  warnCompatOnce("social_admin_profiles_v2");
  return fallbackAdminProfiles();
}

export function clearV2LocalState(userId = null) {
  void userId;
  clearLegacyV2BrowserStorage();
}
