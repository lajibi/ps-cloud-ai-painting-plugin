// @ts-nocheck
import fs from "node:fs";
import { describe, expect, it } from "vitest";

describe("UXP-safe interaction layout", () => {
  it("avoids CSS Grid because Photoshop UXP 9 collapses auto-sized interactive rows", () => {
    const css = fs.readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");
    expect(css).not.toMatch(/display:\s*grid/);
    expect(css).not.toMatch(/grid-template|grid-column/);
  });

  it("organizes the primary workflow around the painter's three decisions", () => {
    const app = fs.readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
    expect(app).toContain('title="你要做什么"');
    expect(app).toContain('title="使用什么画面"');
    expect(app).toContain('title="想要什么效果"');
    expect(app).toContain('aria-label="选择绘画任务"');
    expect(app).toContain("WORKFLOW_TASKS.map");
    expect(app).toContain("selectTask(item.id)");
    expect(app).toContain('id="preset-select"');
    expect(app).toContain('aria-pressed={activeWorkflowTask === item.id}');
  });

  it("makes free creation a first-class flow with its own required full prompt", () => {
    const app = fs.readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
    const css = fs.readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");

    expect(app).toContain('id="free-prompt"');
    expect(app).toContain("自由提示词（必填）");
    expect(app).toContain("自由创作不使用任何预设");
    expect(app).toContain("模型不会追加内置结构约束或风格模板");
    expect(app).toContain('{ id: "free", label: "自由", hint: "完整指令" }');
    expect(app).toContain('scrollIntoView({ block: "center" })');
    expect(app).toContain('taskSettings.promptMode === "free" ? "" : additionalPrompt');
    expect(css).toMatch(/\.free-prompt-input\s*\{[^}]*height:\s*140px[^}]*min-height:\s*140px/s);
  });

  it("keeps provider failures visible in the fixed action dock", () => {
    const app = fs.readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
    expect(app).toContain('error ? "failed"');
    expect(app).toContain('{error || issue || message}');
    expect(app).toContain('aria-live="polite"');
  });

  it("uses one bounded scroll region and a non-overlapping action dock", () => {
    const app = fs.readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
    const css = fs.readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");
    expect(css).toMatch(/\.app-shell\s*\{[^}]*height:\s*100vh/s);
    expect(css).toMatch(/\.app-shell\s*\{[^}]*display:\s*flex[^}]*overflow:\s*hidden/s);
    expect(css).toMatch(/\.workbench-scroll\s*\{[^}]*min-height:\s*0[^}]*flex:\s*1 1 auto[^}]*overflow-y:\s*scroll/s);
    expect(css).toMatch(/\.action-dock\s*\{[^}]*position:\s*relative[^}]*flex:\s*0 0 auto/s);
    expect(app).toContain('className="workbench-scroll"');
    expect(app).not.toContain('className="dock-scroll-spacer"');
    expect(css).toContain(".workbench-scroll::-webkit-scrollbar");
  });

  it("gives every free-text control an explicit UXP-safe height and readable paint colors", () => {
    const app = fs.readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
    const css = fs.readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");

    expect(app).toContain('className="additional-prompt-input"');
    expect(app).toContain('className="full-prompt-input"');
    expect(app).toContain('className="preset-name-input"');
    expect(css).toMatch(/\.additional-prompt-input\s*\{[^}]*height:\s*88px[^}]*min-height:\s*88px/s);
    expect(css).toMatch(/\.full-prompt-editor \.full-prompt-input\s*\{[^}]*height:\s*180px[^}]*min-height:\s*180px/s);
    expect(css).toMatch(/\.full-prompt-editor \.full-prompt-input\s*\{[^}]*width:\s*100%[^}]*overflow-y:\s*auto[^}]*background:\s*#101414/s);
    expect(css).toMatch(/\.preset-save-form \.preset-name-input\s*\{[^}]*height:\s*40px[^}]*min-height:\s*40px/s);
    expect(css).toContain("-webkit-text-fill-color: #f0f3f1");
    expect(css).toContain("textarea::placeholder");
  });

  it("keeps settings in a portal but renders results as an independent full-height screen", () => {
    const app = fs.readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
    const css = fs.readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");

    expect(app).toContain('import { createPortal } from "react-dom"');
    expect(app).toContain("createPortal(<div className=\"modal-backdrop\"");
    expect(app).toContain('className={`result-screen ${resultViewerOpen ? "modal-is-open" : ""}`}');
    expect(app).not.toContain('className="result-backdrop"');
    expect(css).toMatch(/\.modal-backdrop\s*\{[^}]*position:\s*absolute[^}]*top:\s*0[^}]*width:\s*100vw[^}]*height:\s*100vh/s);
    expect(app).toContain('modalOpen ? "modal-is-open" : ""');
    expect(css).toMatch(/\.app-shell\.modal-is-open\s*\{[^}]*visibility:\s*hidden/s);
    expect(css).toMatch(/\.modal-backdrop\s*\{[^}]*visibility:\s*visible[^}]*background:\s*#111414/s);
    expect(css).toMatch(/\.result-screen\s*\{[^}]*height:\s*100vh[^}]*display:\s*flex[^}]*overflow:\s*hidden/s);
    expect(css).toMatch(/\.result-preview\s*\{[^}]*min-height:\s*0[^}]*flex:\s*1 1 auto[^}]*overflow:\s*hidden/s);
  });

  it("moves reference images into a dedicated manager with visible identity, role and deletion", () => {
    const app = fs.readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
    const css = fs.readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");

    expect(app).toContain("参考图管理 · ${references.length}/4");
    expect(app).toContain("从当前图层添加");
    expect(app).toContain("从本地文件添加");
    expect(app).toContain("Photoshop 当前图层");
    expect(app).toContain("本地文件");
    expect(app).toContain("删除这张参考图");
    expect(app).toContain("selectedReference.image.width");
    expect(app).not.toContain('className="remove-reference"');
    expect(app).not.toContain('<Disclosure title="参考图"');
    expect(css).toMatch(/\.reference-large-preview > img\s*\{[^}]*height:\s*210px[^}]*object-fit:\s*contain/s);
    expect(css).toMatch(/\.reference-delete-button\s*\{[^}]*width:\s*100%[^}]*min-height:\s*38px/s);
    expect(css).toMatch(/\.reference-manager-list\s*\{[^}]*display:\s*flex[^}]*flex-direction:\s*column/s);
  });

  it("opens generated images in a separate full-panel viewer with explicit actions", () => {
    const app = fs.readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
    const css = fs.readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");

    expect(app).toContain("大图查看");
    expect(app).toContain("ResultImageViewer");
    expect(app).toContain('aria-label="生成结果大图查看"');
    expect(app).toContain("导入 PSD 新图层");
    expect(app).toContain("另存图像");
    expect(css).toMatch(/\.image-viewer-backdrop\s*\{[^}]*width:\s*100vw[^}]*height:\s*100vh/s);
    expect(css).toMatch(/\.image-viewer-canvas\s*\{[^}]*min-height:\s*0[^}]*flex:\s*1 1 auto[^}]*overflow:\s*hidden/s);
  });

  it("puts official and relay choices for both model families in the main workflow", () => {
    const app = fs.readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
    expect(app).toContain('aria-label="选择图像模型"');
    expect(app).toContain('className="model-toolbar"');
    expect(app).toContain('const PROVIDER_IDS: ProviderId[] = ["openai", "gemini", "aixoras", "aixoras-banana"]');
    expect(app).toContain('return "Banana 中转"');
    expect(app).toContain("第三方中转服务");
    expect(app).toContain("公开编辑接口目前只保证单张主图");
  });

  it("makes preview/import state and the import action explicit", () => {
    const app = fs.readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
    expect(app).toContain("结果已保存，等待你的处理");
    expect(app).toContain("返回修改");
    expect(app).toContain("另存图像");
    expect(app).toContain("导入 PSD 新图层");
    expect(app).toContain("查看最近成功结果");
    expect(app).toContain("resultImported");
  });

  it("shows an unmistakable active task state with elapsed time", () => {
    const app = fs.readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
    const css = fs.readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");
    expect(app).toContain('className="task-progress-card"');
    expect(app).toContain("{elapsedSeconds} 秒");
    expect(app).toContain("本次请求已锁定，不会重复提交");
    expect(app).toContain("停止等待");
    expect(css).toContain(".task-progress-track");
  });

  it("shows request cost before generation and keeps advanced controls collapsible", () => {
    const app = fs.readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
    expect(app).toContain("点击后将发起 1 次计费请求");
    expect(app).toContain('className="reference-summary-card"');
    expect(app).toContain("编辑完整提示词（高级）");
    expect(app).toContain("再生成（再次计费）");
    expect(app).toContain("要保留原配色：输入本身需包含颜色");
  });

  it("has no retired third-party relay in UI or network permissions", () => {
    const app = fs.readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
    const manifest = fs.readFileSync(new URL("../public/manifest.json", import.meta.url), "utf8");
    expect(app).not.toMatch(/whatai|神马|Midjourney/i);
    expect(manifest).not.toMatch(/whatai|discordapp|innk/i);
  });

  it("allows only the reviewed relay origin and exposes relay model settings", () => {
    const app = fs.readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
    const css = fs.readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");
    const manifest = fs.readFileSync(new URL("../public/manifest.json", import.meta.url), "utf8");
    expect(manifest).toContain('"https://api.aixoras.com"');
    expect(manifest).not.toMatch(/"\*"|https:\/\/\*/);
    expect(app).toContain('id="relay-model-1k"');
    expect(app).toContain('id="relay-model-2k"');
    expect(app).toContain('id="relay-model-4k"');
    expect(app).toContain("已按 NewAPI 兼容模型名预填 nano-banana-2");
    expect(app).toContain("GPT 与 Banana 中转共用同一枚 Aixoras 密钥");
    expect(app).toContain("用当前 Key 读取可用模型");
    expect(app).toContain('aria-label="Key 可用的图像模型"');
    expect(css).toMatch(/\.relay-model-options\s*\{[^}]*display:\s*flex[^}]*flex-direction:\s*column/s);
    expect(app).toContain("密钥仅保存在本机 UXP 安全存储");
    expect(app).toContain("4K 档位正在使用 2K 中转模型");
  });

  it("keeps a persistent status line so non-error feedback stays visible", () => {
    const app = fs.readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
    expect(app).toMatch(/\{!busy && <div className=\{`status-line \$\{error \? "failed" : ""\}`\}/);
  });
});
