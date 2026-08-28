(() => {
  "use strict";

  const LOGIN_FORM_ID = "loginFormV2";
  const SENSITIVE_URL_KEYS = new Set([
    "email", "password", "passwd", "pwd", "access_token", "refresh_token", "token"
  ]);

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

  // Install this capture-phase guard before credential fields receive names.
  // If the application module later fails to initialize, native form navigation
  // is still cancelled and credentials cannot be serialized by the browser.
  document.addEventListener("submit", (event) => {
    if (event.target?.id === LOGIN_FORM_ID) event.preventDefault();
  }, true);

  scrubSensitiveLocation();

  const form = document.getElementById(LOGIN_FORM_ID);
  if (form) {
    const fields = [
      { id: "loginEmailV2", name: "email" },
      { id: "loginPasswordV2", name: "password" }
    ];

    for (const field of fields) {
      const input = document.getElementById(field.id);
      if (input && form.contains(input)) input.setAttribute("name", field.name);
    }
    form.dataset.credentialGuard = "active";
  }

  window.addEventListener("pageshow", scrubSensitiveLocation);
})();
