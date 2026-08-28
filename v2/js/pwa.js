const V2_SW_PATH = new URL("../sw.js", import.meta.url).pathname;
let reloadingForControllerChange = false;

function ensureManifest() {
  if (document.querySelector('link[rel="manifest"]')) return;
  const link = document.createElement("link");
  link.rel = "manifest";
  link.href = "./manifest.webmanifest";
  document.head.appendChild(link);
}

function isV2Controller(controller = navigator.serviceWorker?.controller) {
  if (!controller?.scriptURL) return false;
  try {
    return new URL(controller.scriptURL).pathname === V2_SW_PATH;
  } catch {
    return false;
  }
}

async function registerV2ServiceWorker() {
  ensureManifest();
  if (!("serviceWorker" in navigator)) return;
  if (!window.isSecureContext && location.hostname !== "127.0.0.1" && location.hostname !== "localhost") return;

  try {
    const registration = await navigator.serviceWorker.register("./sw.js", { scope: "./", updateViaCache: "none" });
    await registration.update().catch(() => {});

    if (registration.waiting) registration.waiting.postMessage({ type: "SKIP_WAITING" });

    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (!isV2Controller()) return;
      if (reloadingForControllerChange) return;
      reloadingForControllerChange = true;
      location.reload();
    });
  } catch {
    console.warn("Social 2.0 service worker registration failed");
  }
}

void registerV2ServiceWorker();
