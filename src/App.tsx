import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertTriangle, Brush, Check, ChevronDown, CircleStop, Download, Eye, FileDown,
  ImagePlus, KeyRound, Layers3, LoaderCircle, Maximize2, RotateCcw, Save, Settings, ShieldCheck,
  Trash2, WandSparkles
} from "lucide-react";
import type {
  AppSettings, DocumentContext, GenerationProgress, ImageAsset, Operation, Preset, ProviderId,
  ReferenceImage, ReferenceRole
} from "./core/types";
import { BUILTIN_PRESETS, createFreePreset, presetsForOperation, promptForProvider } from "./core/presets";
import { generateImage, withTimeoutSignal } from "./core/generation";
import { requestError, userFacingError } from "./core/errors";
import { getProvider } from "./providers";
import { AIXORAS_API_ROOT, fetchAixorasModelIds } from "./providers/aixoras";
import { clearApiKey, clearLegacyProviderData, readApiKey, saveApiKey } from "./storage/secure";
import {
  loadCustomPresets, loadRelayModelCatalog, loadSettings, saveCustomPresets, saveRelayModelCatalog, saveSettings
} from "./storage/preferences";
import { recoverInterruptedTask, saveTaskStatus, type TaskStatus } from "./storage/task-status";
import {
  loadCachedResult, markCachedResultImported, saveCachedResult, toImportTarget,
  type CachedResultContext
} from "./storage/result-cache";
import {
  captureCurrentLayerAsReference, captureSource, getDocumentContext, importResult,
  createUxpDisplayPreview, pickReferenceFile, saveResultToFile
} from "./photoshop/bridge";

const OPERATIONS: Array<{ id: Operation; label: string; hint: string }> = [
  { id: "lineart", label: "净线", hint: "清理线稿" },
  { id: "flat-color", label: "平涂", hint: "铺基础色" },
  { id: "render", label: "渲染", hint: "完成效果" }
];

type WorkflowTask = Operation | "free";

const WORKFLOW_TASKS: Array<{ id: WorkflowTask; label: string; hint: string }> = [
  ...OPERATIONS,
  { id: "free", label: "自由", hint: "完整指令" }
];

const ROLE_LABELS: Record<ReferenceRole, string> = {
  style: "风格",
  character: "角色",
  material: "材质",
  palette: "配色"
};

const PROVIDER_IDS: ProviderId[] = ["openai", "gemini", "aixoras", "aixoras-banana"];
const RELAY_PROVIDER_IDS: Array<Extract<ProviderId, "aixoras" | "aixoras-banana">> = ["aixoras", "aixoras-banana"];
const BUILD_VERSION = "0.6.1";

type Phase = "idle" | "capturing" | "preparing" | "generating" | "caching" | "importing" | "done";
type CredentialState = "loading" | "missing" | "saved" | "dirty" | "verifying" | "invalid";

interface ResultContext extends CachedResultContext {}

function dataUrl(image: { mimeType: string; base64: string }) {
  return `data:${image.mimeType};base64,${image.base64}`;
}

function providerName(provider: ProviderId) {
  if (provider === "openai") return "GPT Image 2（官方）";
  if (provider === "aixoras") return "GPT Image 2（中转）";
  if (provider === "aixoras-banana") return "Nano Banana 2（中转）";
  return "Nano Banana 2（官方）";
}

function providerToolbarName(provider: ProviderId) {
  if (provider === "openai") return "GPT 官方";
  if (provider === "aixoras") return "GPT 中转";
  if (provider === "aixoras-banana") return "Banana 中转";
  return "Banana 官方";
}

function isRelayProvider(provider: ProviderId): provider is Extract<ProviderId, "aixoras" | "aixoras-banana"> {
  return provider === "aixoras" || provider === "aixoras-banana";
}

function relayModels(settings: AppSettings, provider = settings.provider) {
  return provider === "aixoras-banana" ? settings.aixorasBanana : settings.aixoras;
}

function aixorasModel(settings: AppSettings, provider = settings.provider): string {
  const models = relayModels(settings, provider);
  if (settings.outputMode === "preview") return models.previewModel.trim();
  return settings.finalResolution === "4K"
    ? models.final4KModel.trim()
    : models.final2KModel.trim();
}

function connectionFor(settings: AppSettings) {
  return isRelayProvider(settings.provider)
    ? { baseUrl: AIXORAS_API_ROOT, model: aixorasModel(settings) }
    : undefined;
}

function credentialLabel(state: CredentialState) {
  if (state === "loading") return "读取中";
  if (state === "saved") return "已就绪";
  if (state === "dirty") return "待验证";
  if (state === "verifying") return "验证中";
  if (state === "invalid") return "验证失败";
  return "未设置";
}

function outputLabel(settings: AppSettings) {
  return settings.outputMode === "preview" ? "1K 草稿" : `${settings.finalResolution} ${settings.finalResolution === "4K" ? "精细" : "标准"}`;
}

