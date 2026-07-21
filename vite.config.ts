import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

function uxpClassicEntry(): Plugin {
  return {
    name: "uxp-classic-entry",
    enforce: "post",
    generateBundle(_options, bundle) {
      for (const item of Object.values(bundle)) {
        if (item.type === "chunk" && item.isEntry) {
          item.code = `try {\n${item.code}\n(function () {
  try {
    require("fs").writeFileSync("plugin-data:/ps-cloud-ai-startup-status.txt", "OK", { encoding: "utf-8" });
  } catch (_) {}
})();\n} catch (startupError) {
  var startupReport = String(startupError && (startupError.stack || startupError.message) || startupError || "Unknown startup error");
  try {
    require("fs").writeFileSync("plugin-data:/ps-cloud-ai-startup-status.txt", startupReport, { encoding: "utf-8" });
  } catch (_) {}
  try {
    var startupNode = document.getElementById("boot-status") || document.getElementById("root");
    if (startupNode) {
      startupNode.textContent = "插件界面启动失败：" + startupReport;
      startupNode.style.color = "#ffb4ab";
      startupNode.style.padding = "16px";
    }
  } catch (_) {}
  console.error("PS Cloud AI startup failed", startupError);
}`;
          continue;
        }

        if (item.type !== "asset" || !item.fileName.endsWith(".html") || typeof item.source !== "string") {
          continue;
        }

        const script = item.source.match(/<script\s+type=["']module["'][^>]*src=["']([^"']+)["'][^>]*><\/script>/i);
        if (!script) {
          this.error(`Missing module entry in ${item.fileName}`);
        }

        const withoutModule = item.source.replace(script[0], "").replace(/\s+crossorigin(?=[\s>])/gi, "");
        if (!withoutModule.includes("</body>")) {
          this.error(`Missing body element in ${item.fileName}`);
        }

        item.source = withoutModule.replace(
          "</body>",
          `  <script src="./boot.js"></script>\n  <script src="${script[1]}"></script>\n  </body>`
        );
      }
    }
  };
}

export default defineConfig({
  plugins: [react(), uxpClassicEntry()],
  base: "./",
  build: {
    target: "es2018",
    modulePreload: { polyfill: false },
    outDir: "dist",
    emptyOutDir: true,
    cssCodeSplit: false,
    assetsInlineLimit: 100_000_000,
    rollupOptions: {
      output: {
        entryFileNames: "index.js",
        chunkFileNames: "chunks/[name]-[hash].js",
        assetFileNames: (assetInfo) => assetInfo.names?.some((name) => name.endsWith(".css")) ? "index.css" : "assets/[name]-[hash][extname]"
      }
    }
  }
});
