import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from "./config.js";

if (!window.supabase) {
  throw new Error("Supabase SDK chưa được nạp.");
}

const PUBLIC_PROFILE_COLUMNS = "id,full_name,job_title,department_id,avatar_url";

// Console output must not become a side channel for SQL/RLS details, tokens,
// payloads, emails or other personal data, including during localhost tests.
if (!window.__socialV2ConsolePrivacyInstalled) {
  window.__socialV2ConsolePrivacyInstalled = true;
  const nativeError = console.error.bind(console);
  const nativeWarn = console.warn.bind(console);
  console.error = () => nativeError("Social 2.0 runtime error");
  console.warn = (...args) => {
    const label = typeof args[0] === "string" && args[0].length <= 80
      ? args[0]
        .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, "[private]")
        .replace(/[:].*$/, "")
      : "Social 2.0 runtime warning";
    nativeWarn(label);
  };
  window.addEventListener("unhandledrejection", (event) => {
    event.preventDefault();
    nativeError("Social 2.0 unhandled request error");
  });
  window.addEventListener("error", (event) => {
    event.preventDefault();
    nativeError("Social 2.0 runtime error");
  });
}

const projectRef = new URL(SUPABASE_URL).hostname.split(".")[0];
const legacyAuthKey = `sb-${projectRef}-auth-token`;
const legacyV2Prefixes = ["internal-social-v2:", "social-v2:"];

function storageKeys(storage) {
  const keys = [];
  for (let index = 0; index < storage.length; index += 1) {
    const key = storage.key(index);
    if (key) keys.push(key);
  }
  return keys;
}

export function clearLegacyV2BrowserStorage() {
  for (const storageName of ["localStorage", "sessionStorage"]) {
    try {
      const storage = window[storageName];
      for (const key of storageKeys(storage)) {
        const isLegacyAuth = storageName === "sessionStorage"
          && (key === legacyAuthKey || key.startsWith(`${legacyAuthKey}.`));
        const isLegacyV2State = legacyV2Prefixes.some((prefix) => key.startsWith(prefix));
        if (isLegacyAuth || isLegacyV2State) storage.removeItem(key);
      }
    } catch {
      // Storage can be unavailable in locked-down/private browser contexts.
    }
  }
}

// RC1.2 persisted the Supabase session in sessionStorage, which also persisted
// the auth user's email. Purge that legacy state before creating the new client.
clearLegacyV2BrowserStorage();

const noStoreFetch = (input, init = {}) => fetch(input, {
  ...init,
  cache: "no-store"
});

const client = window.supabase.createClient(
  SUPABASE_URL,
  SUPABASE_PUBLISHABLE_KEY,
  {
    auth: {
      // Keep credentials only in runtime memory. Reloading the page requires a
      // fresh login; no auth token or auth-user email is written to Web Storage.
      persistSession: false,
      autoRefreshToken: true,
      // Social 2.0 currently uses password login. Avoid accepting auth tokens
      // from arbitrary URLs until a dedicated reset/callback route is added.
      detectSessionInUrl: false
    },
    global: { fetch: noStoreFetch }
  }
);

// Transitional defense-in-depth while the remaining legacy-compatible V2
// modules are moved to the explicit safe profile RPCs. If any V2 module still
// asks for profiles.* the client rewrites that request to the public social
// identity whitelist. This is data minimization, NOT the authorization layer;
// the database cutover migration must still revoke broad raw profile access.
const nativeFrom = client.from.bind(client);
client.from = (relation) => {
  const builder = nativeFrom(relation);
  if (String(relation) !== "profiles") return builder;

  const nativeSelect = builder.select.bind(builder);
  builder.select = (columns = "*", options) => {
    const requested = String(columns ?? "*").trim();
    return nativeSelect(requested === "*" ? PUBLIC_PROFILE_COLUMNS : columns, options);
  };
  return builder;
};

// Supabase auth listeners must return quickly. Several Social 2.0 feature
// modules perform async Supabase work when the session changes; returning
// those promises directly from onAuthStateChange can hold the auth lock and
// make sign-in/sign-out appear to hang. Defer every listener to the next task.
const nativeOnAuthStateChange = client.auth.onAuthStateChange.bind(client.auth);
client.auth.onAuthStateChange = (callback) => nativeOnAuthStateChange((event, session) => {
  setTimeout(() => {
    try {
      Promise.resolve(callback(event, session)).catch(() => {
        console.warn("Social 2.0 auth listener failed");
      });
    } catch {
      console.warn("Social 2.0 auth listener failed");
    }
  }, 0);
});

export const supabase = client;
