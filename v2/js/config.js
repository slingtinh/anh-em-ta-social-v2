export const APP_VERSION = "2.0.0-rc.1.4";

// Browser configuration is public by definition. Deployments may inject a
// window.__SOCIAL_V2_PUBLIC_CONFIG__ object before this module loads; the
// bundled fallback contains only the public Supabase project URL and a
// publishable key. Never place privileged database keys or user credentials here.
const bundledPublicConfig = Object.freeze({
  supabaseUrl: "https://ztxedsfmpbdcgihtrzww.supabase.co",
  supabasePublishableKey: "sb_publishable_oZ3W1vPaHM5enPAbXkMs4g_n_fFDKQI"
});
const runtimePublicConfig = globalThis.__SOCIAL_V2_PUBLIC_CONFIG__ || {};

export const SUPABASE_URL = String(runtimePublicConfig.supabaseUrl || bundledPublicConfig.supabaseUrl).trim();
export const SUPABASE_PUBLISHABLE_KEY = String(
  runtimePublicConfig.supabasePublishableKey || bundledPublicConfig.supabasePublishableKey
).trim();

if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(SUPABASE_URL)) {
  throw new Error("Social 2.0 public Supabase URL is invalid.");
}
if (!SUPABASE_PUBLISHABLE_KEY.startsWith("sb_publishable_")) {
  throw new Error("Social 2.0 requires a Supabase publishable key.");
}

export const FEED_PAGE_SIZE = 30;
export const MAX_POST_LENGTH = 600;
export const MAX_POST_IMAGES = 4;
export const MAX_IMAGE_SOURCE_BYTES = 20 * 1024 * 1024;

export const REACTIONS = [
  { type: "good_job", emoji: "👏", label: "Good Job" },
  { type: "thanks", emoji: "🤝", label: "Thanks" },
  { type: "great_idea", emoji: "💡", label: "Great Idea" },
  { type: "excellent", emoji: "🔥", label: "Excellent" },
  { type: "support", emoji: "❤️", label: "Support" }
];
