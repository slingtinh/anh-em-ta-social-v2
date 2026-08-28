(() => {
  "use strict";

  const LOGIN_FORM_ID = "loginFormV2";
  const SENSITIVE_URL_KEYS = new Set([
    "email", "password", "passwd", "pwd", "access_token", "refresh_token", "token"
  ]);
  const scriptUrl = new URL(document.currentScript?.src || "./js/auth-guard.js", document.baseURI);
  const serviceWorkerUrl = new URL("../sw.js", scriptUrl);
  const serviceWorkerScope = new URL("../", scriptUrl);
  const EXPECTED_CACHE_NAME = "internal-social-v2-runtime-10";
  const LEGACY_CACHE_PREFIXES = ["internal-social-v2-", ["digi", "one-social-v2-"].join("")];
  let reloadingForControllerChange = false;

  function scrubSensitiveLocation() {
    try {
      const url = new URL(window.location.href);
      let changed = false;

      for (const key of [...url.searchParams.keys()]) {
        if (!SENSITIVE_URL_KEYS.has(String(key).toLowerCase())) continue;
        url.searchParams.delete(key);
        changed = true;
      }

      const hash = url.hash.slice(1);
      if (/(?:^|[?&])(?:email|password|passwd|pwd|access_token|refresh_token|token)=/i.test(hash)) {
        url.hash = "";
        changed = true;
      }

      if (!changed) return;
      const query = url.searchParams.toString();
      history.replaceState(null, document.title, `${url.pathname}${query ? `?${query}` : ""}${url.hash}`);
    } catch {
      // URL cleanup must never block the login screen.
    }
  }

  // This guard runs from <head>, before the external auth runtime or application
  // modules. The credential controls never receive names, so this listener is
  // defense in depth rather than the boundary that prevents serialization.
  document.addEventListener("submit", (event) => {
    if (event.target?.id === LOGIN_FORM_ID) event.preventDefault();
  }, true);

  scrubSensitiveLocation();

  function markCredentialBoundary() {
    const form = document.getElementById(LOGIN_FORM_ID);
    const email = document.getElementById("loginEmailV2");
    const password = document.getElementById("loginPasswordV2");
    if (!form || !email || !password) return;

    // Never make either input a successful native form control. IDs and
    // standard autocomplete tokens are sufficient for the in-memory handler
    // and safe password-manager autofill.
    email.removeAttribute("name");
    password.removeAttribute("name");
    form.dataset.credentialGuard = "intrinsic";
  }

  async function updateServiceWorkerEarly() {
    if (!("serviceWorker" in navigator)) return;
    if (!window.isSecureContext && location.hostname !== "127.0.0.1" && location.hostname !== "localhost") return;

    try {
      const existingRegistration = await navigator.serviceWorker.getRegistration(serviceWorkerScope.href);
      if (existingRegistration) {
        const activeCacheName = await new Promise((resolve) => {
          const worker = existingRegistration.active;
          if (!worker) {
            resolve(null);
            return;
          }
          const channel = new MessageChannel();
          const timeout = window.setTimeout(() => resolve(null), 500);
          channel.port1.onmessage = (event) => {
            window.clearTimeout(timeout);
            resolve(event.data?.type === "SOCIAL_V2_SW_VERSION" ? event.data.cacheName : null);
          };
          worker.postMessage({ type: "GET_VERSION" }, [channel.port2]);
        });

        // Legacy V2 workers do not answer the version probe. Remove only this
        // exact V2 registration and its known cache namespaces, then register
        // the reviewed worker from a clean state. No incognito/manual clear is
        // required, and unrelated origin caches are left untouched.
        if (activeCacheName !== EXPECTED_CACHE_NAME) {
          await existingRegistration.unregister();
          const cacheNames = await caches.keys();
          await Promise.all(cacheNames
            .filter((name) => LEGACY_CACHE_PREFIXES.some((prefix) => name.startsWith(prefix)))
            .map((name) => caches.delete(name)));
        }
      }

      const registration = await navigator.serviceWorker.register(serviceWorkerUrl.href, {
        scope: serviceWorkerScope.href,
        updateViaCache: "none"
      });

      const promoteWaitingWorker = () => {
        if (registration.waiting) registration.waiting.postMessage({ type: "SKIP_WAITING" });
        const installing = registration.installing;
        if (!installing || installing.__socialV2PromotionWatched) return;
        installing.__socialV2PromotionWatched = true;
        installing.addEventListener("statechange", () => {
          if (installing.state === "installed") {
            (registration.waiting || installing).postMessage({ type: "SKIP_WAITING" });
          }
        });
      };

      registration.addEventListener("updatefound", promoteWaitingWorker);
      promoteWaitingWorker();
      const promotionTimer = window.setInterval(promoteWaitingWorker, 250);
      window.setTimeout(() => window.clearInterval(promotionTimer), 30_000);
      await registration.update().catch(() => {});
      promoteWaitingWorker();

      navigator.serviceWorker.addEventListener("controllerchange", () => {
        window.clearInterval(promotionTimer);
        if (reloadingForControllerChange) return;
        const controllerPath = navigator.serviceWorker.controller?.scriptURL
          ? new URL(navigator.serviceWorker.controller.scriptURL).pathname
          : "";
        if (controllerPath !== serviceWorkerUrl.pathname) return;
        reloadingForControllerChange = true;
        location.reload();
      });
    } catch {
      console.warn("Social 2.0 service worker update failed");
    }
  }

  document.addEventListener("DOMContentLoaded", markCredentialBoundary, { once: true });
  window.addEventListener("pageshow", scrubSensitiveLocation);
  void updateServiceWorkerEarly();
})();