export function App() {
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());
  const [operation, setOperation] = useState<Operation>("lineart");
  const [customPresets, setCustomPresets] = useState<Preset[]>([]);
  const availablePresets = useMemo(() => presetsForOperation(operation, customPresets), [operation, customPresets]);
  const [presetId, setPresetId] = useState(BUILTIN_PRESETS[0].id);
  const preset = availablePresets.find((item) => item.id === presetId) ?? availablePresets[0];
  const [prompt, setPrompt] = useState(promptForProvider(preset, settings.provider));
  const [additionalPrompt, setAdditionalPrompt] = useState("");
  const [freePrompt, setFreePrompt] = useState("");
  const freePreset = useMemo(() => createFreePreset(operation, freePrompt.trim()), [operation, freePrompt]);
  const activePreset = settings.promptMode === "free" ? freePreset : preset;
  const [references, setReferences] = useState<ReferenceImage[]>([]);
  const [referenceManagerOpen, setReferenceManagerOpen] = useState(false);
  const [selectedReferenceId, setSelectedReferenceId] = useState("");
  const [referenceAdding, setReferenceAdding] = useState<"layer" | "file" | "">("");
  const [fullPromptOpen, setFullPromptOpen] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(false);

  const [result, setResult] = useState<Awaited<ReturnType<typeof generateImage>> | null>(null);
  const [resultPreview, setResultPreview] = useState<ImageAsset | null>(null);
  const [resultContext, setResultContext] = useState<ResultContext | null>(null);
  const [resultOpen, setResultOpen] = useState(false);
  const [resultViewerOpen, setResultViewerOpen] = useState(false);
  const [resultImported, setResultImported] = useState(false);
  const [savingFile, setSavingFile] = useState(false);
  const [resultNotice, setResultNotice] = useState("");

  const [phase, setPhase] = useState<Phase>("idle");
  const [message, setMessage] = useState("选择模型与预设后开始");
  const [error, setError] = useState("");
  const [warning, setWarning] = useState("");
  const [taskProgressMessage, setTaskProgressMessage] = useState("");
  const [taskStartedAt, setTaskStartedAt] = useState(0);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  const [documentContext, setDocumentContext] = useState<DocumentContext | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [apiKeys, setApiKeys] = useState<Record<ProviderId, string>>({ openai: "", gemini: "", aixoras: "", "aixoras-banana": "" });
  const [credentialStates, setCredentialStates] = useState<Record<ProviderId, CredentialState>>({
    openai: "loading",
    gemini: "loading",
    aixoras: "loading",
    "aixoras-banana": "loading"
  });
  const [showKeys, setShowKeys] = useState(false);
  const [keyStatus, setKeyStatus] = useState("");
  const [relayModelCatalog, setRelayModelCatalog] = useState<string[]>([]);
  const [relayCatalogStatus, setRelayCatalogStatus] = useState("");
  const [relayCatalogLoading, setRelayCatalogLoading] = useState(false);
  const savedKeysRef = useRef<Record<ProviderId, string>>({ openai: "", gemini: "", aixoras: "", "aixoras-banana": "" });
  const freePromptRef = useRef<HTMLTextAreaElement | null>(null);

  const [savingPreset, setSavingPreset] = useState(false);
  const [customPresetName, setCustomPresetName] = useState("");
  const [presetToDelete, setPresetToDelete] = useState<Preset | null>(null);

  const controllerRef = useRef<AbortController | null>(null);
  const taskLockRef = useRef(false);
  const referenceAddLockRef = useRef(false);

  useEffect(() => {
    let active = true;
    async function initialize() {
      const interrupted = recoverInterruptedTask();
      try {
        await clearLegacyProviderData();
        const [custom, openai, gemini, aixoras, aixorasBanana, cached, relayCatalog] = await Promise.all([
          loadCustomPresets(),
          readApiKey("openai"),
          readApiKey("gemini"),
          readApiKey("aixoras"),
          readApiKey("aixoras-banana"),
          loadCachedResult(),
          loadRelayModelCatalog()
        ]);
        if (!active) return;
        setCustomPresets(custom);
        setApiKeys({ openai, gemini, aixoras, "aixoras-banana": aixorasBanana });
        savedKeysRef.current = { openai, gemini, aixoras, "aixoras-banana": aixorasBanana };
        setCredentialStates({
          openai: openai ? "saved" : "missing",
          gemini: gemini ? "saved" : "missing",
          aixoras: aixoras ? "saved" : "missing",
          "aixoras-banana": aixorasBanana ? "saved" : "missing"
        });
        if (relayCatalog) setRelayModelCatalog(relayCatalog.modelIds);
        if (aixoras) void refreshRelayModelCatalog(aixoras);
        if (cached) {
          setResult(cached.result);
          try {
            setResultPreview(createUxpDisplayPreview(cached.result.image));
          } catch {
            setWarning("最近结果已恢复，但无法创建安全预览；仍可另存或导入 PSD。");
          }
          setResultContext(cached.context);
          setResultImported(cached.imported);
          setMessage(interrupted ? "上次任务中断 · 已恢复最近成功结果" : "已恢复最近成功结果");
        }
        if (interrupted) {
          setError(cached
            ? "上次新任务在完成前中断；最近一次成功结果仍可查看、另存或导入。"
            : "上次生成在 Photoshop 或插件关闭时被中断，没有产生结果；请重新点击生成。");
        }
      } catch (cause) {
        if (!active) return;
        setCredentialStates({ openai: "invalid", gemini: "invalid", aixoras: "invalid", "aixoras-banana": "invalid" });
        setError(userFacingError(cause));
      }
    }
    initialize();
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    const refresh = async () => {
      const context = await getDocumentContext();
      if (active) setDocumentContext(context);
    };
    refresh();
    const timer = setInterval(refresh, 1_500);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, []);

  useEffect(() => saveSettings(settings), [settings]);

  useEffect(() => {
    if (settings.promptMode !== "free") return;
    const timer = setTimeout(() => freePromptRef.current?.scrollIntoView({ block: "center" }), 0);
    return () => clearTimeout(timer);
  }, [settings.promptMode]);

  useEffect(() => {
    if (settings.promptMode === "preset" && preset) setPrompt(promptForProvider(preset, settings.provider));
  }, [preset?.id, settings.provider, settings.promptMode]);

  useEffect(() => {
    const busy = ["capturing", "preparing", "generating", "caching", "importing"].includes(phase);
    if (!busy || !taskStartedAt) {
      setElapsedSeconds(0);
      return;
    }
    const update = () => setElapsedSeconds(Math.max(0, Math.floor((Date.now() - taskStartedAt) / 1_000)));
    update();
    const timer = setInterval(update, 1_000);
    return () => clearInterval(timer);
  }, [phase, taskStartedAt]);

  function patchSettings(patch: Partial<AppSettings>) {
    setSettings((current) => ({ ...current, ...patch }));
  }

  function selectProvider(provider: ProviderId) {
    if (taskLockRef.current) return;
    patchSettings({ provider });
    setKeyStatus("");
  }

  function selectOperation(next: Operation) {
    if (taskLockRef.current) return;
    setOperation(next);
    const first = presetsForOperation(next, customPresets)[0];
    if (first) setPresetId(first.id);
  }

  function selectTask(task: WorkflowTask) {
    if (taskLockRef.current) return;
    setError("");
    if (task === "free") {
      patchSettings({ promptMode: "free" });
      setFullPromptOpen(false);
      setMessage("自由创作 · 只发送你填写的完整提示词");
      return;
    }
    patchSettings({ promptMode: "preset" });
    selectOperation(task);
    setMessage(`${OPERATIONS.find((item) => item.id === task)?.label ?? "预设"}任务 · 可继续添加补充要求`);
  }

  function selectPreset(nextId: string) {
    if (taskLockRef.current) return;
    setPresetId(nextId);
    setError("");
  }

  function editKey(provider: ProviderId, value: string) {
    const targets: ProviderId[] = isRelayProvider(provider) ? RELAY_PROVIDER_IDS : [provider];
    setApiKeys((keys) => targets.reduce((next, target) => ({ ...next, [target]: value }), keys));
    const nextState: CredentialState = !value.trim()
      ? "missing"
      : value === savedKeysRef.current[provider]
        ? "saved"
        : "dirty";
    setCredentialStates((states) => targets.reduce((next, target) => ({ ...next, [target]: nextState }), states));
    setKeyStatus("");
  }

  function editAixorasModel(provider: Extract<ProviderId, "aixoras" | "aixoras-banana">, field: keyof AppSettings["aixoras"], value: string) {
    setSettings((current) => provider === "aixoras-banana"
      ? { ...current, aixorasBanana: { ...current.aixorasBanana, [field]: value } }
      : { ...current, aixoras: { ...current.aixoras, [field]: value } });
    setCredentialStates((states) => ({
      ...states,
      [provider]: apiKeys[provider].trim() ? "dirty" : "missing"
    }));
    setKeyStatus("");
  }

  function applyAixorasModel(provider: Extract<ProviderId, "aixoras" | "aixoras-banana">, model: string) {
    const mapping = { previewModel: model, final2KModel: model, final4KModel: model };
    setSettings((current) => provider === "aixoras-banana"
      ? { ...current, aixorasBanana: mapping }
      : { ...current, aixoras: mapping });
    setCredentialStates((states) => ({
      ...states,
      [provider]: apiKeys[provider].trim() ? "dirty" : "missing"
    }));
    setKeyStatus(`已将 ${model} 应用于 1K、2K、4K 三个档位，请重新验证`);
  }

  async function refreshRelayModelCatalog(keyOverride?: string) {
    const key = (keyOverride ?? apiKeys.aixoras).trim();
    if (!key || relayCatalogLoading) {
      if (!key) setRelayCatalogStatus("请先输入并保存 Aixoras Key");
      return;
    }
    setRelayCatalogLoading(true);
    setRelayCatalogStatus("正在通过 Key 读取模型列表…");
    const timeout = withTimeoutSignal(undefined, 15_000);
    try {
      const modelIds = await fetchAixorasModelIds(key, timeout.signal);
      setRelayModelCatalog(modelIds);
      await saveRelayModelCatalog(modelIds);
      const imageCount = modelIds.filter((id) => /(banana|gemini.*image|gpt-image)/i.test(id)).length;
      setRelayCatalogStatus(`Key 可读取 ${modelIds.length} 个模型，其中 ${imageCount} 个可能是图像模型`);
    } catch (cause) {
      setRelayCatalogStatus(cause instanceof Error && cause.name === "TimeoutError"
        ? "读取模型列表超过 15 秒"
        : userFacingError(cause));
    } finally {
      timeout.dispose();
      setRelayCatalogLoading(false);
    }
  }

  async function addReference(source: "layer" | "file") {
    if (references.length >= 4 || taskLockRef.current || referenceAddLockRef.current) return;
    referenceAddLockRef.current = true;
    setError("");
    setReferenceAdding(source);
    try {
      const captured = source === "layer" ? await captureCurrentLayerAsReference() : await pickReferenceFile();
      if (!captured) return;
      const { image, preview } = captured;
      const reference: ReferenceImage = {
        image,
        preview,
        role: activePreset?.recommendedReferences[references.length] ?? "style",
        source: source === "layer" ? "photoshop-layer" : "local-file"
      };
      setReferences((items) => [...items, reference].slice(0, 4));
      setSelectedReferenceId(image.id);
      setMessage(`已添加参考图：${image.name}`);
    } catch (cause) {
      setError(userFacingError(cause));
    } finally {
      referenceAddLockRef.current = false;
      setReferenceAdding("");
    }
  }

  function openReferenceManager(id?: string) {
    if (id) setSelectedReferenceId(id);
    else if (!selectedReferenceId && references[0]) setSelectedReferenceId(references[0].image.id);
    setError("");
    setReferenceManagerOpen(true);
  }

  function updateRole(id: string, role: ReferenceRole) {
    setReferences((items) => items.map((item) => item.image.id === id ? { ...item, role } : item));
    setMessage(`已将参考用途设为${ROLE_LABELS[role]}`);
  }

  function removeReference(id: string) {
    const removed = references.find((item) => item.image.id === id);
    const next = references.filter((item) => item.image.id !== id);
    setReferences(next);
    if (selectedReferenceId === id) setSelectedReferenceId(next[0]?.image.id ?? "");
    if (removed) setMessage(`已删除参考图：${removed.image.name}`);
  }

  function preflightIssue(): string {
    if (settings.promptMode === "preset" && !preset) return "当前动作没有可用预设";
    if (settings.promptMode === "free" && !freePrompt.trim()) return "请填写自由提示词";
    if (isRelayProvider(settings.provider) && !aixorasModel(settings)) return `请在设置中填写当前输出档位对应的${settings.provider === "aixoras-banana" ? " Banana" : " GPT"} 中转模型名`;
    if (isRelayProvider(settings.provider) && references.length) return "该中转公开接口暂不支持参考图，请先移除参考图再生成";
    const credential = credentialStates[settings.provider];
    if (credential === "loading") return "正在读取 API Key";
    if (credential !== "saved") return `请验证并保存 ${providerName(settings.provider)} API Key`;
    if (!documentContext) return "请先打开 Photoshop 文档";
    if (settings.sourceMode === "current-layer" && !documentContext.activeLayerId) return "请先选择一个图层";
    if (!settings.consentedToUpload) return "请在“输出与其他设置”中确认允许上传画布";
    return "";
  }

  async function runGeneration() {
    if (taskLockRef.current) {
      setMessage("已有任务正在执行 · 本次点击没有重复提交");
      return;
    }
    const issue = preflightIssue();
    if (issue) {
      setError(issue);
      // The result screen renders without the settings modal; return to the
      // workbench so the blocking reason and its fix entry are both visible.
      setResultOpen(false);
      if (credentialStates[settings.provider] !== "saved") setSettingsOpen(true);
      if (!settings.consentedToUpload) setAdvancedOpen(true);
      return;
    }
    if (!activePreset) return;

    taskLockRef.current = true;
    const taskSettings = { ...settings };
    const taskPreset: Preset = taskSettings.promptMode === "free"
      ? { ...activePreset, prompt: { ...activePreset.prompt } }
      : { ...activePreset, prompt: { ...activePreset.prompt, [taskSettings.provider]: prompt } };
    const taskReferences = references.slice(0, 4);
    const taskAdditionalPrompt = taskSettings.promptMode === "free" ? "" : additionalPrompt;
    const apiKey = apiKeys[taskSettings.provider].trim();
    const startedAt = Date.now();
    const taskId = `task-${startedAt}`;
    const taskOutputLabel = outputLabel(taskSettings);
    let generatedForRecovery = false;
    const recordTask = (status: TaskStatus, taskMessage: string) => saveTaskStatus({
      id: taskId,
      status,
      provider: taskSettings.provider,
      operation: taskPreset.operation,
      presetName: taskPreset.name,
      outputLabel: taskOutputLabel,
      startedAt,
      updatedAt: Date.now(),
      message: taskMessage
    });

    setError("");
    setWarning("");
    setResultNotice("");
    setResultOpen(false);
    setTaskStartedAt(startedAt);
    setElapsedSeconds(0);
    setTaskProgressMessage("");
    const controller = new AbortController();
    controllerRef.current = controller;

    try {
      setPhase("capturing");
      setMessage("任务已接收 · 正在读取 Photoshop 画布");
      recordTask("capturing", "正在读取 Photoshop 画布");
      await new Promise<void>((resolve) => setTimeout(resolve, 30));
      const captured = await captureSource(taskSettings.sourceMode, taskSettings.useSelection);
      if (controller.signal.aborted) throw controller.signal.reason ?? requestError("请求已取消", "AbortError");

      setPhase("preparing");
      setMessage("正在优化上传尺寸与文件大小");
      setTaskProgressMessage("只在满足模型尺寸和上传预算后才会提交。 ");
      await new Promise<void>((resolve) => setTimeout(resolve, 30));
      if (controller.signal.aborted) throw controller.signal.reason ?? requestError("请求已取消", "AbortError");

      setPhase("generating");
      setMessage(`正在向 ${providerName(taskSettings.provider)} 提交请求`);
      recordTask("generating", `正在向 ${providerName(taskSettings.provider)} 提交请求`);
      const timeout = withTimeoutSignal(controller.signal);
      let generated: Awaited<ReturnType<typeof generateImage>>;
      const onProgress = (event: GenerationProgress) => {
        setTaskProgressMessage(event.message ?? "模型正在生成图像");
        if (event.stage === "retrying") {
          setMessage(`服务繁忙 · 第 ${event.retryAttempt}/${event.retryLimit} 次重试`);
        } else if (event.stage === "uploading") {
          setMessage(`正在上传到 ${providerName(taskSettings.provider)}`);
        } else {
          setMessage("模型已返回响应 · 正在读取结果");
        }
      };
      try {
        generated = await generateImage({
          provider: taskSettings.provider,
          apiKey,
          preset: taskPreset,
          userPrompt: taskAdditionalPrompt,
          capture: captured,
          references: taskReferences,
          outputMode: taskSettings.outputMode,
          finalResolution: taskSettings.finalResolution,
          retryLimit: taskSettings.autoRetry ? 2 : 0,
          signal: timeout.signal,
          onProgress,
          connection: connectionFor(taskSettings)
        });
      } finally {
        timeout.dispose();
      }

      const context: ResultContext = {
        target: toImportTarget(captured),
        operation: taskPreset.operation,
        presetName: taskPreset.name
      };
      setPhase("caching");
      setMessage("图像已生成 · 正在安全保存结果");
      setTaskProgressMessage("先保存结果，再替换上一次预览，避免付费结果丢失。 ");
      try {
        await saveCachedResult({
          version: 1,
          savedAt: Date.now(),
          imported: false,
          result: generated,
          context
        });
      } catch {
        setWarning("图像已生成，但无法写入插件结果缓存；请立即另存图像或导入 PSD。");
      }
      setResult(generated);
      try {
        setResultPreview(createUxpDisplayPreview(generated.image));
      } catch {
        setResultPreview(null);
        setWarning("结果已安全保存，但无法创建 Photoshop 兼容的 JPEG 预览；仍可另存或导入 PSD。");
      }
      setResultContext(context);
      setResultImported(false);
      setResultOpen(true);
      generatedForRecovery = true;
      setMessage(`生成完成 · ${(generated.elapsedMs / 1_000).toFixed(1)} 秒`);
      recordTask("done", "模型已返回并保存生成结果");

      if (taskSettings.autoImport) {
        setPhase("importing");
        setMessage("正在导入 Photoshop 新图层");
        setTaskProgressMessage("模型结果已保存，正在创建新像素图层。 ");
        recordTask("importing", "正在导入 Photoshop 新图层");
        await importResult(generated.image, context.target, taskPreset.operation, taskSettings.provider, taskPreset.name);
        setResultImported(true);
        await markCachedResultImported(true).catch(() => undefined);
        setMessage("已生成并导入 Photoshop 新图层");
        recordTask("done", "已生成并导入 Photoshop 新图层");
      }
      setPhase("done");
    } catch (cause) {
      const errorText = userFacingError(cause);
      const cancelled = cause instanceof Error && cause.name === "AbortError";
      setPhase("idle");
      setMessage(generatedForRecovery
        ? "图像已生成，后续操作失败 · 结果仍保留"
        : result
          ? "本次生成未完成 · 上一次成功结果仍保留"
          : "生成未完成");
      setError(errorText);
      recordTask(cancelled ? "cancelled" : "failed", errorText);
    } finally {
      controllerRef.current = null;
      taskLockRef.current = false;
    }
  }

  async function importCurrentResult() {
    if (!result || !resultContext || resultImported || taskLockRef.current) return;
    taskLockRef.current = true;
    try {
      setPhase("importing");
      setError("");
      await importResult(result.image, resultContext.target, resultContext.operation, result.provider, resultContext.presetName);
      setResultImported(true);
      await markCachedResultImported(true).catch(() => undefined);
      setPhase("done");
      setMessage("已导入 Photoshop 新图层");
      setResultNotice("结果已放到生成时的原图层上方。");
    } catch (cause) {
      setPhase("done");
      setError(userFacingError(cause));
    } finally {
      taskLockRef.current = false;
    }
  }

  async function saveCurrentResult() {
    if (!result || savingFile) return;
    setSavingFile(true);
    setResultNotice("");
    try {
      const saved = await saveResultToFile(result.image);
      if (saved) setResultNotice("图像文件已保存。");
    } catch (cause) {
      setError(userFacingError(cause));
    } finally {
      setSavingFile(false);
    }
  }

  function cancelGeneration() {
    if (!["capturing", "preparing", "generating"].includes(phase)) return;
    setTaskProgressMessage("正在停止本地等待；已到达服务商的任务可能仍会完成并计费。 ");
    controllerRef.current?.abort(requestError("用户取消", "AbortError"));
  }

  async function verifyAndSaveKey(provider: ProviderId) {
    const key = apiKeys[provider].trim();
    if (!key) {
      setKeyStatus("请先输入 API Key");
      setCredentialStates((states) => ({ ...states, [provider]: "missing" }));
      return;
    }
    const targets: ProviderId[] = isRelayProvider(provider) ? RELAY_PROVIDER_IDS : [provider];
    setCredentialStates((states) => targets.reduce((next, target) => ({ ...next, [target]: "verifying" as CredentialState }), states));
    setKeyStatus("正在验证服务连接与密钥…");
    const timeout = withTimeoutSignal(undefined, 15_000);
    try {
      const validationSettings = provider === settings.provider ? settings : { ...settings, provider };
      await getProvider(provider).validateCredential(key, timeout.signal, connectionFor(validationSettings));
      await saveApiKey(provider, key);
      savedKeysRef.current = targets.reduce((next, target) => ({ ...next, [target]: key }), savedKeysRef.current);
      setCredentialStates((states) => targets.reduce((next, target) => ({ ...next, [target]: "saved" as CredentialState }), states));
      setKeyStatus(`${providerName(provider)} 已验证并安全保存`);
    } catch (cause) {
      setCredentialStates((states) => ({ ...states, [provider]: "invalid" }));
      setKeyStatus(cause instanceof Error && cause.name === "TimeoutError" ? "验证超过 15 秒，请检查网络后重试。" : userFacingError(cause));
    } finally {
      timeout.dispose();
    }
  }

  async function removeKey(provider: ProviderId) {
    try {
      const targets: ProviderId[] = isRelayProvider(provider) ? RELAY_PROVIDER_IDS : [provider];
      await clearApiKey(provider);
      savedKeysRef.current = targets.reduce((next, target) => ({ ...next, [target]: "" }), savedKeysRef.current);
      setApiKeys((keys) => targets.reduce((next, target) => ({ ...next, [target]: "" }), keys));
      setCredentialStates((states) => targets.reduce((next, target) => ({ ...next, [target]: "missing" as CredentialState }), states));
      setKeyStatus(`${providerName(provider)} API Key 已清除`);
    } catch (cause) {
      setKeyStatus(userFacingError(cause));
    }
  }

  async function savePromptAsPreset() {
    if (!preset || !customPresetName.trim()) return;
    const custom: Preset = {
      ...preset,
      id: `custom-${Date.now()}`,
      name: customPresetName.trim(),
      description: additionalPrompt.trim() || "个人自定义绘画预设",
      prompt: { ...preset.prompt, [settings.provider]: prompt },
      custom: true
    };
    const next = [...customPresets, custom];
    await saveCustomPresets(next);
    setCustomPresets(next);
    setPresetId(custom.id);
    setSavingPreset(false);
    setCustomPresetName("");
    setMessage("自定义预设已保存");
  }

  async function updateCustomPreset() {
    if (!preset?.custom) return;
    const next = customPresets.map((item) => item.id === preset.id
      ? { ...item, prompt: { ...item.prompt, [settings.provider]: prompt } }
      : item);
    await saveCustomPresets(next);
    setCustomPresets(next);
    setMessage("自定义预设修改已保存");
  }

  async function deleteCustomPreset() {
    if (!presetToDelete?.custom) return;
    const next = customPresets.filter((item) => item.id !== presetToDelete.id);
    await saveCustomPresets(next);
    setCustomPresets(next);
    const first = presetsForOperation(operation, next)[0];
    if (first) setPresetId(first.id);
    setPresetToDelete(null);
    setMessage("自定义预设已删除");
  }

  const busy = ["capturing", "preparing", "generating", "caching", "importing"].includes(phase);
  const modalOpen = settingsOpen || referenceManagerOpen || savingPreset || Boolean(presetToDelete);
  const relayProviderSelected = isRelayProvider(settings.provider);
  const selectedReference = references.find((item) => item.image.id === selectedReferenceId) ?? references[0];
  const activeRelayModels = relayModels(settings);
  const relayImageModels = relayModelCatalog.filter((id) => settings.provider === "aixoras-banana"
    ? /(banana|gemini.*image)/i.test(id)
    : /gpt-image/i.test(id));
  const cancellable = ["capturing", "preparing", "generating"].includes(phase);
  const issue = preflightIssue();
  const selectedOperation = OPERATIONS.find((item) => item.id === operation);
  const activeWorkflowTask: WorkflowTask = settings.promptMode === "free" ? "free" : operation;
  const activeTaskLabel = settings.promptMode === "free" ? "自由创作" : selectedOperation?.label ?? "绘画";
  const sourceLabel = settings.sourceMode === "current-layer" ? "当前图层" : "可见画面";
  const step = phase === "capturing" ? "1/4" : phase === "preparing" ? "2/4" : phase === "generating" ? "3/4" : "4/4";
  const taskTitle = phase === "capturing"
    ? "正在读取画布"
    : phase === "preparing"
      ? "正在优化输入"
      : phase === "generating"
        ? `正在等待 ${providerName(settings.provider)}`
        : phase === "caching"
          ? "正在保存结果"
          : "正在写入 PSD";
  const taskDetail = taskProgressMessage || (phase === "generating"
    ? `${outputLabel(settings)} 正在生成，4K 通常需要更长时间。`
    : "请等待当前步骤完成。 ");

  if (result && resultOpen) {
    return <>
      <main className={`result-screen ${resultViewerOpen ? "modal-is-open" : ""}`} aria-label="AI 生成结果">
        <header className="result-header">
          <button className="result-back-button" onClick={() => setResultOpen(false)} disabled={busy} aria-label="返回修改生成设置">‹ <span>返回修改</span></button>
          <span><strong>生成结果</strong><small>{providerName(result.provider)} · {(result.elapsedMs / 1_000).toFixed(1)} 秒 · {resultContext?.presetName}</small></span>
        </header>
        <div className={`result-state ${resultImported ? "imported" : "waiting"}`}>
          {resultImported ? <Check size={15} /> : busy ? <LoaderCircle className="spin" size={15} /> : <FileDown size={15} />}
          <span><strong>{resultImported ? "已导入 PSD 新图层" : busy ? "正在完成本次任务" : "结果已保存，等待你的处理"}</strong><small>{resultImported ? "仍可另存为独立图像文件" : busy ? taskTitle : "图片不会因返回修改或关闭结果页而丢失"}</small></span>
        </div>
        <div className="result-preview">{resultPreview
          ? <img src={dataUrl(resultPreview)} alt="AI 生成结果预览" />
          : <div className="safe-preview-placeholder"><AlertTriangle size={20} /><span>安全预览不可用，原始结果仍可另存或导入 PSD</span></div>}
        </div>
        <button className="result-view-button" onClick={() => setResultViewerOpen(true)} disabled={busy || !resultPreview}><Maximize2 size={15} /> 大图查看</button>
        {(resultNotice || warning || error) && <div className="result-feedback" aria-live="polite">
          {resultNotice && <div className="result-notice"><Check size={14} /><span>{resultNotice}</span></div>}
          {warning && <div className="result-warning"><AlertTriangle size={14} /><span>{warning}</span></div>}
          {error && <div className="result-error"><CircleStop size={14} /><span>{error}</span></div>}
        </div>}
        <footer className="result-command-bar">
          <div className="result-actions-secondary"><button className="secondary-button" onClick={saveCurrentResult} disabled={savingFile || busy}><FileDown size={15} /> {savingFile ? "正在保存…" : "另存图像"}</button><button className="secondary-button billing" onClick={runGeneration} disabled={busy}><WandSparkles size={15} /> 再生成（再次计费）</button></div>
          <div className="result-actions"><button className="primary-button" onClick={importCurrentResult} disabled={busy || resultImported}>{resultImported ? <><Check size={15} /> 已导入 PSD</> : <><Download size={15} /> 导入 PSD 新图层</>}</button></div>
        </footer>
      </main>
      {resultViewerOpen && resultPreview && <ResultImageViewer
        image={result.image}
        preview={resultPreview}
        imported={resultImported}
        saving={savingFile}
        onClose={() => setResultViewerOpen(false)}
        onSave={saveCurrentResult}
        onImport={importCurrentResult}
      />}
    </>;
  }

  return (
    <main className={`app-shell ${busy ? "has-active-task" : ""} ${modalOpen ? "modal-is-open" : ""}`}>
      <header className="topbar">
        <div className="brand-mark"><Brush size={17} strokeWidth={2.2} /></div>
        <div className="brand-copy"><strong>云 AI 绘画</strong><span>PAINT WORKBENCH</span></div>
        <button className="settings-button" onClick={() => setSettingsOpen(true)} disabled={busy} aria-label="打开模型与插件设置">
          <Settings size={14} /><span>设置</span>
        </button>
      </header>

      <section className="model-toolbar" aria-label="选择图像模型">
        {PROVIDER_IDS.map((provider) => (
          <button
            key={provider}
            className={settings.provider === provider ? "selected" : ""}
            onClick={() => selectProvider(provider)}
            disabled={busy}
            aria-pressed={settings.provider === provider}
          >
            <span className={`model-status-dot ${credentialStates[provider] === "saved" ? "ready" : ""}`} />
            <span><strong>{providerToolbarName(provider)}</strong><small>{credentialLabel(credentialStates[provider])}</small></span>
          </button>
        ))}
      </section>

      {relayProviderSelected && <div className="relay-service-notice">
        <AlertTriangle size={14} />
        <span><strong>第三方中转服务</strong><small>画布会上传至 Aixoras；公开编辑接口目前只保证单张主图，不发送参考图或选区蒙版。</small></span>
      </div>}

      <div className="workbench-scroll">
        <PanelTitle index="1" title="你要做什么" aside={activeTaskLabel} />
        <section className="operation-switch task-switch" aria-label="选择绘画任务">
          {WORKFLOW_TASKS.map((item) => (
            <button key={item.id} className={activeWorkflowTask === item.id ? "active" : ""} onClick={() => selectTask(item.id)} disabled={busy} aria-pressed={activeWorkflowTask === item.id}>
              <span>{item.label}</span><small>{item.hint}</small>
            </button>
          ))}
        </section>

        <PanelTitle index="2" title="使用什么画面" aside={documentContext ? "画布已连接" : "没有文档"} />
        <section className="task-summary-card input-card">
          <div className="document-summary">
            <span className={documentContext ? "context-icon ready" : "context-icon"}>{documentContext ? <Check size={14} /> : <AlertTriangle size={14} />}</span>
            <span><strong>{documentContext?.documentName ?? "请先打开 Photoshop 文档"}</strong><small>{documentContext ? `${documentContext.documentWidth}×${documentContext.documentHeight} · ${documentContext.activeLayerName ?? "未选择图层"}` : "插件不会在没有文档时发起请求"}</small></span>
          </div>
          <div className="segmented input-segmented">
            <button className={settings.sourceMode === "current-layer" ? "active" : ""} onClick={() => patchSettings({ sourceMode: "current-layer" })} disabled={busy} aria-pressed={settings.sourceMode === "current-layer"}><Layers3 size={14} /> 当前图层</button>
            <button className={settings.sourceMode === "visible-composite" ? "active" : ""} onClick={() => patchSettings({ sourceMode: "visible-composite" })} disabled={busy} aria-pressed={settings.sourceMode === "visible-composite"}><Eye size={14} /> 可见画面</button>
          </div>
          <label className="switch-row selection-row"><span><strong>检测到选区时只处理选区</strong><small>{relayProviderSelected && documentContext?.hasSelection ? "中转不接收蒙版；导入时仍会重新套用原选区" : documentContext?.hasSelection ? "当前已检测到选区，结果会保留蒙版" : "当前没有选区，将处理所选输入范围"}</small></span><input type="checkbox" checked={settings.useSelection} onChange={(event) => patchSettings({ useSelection: event.target.checked })} disabled={busy} /></label>
        </section>

        <PanelTitle index="3" title="想要什么效果" aside={settings.promptMode === "free" ? "自由提示词" : preset?.name} />
        <section className="effect-panel">
          {settings.promptMode === "preset" ? <>
            <label htmlFor="preset-select">选择预设</label>
            <select id="preset-select" value={preset?.id ?? ""} onChange={(event) => selectPreset(event.target.value)} disabled={busy}>{availablePresets.map((item) => <option key={item.id} value={item.id}>{item.name}{item.custom ? " · 自定义" : ""}</option>)}</select>
            <div className="preset-description"><span>{preset?.description}</span><em>建议 {preset?.defaultOutput === "preview" ? "1K 草稿" : "2K 标准"}</em></div>
            {operation === "render" && <small className="render-input-tip">要保留原配色：输入本身需包含颜色，或添加“配色”参考图。</small>}
            <div className="instruction-panel embedded-instructions">
              <label htmlFor="additional-prompt">补充要求（可选）</label>
              <textarea className="additional-prompt-input" id="additional-prompt" value={additionalPrompt} onChange={(event) => setAdditionalPrompt(event.target.value)} rows={3} placeholder="例如：保留红色围巾，不要改变面部表情" />
              <button className="advanced-toggle" onClick={() => setFullPromptOpen((value) => !value)} aria-expanded={fullPromptOpen}><ChevronDown className={fullPromptOpen ? "expanded" : ""} size={14} /> {fullPromptOpen ? "收起高级提示词" : "编辑完整提示词（高级）"}</button>
              {fullPromptOpen && <div className="full-prompt-editor"><textarea className="full-prompt-input" value={prompt} onChange={(event) => setPrompt(event.target.value)} rows={8} aria-label="完整模型提示词" /><div className="prompt-footer"><span>{prompt.length} 字符</span><button onClick={() => setPrompt(promptForProvider(preset, settings.provider))}><RotateCcw size={13} /> 恢复内置模板</button></div></div>}
              <div className="preset-actions">{preset?.custom && <><button onClick={updateCustomPreset}><Save size={13} /> 保存修改</button><button className="danger-text" onClick={() => setPresetToDelete(preset)}><Trash2 size={13} /> 删除预设</button></>}<button onClick={() => { setCustomPresetName(`${preset?.name ?? "新预设"} · 我的版本`); setSavingPreset(true); }}><Save size={13} /> 另存为新预设</button></div>
            </div>
          </> : <div className="instruction-panel free-instructions">
            <div className="free-mode-summary"><strong>自由创作不使用任何预设</strong><span>请直接写完整要求，模型不会追加内置结构约束或风格模板。</span></div>
            <label htmlFor="free-prompt">自由提示词（必填）</label>
            <textarea ref={freePromptRef} className="additional-prompt-input free-prompt-input" id="free-prompt" value={freePrompt} onChange={(event) => setFreePrompt(event.target.value)} rows={6} placeholder="完整描述你希望模型如何修改或渲染当前画面，例如：保留人物姿势和服装设计，将材质改为红色丝绸，并增加暖色电影光。" />
          </div>}
        </section>

        <section className="reference-summary-card" aria-label="参考图摘要">
          <div className="reference-summary-head">
            <span><strong>参考图</strong><small>{references.length ? `已添加 ${references.length} 张，最多 4 张` : "尚未添加，可用于锁定风格、角色、材质或配色"}</small></span>
            <em>{references.length}/4</em>
          </div>
          {references.length > 0 && <div className="reference-summary-items">
            {references.map((item) => <button key={item.image.id} onClick={() => openReferenceManager(item.image.id)} disabled={busy} title={`${item.image.name} · ${ROLE_LABELS[item.role]}`}>
              {item.preview ? <img src={dataUrl(item.preview)} alt={item.image.name} /> : <i className="reference-preview-missing"><ImagePlus size={16} /></i>}<span>{ROLE_LABELS[item.role]}</span>
            </button>)}
          </div>}
          {relayProviderSelected && references.length > 0 && <p className="relay-reference-note">当前中转模型不发送参考图；生成前请在管理窗口中移除。</p>}
          <button className="reference-manage-button" onClick={() => openReferenceManager()} disabled={busy}>
            <ImagePlus size={15} /><span>{references.length ? "查看、添加或删除参考图" : "打开参考图管理"}</span><em>进入独立窗口 ›</em>
          </button>
        </section>

        <Disclosure title="输出与其他设置" aside={`${outputLabel(settings)} · ${settings.autoImport ? "自动导入" : "先看结果"}`} open={advancedOpen} onToggle={() => setAdvancedOpen((value) => !value)} disabled={busy}>
          <section className="output-settings">
            <div className="output-heading"><strong>输出档位</strong><small>{relayProviderSelected ? `当前模型：${aixorasModel(settings) || "未设置"}` : settings.provider === "openai" && settings.outputMode === "final" && settings.finalResolution === "4K" ? "GPT 超 2K 输出仍属实验性" : "档位越高，等待和费用通常越高"}</small></div>
            <div className="segmented output-segmented"><button className={settings.outputMode === "preview" ? "active" : ""} onClick={() => patchSettings({ outputMode: "preview" })} disabled={busy} aria-pressed={settings.outputMode === "preview"}>1K<small>草稿</small></button><button className={settings.outputMode === "final" && settings.finalResolution === "2K" ? "active" : ""} onClick={() => patchSettings({ outputMode: "final", finalResolution: "2K" })} disabled={busy} aria-pressed={settings.outputMode === "final" && settings.finalResolution === "2K"}>2K<small>标准</small></button><button className={settings.outputMode === "final" && settings.finalResolution === "4K" ? "active" : ""} onClick={() => patchSettings({ outputMode: "final", finalResolution: "4K" })} disabled={busy} aria-pressed={settings.outputMode === "final" && settings.finalResolution === "4K"}>4K<small>精细</small></button></div>
            <label className="consent-row"><input type="checkbox" checked={settings.consentedToUpload} onChange={(event) => patchSettings({ consentedToUpload: event.target.checked })} disabled={busy} /><span>允许把{relayProviderSelected ? "画布主图" : "画布与参考图"}上传到 {providerName(settings.provider)}</span></label>
            <button className="inline-settings-button" onClick={() => setSettingsOpen(true)} disabled={busy}><Settings size={13} /> 自动导入与重试设置</button>
          </section>
        </Disclosure>

        {warning && <div className="warning-banner"><AlertTriangle size={15} /><span>{warning}</span></div>}
        {error && <div className="error-banner"><CircleStop size={15} /><span>{error}</span></div>}
      </div>

      <footer className="action-dock">
        {result && !resultOpen && <button className="result-reopen-button" onClick={() => setResultOpen(true)} disabled={busy}>
          <Eye size={14} /><span>查看最近成功结果</span><em>{resultImported ? "已导入 PSD" : "可另存/导入"}</em>
        </button>}
        {busy ? <div className="task-progress-card" role="status" aria-live="assertive">
          <div className="task-progress-head"><span><LoaderCircle className="spin" size={14} /><strong>{step} · {taskTitle}</strong></span><time>{elapsedSeconds} 秒</time></div>
          <p>{taskDetail} · 本次请求已锁定，不会重复提交</p><div className="task-progress-track"><i /></div>
        </div> : <div className="request-summary"><span><strong>{activeTaskLabel} · {outputLabel(settings)}</strong><small>{sourceLabel}{settings.useSelection && documentContext?.hasSelection ? " · 当前选区" : ""} · {providerName(settings.provider)} · 1 次计费</small></span></div>}
        {!busy && relayProviderSelected && settings.outputMode === "final" && settings.finalResolution === "4K"
          && Boolean(activeRelayModels.final2KModel.trim())
          && activeRelayModels.final4KModel.trim() === activeRelayModels.final2KModel.trim()
          && <div className="status-line warn"><AlertTriangle size={14} /><span>4K 档位正在使用 2K 中转模型，可在设置中修改</span></div>}
        {!busy && <div className={`status-line ${error ? "failed" : ""}`} aria-live="polite">
          {error ? <CircleStop size={14} /> : phase === "done" ? <Check size={14} /> : issue ? <AlertTriangle size={14} /> : <ShieldCheck size={14} />}
          <span title={error || issue || message}>{error || issue || message}</span>
        </div>}
        {busy ? <button className={cancellable ? "stop-button" : "importing-button"} onClick={cancelGeneration} disabled={!cancellable}>
          {cancellable ? <><CircleStop size={17} /> 停止等待</> : <><LoaderCircle className="spin" size={17} /> 正在完成本地写入</>}
        </button> : <button className="generate-button" onClick={runGeneration} disabled={!activePreset || credentialStates[settings.provider] === "loading"} aria-label={`开始${activeTaskLabel}；点击后将发起 1 次计费请求`}>
          <WandSparkles size={18} /><span>开始{activeTaskLabel}</span><em>{providerName(settings.provider)}</em>
        </button>}
      </footer>

      {referenceManagerOpen && <Modal title={`参考图管理 · ${references.length}/4`} onClose={() => setReferenceManagerOpen(false)}>
        <div className="reference-manager">
          <p className="modal-copy">参考图不会替换当前画布。先添加图片，再为每张图指定“风格、角色、材质或配色”用途；生成时最多发送 4 张。</p>
          {relayProviderSelected && <p className="relay-reference-note">当前中转站接口只保证单张主图，不能新增或发送参考图。你仍可在这里查看和删除已有图片。</p>}
          <div className="reference-add-actions">
            <button onClick={() => addReference("layer")} disabled={references.length >= 4 || relayProviderSelected || Boolean(referenceAdding)}><Layers3 size={16} /><span><strong>{referenceAdding === "layer" ? "正在读取当前图层…" : "从当前图层添加"}</strong><small>读取 Photoshop 当前选中的图层</small></span></button>
            <button onClick={() => addReference("file")} disabled={references.length >= 4 || relayProviderSelected || Boolean(referenceAdding)}><ImagePlus size={16} /><span><strong>{referenceAdding === "file" ? "正在打开文件…" : "从本地文件添加"}</strong><small>支持 PNG、JPG、JPEG</small></span></button>
          </div>
          {error && <div className="reference-manager-error" role="alert"><CircleStop size={14} /><span>{error}</span></div>}
          {references.length >= 4 && <p className="reference-limit-note">已达到 4 张上限；如需更换，请先删除一张。</p>}
          {selectedReference ? <>
            <figure className="reference-large-preview">
              {selectedReference.preview
                ? <img src={dataUrl(selectedReference.preview)} alt={`正在查看 ${selectedReference.image.name}`} />
                : <div className="reference-preview-unavailable"><AlertTriangle size={18} />预览不可用</div>}
              <figcaption><strong>{selectedReference.image.name}</strong><span>{selectedReference.source === "local-file" ? "本地文件" : "Photoshop 当前图层"} · {selectedReference.image.width && selectedReference.image.height ? `${selectedReference.image.width}×${selectedReference.image.height}` : "尺寸未知"} · {ROLE_LABELS[selectedReference.role]}参考</span></figcaption>
            </figure>
            <div className="reference-manager-list" aria-label="已添加的参考图">
              {references.map((item, index) => <article className={`reference-manager-item ${selectedReference.image.id === item.image.id ? "selected" : ""}`} key={item.image.id}>
                <button className="reference-item-preview" onClick={() => setSelectedReferenceId(item.image.id)} aria-label={`查看参考图 ${item.image.name}`}>
                  {item.preview ? <img src={dataUrl(item.preview)} alt="" /> : <i className="reference-preview-missing"><ImagePlus size={16} /></i>}
                  <span><strong>{index + 1}. {item.image.name}</strong><small>{item.source === "local-file" ? "本地文件" : "Photoshop 当前图层"} · {item.image.width && item.image.height ? `${item.image.width}×${item.image.height}` : "尺寸未知"}</small></span>
                </button>
                <label><span>参考用途</span><select value={item.role} onChange={(event) => updateRole(item.image.id, event.target.value as ReferenceRole)} aria-label={`${item.image.name} 的参考用途`}>
                  {Object.entries(ROLE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select></label>
                <button className="reference-delete-button" onClick={() => removeReference(item.image.id)}><Trash2 size={14} /> 删除这张参考图</button>
              </article>)}
            </div>
          </> : <div className="reference-empty-state">
            <ImagePlus size={28} /><strong>还没有参考图</strong><span>可以从当前 Photoshop 图层添加，也可以选择本地图片。添加后这里会显示大图、名称、来源、尺寸和删除入口。</span>
          </div>}
          <div className="reference-role-help"><strong>用途怎么选？</strong><span>风格＝笔触与画风；角色＝人物身份和造型；材质＝衣料、金属等质感；配色＝颜色方案。</span></div>
        </div>
      </Modal>}

      {settingsOpen && <Modal title="模型与插件设置" onClose={() => setSettingsOpen(false)}>
        <div className="settings-stack">
          <label className="field-label">选择要配置的模型</label>
          <div className="provider-switch settings-provider-switch">
            {PROVIDER_IDS.map((provider) => <button key={provider} className={settings.provider === provider ? "selected" : ""} onClick={() => selectProvider(provider)} aria-pressed={settings.provider === provider}>
              <span className={`provider-monogram ${provider === "gemini" ? "banana" : isRelayProvider(provider) ? "relay" : ""}`}>{provider === "openai" ? "O" : provider === "gemini" ? "G" : provider === "aixoras" ? "R" : "B"}</span>
              <span><strong>{providerName(provider)}</strong><small>{credentialLabel(credentialStates[provider])}</small></span>
            </button>)}
          </div>
          {relayProviderSelected && <div className="relay-config-block">
            <div className="relay-origin"><span>中转地址</span><strong>{AIXORAS_API_ROOT}</strong><small>为保护密钥和画布，当前版本只允许此已配置域名。</small></div>
            <div className="relay-catalog-block">
              <button className="relay-catalog-refresh" onClick={() => refreshRelayModelCatalog()} disabled={relayCatalogLoading || !apiKeys.aixoras.trim()}>{relayCatalogLoading ? "正在读取模型…" : "用当前 Key 读取可用模型"}</button>
              {relayCatalogStatus && <small className="relay-catalog-status" role="status">{relayCatalogStatus}</small>}
              {relayImageModels.length > 0 && <div className="relay-model-options" aria-label="Key 可用的图像模型">
                {relayImageModels.slice(0, 8).map((model) => <button key={model} onClick={() => applyAixorasModel(settings.provider as Extract<ProviderId, "aixoras" | "aixoras-banana">, model)} title={`将 ${model} 用于全部输出档位`}>{model}</button>)}
              </div>}
            </div>
            <label htmlFor="relay-model-1k">1K 草稿模型</label>
            <input id="relay-model-1k" className="relay-model-input" value={activeRelayModels.previewModel} onChange={(event) => editAixorasModel(settings.provider as Extract<ProviderId, "aixoras" | "aixoras-banana">, "previewModel", event.target.value)} placeholder={settings.provider === "aixoras" ? "gpt-image-2-1k" : "填写中转站实际提供的 Banana 模型名"} maxLength={100} />
            <label htmlFor="relay-model-2k">2K 标准模型</label>
            <input id="relay-model-2k" className="relay-model-input" value={activeRelayModels.final2KModel} onChange={(event) => editAixorasModel(settings.provider as Extract<ProviderId, "aixoras" | "aixoras-banana">, "final2KModel", event.target.value)} placeholder={settings.provider === "aixoras" ? "gpt-image-2-2k" : "填写中转站实际提供的 Banana 模型名"} maxLength={100} />
            <label htmlFor="relay-model-4k">4K 档位模型</label>
            <input id="relay-model-4k" className="relay-model-input" value={activeRelayModels.final4KModel} onChange={(event) => editAixorasModel(settings.provider as Extract<ProviderId, "aixoras" | "aixoras-banana">, "final4KModel", event.target.value)} placeholder="由中转站提供的模型名" maxLength={100} />
            <small>{settings.provider === "aixoras" ? "公开文档只明确示例了 GPT 1K 与 2K；4K 默认回落到 2K 模型。" : "已按 NewAPI 兼容模型名预填 nano-banana-2；Aixoras 未公开确认，若账户模型列表名称不同请在此修改。"}</small>
          </div>}
          <div className="key-block">
            <label htmlFor="api-key-input">{providerName(settings.provider)} API Key</label>
            <div className="key-input"><KeyRound size={14} /><input id="api-key-input" type={showKeys ? "text" : "password"} value={apiKeys[settings.provider]} placeholder={settings.provider === "gemini" ? "AIza…" : "sk-…"} onChange={(event) => editKey(settings.provider, event.target.value)} /><button onClick={() => setShowKeys((value) => !value)} aria-label={showKeys ? "隐藏密钥" : "显示密钥"}>{showKeys ? "隐藏" : "显示"}</button></div>
            <div className="key-actions"><button className="verify-button" onClick={() => verifyAndSaveKey(settings.provider)} disabled={credentialStates[settings.provider] === "verifying"}>{credentialStates[settings.provider] === "verifying" ? "正在验证…" : "验证并安全保存"}</button><button className="clear-key-button" onClick={() => removeKey(settings.provider)} disabled={!apiKeys[settings.provider]}>清除</button></div>
            <small className="key-help">只有验证成功后才会标记“已就绪”。密钥仅保存在本机 UXP 安全存储。{relayProviderSelected ? "GPT 与 Banana 中转共用同一枚 Aixoras 密钥；密钥和画布会交给第三方中转服务。" : ""}</small>
          </div>
          {keyStatus && <p className="key-status" role="status">{keyStatus}</p>}
          <label className="switch-row setting-switch"><span><strong>生成后自动导入</strong><small>关闭时先预览，再决定是否写入图层</small></span><input type="checkbox" checked={settings.autoImport} onChange={(event) => patchSettings({ autoImport: event.target.checked })} /></label>
          <label className="switch-row setting-switch"><span><strong>服务繁忙时自动重试</strong><small>最多重试 2 次；真实验收时应关闭以节省额度</small></span><input type="checkbox" checked={settings.autoRetry} onChange={(event) => patchSettings({ autoRetry: event.target.checked })} /></label>
          <small className="build-version">版本 {BUILD_VERSION} · Photoshop 重启后由后台守护自动加载</small>
        </div>
      </Modal>}

      {savingPreset && preset && <Modal title="另存为自定义预设" onClose={() => setSavingPreset(false)} compact>
        <div className="preset-save-form"><label htmlFor="custom-preset-name">预设名称</label><input className="preset-name-input" id="custom-preset-name" value={customPresetName} onChange={(event) => setCustomPresetName(event.target.value)} maxLength={40} /><p>保存当前 {providerName(settings.provider)} 完整提示词；内置预设不会被覆盖。</p><button className="primary-button full-width" onClick={savePromptAsPreset} disabled={!customPresetName.trim()}><Save size={15} /> 确认保存</button></div>
      </Modal>}

      {presetToDelete && <Modal title="删除自定义预设" onClose={() => setPresetToDelete(null)} compact>
        <p className="modal-copy">确定删除“{presetToDelete.name}”吗？内置预设不会受影响。</p><div className="confirm-actions"><button className="secondary-button" onClick={() => setPresetToDelete(null)}>取消</button><button className="danger-button" onClick={deleteCustomPreset}><Trash2 size={15} /> 删除</button></div>
      </Modal>}
    </main>
  );
}

function PanelTitle({ index, title, aside }: { index: string; title: string; aside?: string }) {
  return <div className="section-title"><span>{index}</span><strong>{title}</strong><div />{aside && <small>{aside}</small>}</div>;
}

function Disclosure({ title, aside, open, onToggle, disabled, children }: {
  title: string;
  aside: string;
  open: boolean;
  onToggle: () => void;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  return <section className={`disclosure ${open ? "open" : ""}`}>
    <button className="disclosure-button" onClick={onToggle} disabled={disabled} aria-expanded={open}>
      <span><strong>{title}</strong><small>{aside}</small></span><ChevronDown size={15} />
    </button>
    {open && <div className="disclosure-body">{children}</div>}
  </section>;
}

function Modal({ title, onClose, children, compact = false }: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  compact?: boolean;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => ref.current?.focus(), []);
  return createPortal(<div className="modal-backdrop" onKeyDown={(event) => { if (event.key === "Escape") onClose(); }}>
    <div ref={ref} tabIndex={-1} className={`modal ${compact ? "modal-compact" : ""}`} role="dialog" aria-modal="true" aria-label={title}>
      <div className="modal-header"><strong>{title}</strong><button onClick={onClose} aria-label="关闭">×</button></div>
      <div className="modal-body">{children}</div>
    </div>
  </div>, document.body);
}

function ResultImageViewer({ image, preview, imported, saving, onClose, onSave, onImport }: {
  image: ImageAsset;
  preview: ImageAsset;
  imported: boolean;
  saving: boolean;
  onClose: () => void;
  onSave: () => void;
  onImport: () => void;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => ref.current?.focus(), []);
  return createPortal(<div className="image-viewer-backdrop" onKeyDown={(event) => { if (event.key === "Escape") onClose(); }}>
    <section ref={ref} tabIndex={-1} className="image-viewer" role="dialog" aria-modal="true" aria-label="生成结果大图查看">
      <header className="image-viewer-header"><span><strong>生成结果大图</strong><small>{image.width && image.height ? `${image.width}×${image.height}` : image.name}</small></span><button onClick={onClose} aria-label="关闭大图查看">×</button></header>
      <div className="image-viewer-canvas"><img src={dataUrl(preview)} alt="AI 生成结果大图" /></div>
      <footer className="image-viewer-actions">
        <button className="secondary-button" onClick={onSave} disabled={saving}><FileDown size={15} /> {saving ? "正在保存…" : "另存图像"}</button>
        <button className="primary-button" onClick={onImport} disabled={imported}>{imported ? <><Check size={15} /> 已导入 PSD</> : <><Download size={15} /> 导入 PSD 新图层</>}</button>
      </footer>
    </section>
  </div>, document.body);
}
