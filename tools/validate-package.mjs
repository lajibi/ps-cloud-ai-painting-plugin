import fs from "node:fs";
import path from "node:path";

const dist = path.resolve("dist");
const manifestPath = path.join(dist, "manifest.json");
const indexPath = path.join(dist, "index.html");
if (!fs.existsSync(manifestPath) || !fs.existsSync(indexPath)) {
  throw new Error("dist must contain manifest.json and index.html");
}
const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
const html = fs.readFileSync(indexPath, "utf8");
const scriptPath = path.join(dist, "index.js");
const cssPath = path.join(dist, "index.css");
const bootPath = path.join(dist, "boot.js");
const script = fs.existsSync(scriptPath) ? fs.readFileSync(scriptPath, "utf8") : "";
const requiredDomains = [
  "https://api.openai.com",
  "https://generativelanguage.googleapis.com",
  "https://api.aixoras.com"
];
const domains = manifest.requiredPermissions?.network?.domains ?? [];
const checks = {
  manifestV5: manifest.manifestVersion === 5,
  photoshop2026: manifest.host?.app === "PS" && manifest.host?.minVersion === "27.0.0",
  reviewedDomainsOnly: domains.length === requiredDomains.length
    && requiredDomains.every((domain) => domains.includes(domain)),
  noRemoteScripts: !/<script[^>]+src=["']https?:/i.test(html),
  externalUxpBundle: fs.existsSync(scriptPath) && fs.existsSync(cssPath) && fs.existsSync(bootPath),
  classicUxpEntry: !/<script[^>]+type=["']module["']/i.test(html),
  entryAfterRoot: html.indexOf('<div id="root">') < html.lastIndexOf("<script"),
  localClassicEntry: /<script\s+src=["']\.\/index\.js["']><\/script>/i.test(html),
  visibleBootFailure: html.includes('id="boot-status"') && html.includes('./boot.js'),
  noModulePreloadRuntime: !html.includes("modulepreload"),
  noEsmExports: !/(^|[;}]\s*)export\s/m.test(script),
  startupStatusFile: script.includes("plugin-data:/ps-cloud-ai-startup-status.txt")
};
if (Object.values(checks).some((value) => !value)) {
  console.error(checks);
  process.exit(1);
}
console.log(JSON.stringify(checks, null, 2));
