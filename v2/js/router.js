const ROUTES = new Set(["feed", "chat", "media", "saved", "profile", "people", "admin"]);
const UTILITY_ROUTES = new Set(["saved", "profile", "people", "admin"]);

function routeFromHash() {
  const raw = (location.hash || "#feed").slice(1);
  if (raw.startsWith("post-")) return { name: "feed", anchor: raw };
  const name = raw.split(/[/?]/, 1)[0] || "feed";
  return { name: ROUTES.has(name) ? name : "feed", anchor: null };
}

function setHidden(selector, hidden) {
  const node = document.querySelector(selector);
  if (node) node.hidden = Boolean(hidden);
}

export function syncRouteV2() {
  const route = routeFromHash();
  const isChat = route.name === "chat";
  const isMedia = route.name === "media";
  const isUtility = UTILITY_ROUTES.has(route.name);

  setHidden("#mainLayoutV2", isChat || isMedia || isUtility);
  setHidden("#chatViewV2", !isChat);
  setHidden("#mediaViewV2", !isMedia);
  setHidden("#utilityViewV2", !isUtility);

  document.querySelectorAll(".nav-v2 a,.bottom-nav-v2 a").forEach((link) => {
    const target = (link.getAttribute("href") || "").replace(/^#/, "");
    const active = route.name === "feed" ? target === "feed" : target === route.name;
    link.classList.toggle("active", active);
    if (active) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  });

  if (route.anchor) {
    requestAnimationFrame(() => {
      document.getElementById(route.anchor)?.scrollIntoView({ behavior: "smooth", block: "center" });
    });
  }

  window.dispatchEvent(new CustomEvent("social-v2:route", { detail: route }));
  return route;
}

window.addEventListener("hashchange", syncRouteV2);
window.addEventListener("social-v2:shell-ready", syncRouteV2);
syncRouteV2();
