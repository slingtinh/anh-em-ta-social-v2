import { supabase } from "./supabase.js";
import { FEED_PAGE_SIZE } from "./config.js";
import { loadCurrentProfileSafe, loadPublicProfilesSafe } from "./security-data.js";

// Temporary compatibility bridge for the V13 database constraint.
// V13 requires non-empty text even when a post contains an image.
// U+2063 is invisible in the legacy UI; Social 2.0 normalizes it back to "" on read.
// Remove this bridge after running v2/sql/001_allow_image_only_posts.sql at cutover.
const IMAGE_ONLY_CONTENT_SENTINEL = "\u2063";

const POST_FIELDS = "id,author_id,content,image_url,image_urls,audience_type,department_id,created_at,updated_at";
const COMMENT_FIELDS = "id,post_id,author_id,content,created_at,updated_at";
const REACTION_FIELDS = "id,post_id,user_id,reaction_type,created_at";
const NOTIFICATION_FIELDS = "id,actor_id,notification_type,is_read,created_at";

function normalizePostForRead(post) {
  if (!post) return post;
  if (post.content === IMAGE_ONLY_CONTENT_SENTINEL) {
    return { ...post, content: "" };
  }
  return post;
}

function normalizePostPayload(payload) {
  if (!payload) return payload;
  const content = String(payload.content ?? "");
  if (!content.trim() && payload.image_url) {
    return { ...payload, content: IMAGE_ONLY_CONTENT_SENTINEL };
  }
  return payload;
}

export async function getSession() {
  const { data, error } = await supabase.auth.getSession();
  if (error) throw new Error("AUTH_SESSION_UNAVAILABLE");
  return data.session || null;
}

export async function signIn(email, password) {
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw new Error("AUTH_SIGN_IN_FAILED");
  return data;
}

export async function signOut() {
  const { error } = await supabase.auth.signOut();
  if (error) throw new Error("AUTH_SIGN_OUT_FAILED");
}

export async function loadProfile(userId) {
  const profile = await loadCurrentProfileSafe();
  if (!profile || String(profile.id) !== String(userId)) return null;
  return profile;
}

export async function loadBootstrapData() {
  const [profilesData, departments, posts, comments, reactions, notifications] = await Promise.all([
    loadPublicProfilesSafe(),
    supabase.from("departments").select("id,name").order("name"),
    supabase.from("posts").select(POST_FIELDS).order("created_at", { ascending: false }).limit(FEED_PAGE_SIZE),
    supabase.from("comments").select(COMMENT_FIELDS).order("created_at", { ascending: true }),
    supabase.from("reactions").select(REACTION_FIELDS),
    supabase.from("notifications").select(NOTIFICATION_FIELDS).order("created_at", { ascending: false }).limit(50)
  ]);

  const errors = [departments.error, posts.error, comments.error, reactions.error, notifications.error].filter(Boolean);
  if (errors.length) throw errors[0];

  return {
    profiles: profilesData || [],
    departments: departments.data || [],
    posts: (posts.data || []).map(normalizePostForRead),
    comments: comments.data || [],
    reactions: reactions.data || [],
    notifications: notifications.data || []
  };
}

export async function createPost(payload) {
  const { error } = await supabase.from("posts").insert(normalizePostPayload(payload));
  if (error) throw error;
}

export async function updatePost(postId, payload) {
  const { error } = await supabase.from("posts").update(normalizePostPayload(payload)).eq("id", postId);
  if (error) throw error;
}

export async function deletePost(postId) {
  const { error } = await supabase.from("posts").delete().eq("id", postId);
  if (error) throw error;
}

export async function createComment(payload) {
  const { error } = await supabase.from("comments").insert(payload);
  if (error) throw error;
}

export async function toggleReaction({ postId, userId, reactionType, existing }) {
  if (existing?.reaction_type === reactionType) {
    const { error } = await supabase.from("reactions").delete().eq("id", existing.id);
    if (error) throw error;
    return;
  }

  if (existing) {
    const { error } = await supabase.from("reactions").update({ reaction_type: reactionType }).eq("id", existing.id);
    if (error) throw error;
    return;
  }

  const { error } = await supabase.from("reactions").insert({
    post_id: postId,
    user_id: userId,
    reaction_type: reactionType
  });
  if (error) throw error;
}

export async function markNotificationRead(id) {
  // RLS must restrict this update to the authenticated recipient. The V2
  // security verification script explicitly tests that another user's row id
  // cannot be marked read through a crafted direct request.
  const { error } = await supabase.from("notifications").update({ is_read: true }).eq("id", id);
  if (error) throw error;
}

export async function uploadPostImage(userId, file) {
  const ext = (file.name.split(".").pop() || "webp").toLowerCase().replace(/[^a-z0-9]/g, "");
  const objectPath = `${userId}/${crypto.randomUUID()}.${ext}`;
  const { error } = await supabase.storage.from("post-images").upload(objectPath, file, {
    cacheControl: "3600",
    upsert: false,
    contentType: file.type
  });
  if (error) throw error;
  const { data } = supabase.storage.from("post-images").getPublicUrl(objectPath);
  return data?.publicUrl || null;
}

export async function uploadPostImages(userId, files = []) {
  const urls = [];
  for (const file of files) {
    urls.push(await uploadPostImage(userId, file));
  }
  return urls.filter(Boolean);
}

export function getPostImageObjectPath(url) {
  if (!url) return null;
  const marker = "/storage/v1/object/public/post-images/";
  const index = String(url).indexOf(marker);
  if (index < 0) return null;
  return decodeURIComponent(String(url).slice(index + marker.length).split("?")[0]);
}

export async function removePostImages(urls = [], userId = "") {
  const paths = urls
    .map(getPostImageObjectPath)
    .filter((path) => path && (!userId || path.startsWith(`${userId}/`)));
  if (!paths.length) return;
  const { error } = await supabase.storage.from("post-images").remove(paths);
  if (error) throw error;
}
