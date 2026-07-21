/* Temporary headless adapter for automated UXP DOM inspection. */

function lauchDevtoolsInspectApp(cdtDebugWsUrl, details) {
  console.log(`HEADLESS_CDP_URL=${cdtDebugWsUrl}`);
  console.log(`HEADLESS_CDP_PLUGIN=${details?.plugin?.id ?? "unknown"}`);
  return new Promise(() => {});
}

module.exports = {
  lauchDevtoolsInspectApp
};
