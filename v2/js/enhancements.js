// Social 2.0 enhancement bootstrap. Keep feature modules isolated so one optional
// surface can fail without blocking the core feed/chat shell.
const load = async (path) => {
  try {
    return await import(path);
  } catch {
    console.warn(`Social 2.0 module failed: ${path}`);
    return null;
  }
};

await Promise.all([
  load("./media-hub.js"),
  load("./media-sync.js"),
  load("./karaoke-sync.js"),
  load("./game-hub.js"),
  load("./media-policy.js"),
  load("./presence.js"),
  load("./company-pulse.js"),
  load("./shell-polish.js"),
  load("./search.js"),
  load("./pwa.js")
]);

await load("./surfaces.js");
await load("./router.js");
