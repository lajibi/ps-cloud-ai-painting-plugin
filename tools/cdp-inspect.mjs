const endpoint = process.argv[2];
if (!endpoint) throw new Error("Usage: node tools/cdp-inspect.mjs <ws-url>");

const socket = new WebSocket(endpoint);
let nextId = 1;
const pending = new Map();
const contexts = [];
const events = [];

function send(method, params = {}) {
  const id = nextId++;
  socket.send(JSON.stringify({ id, method, params }));
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`${method} timed out`));
    }, 5000);
    pending.set(id, { resolve, reject, timer });
  });
}

socket.addEventListener("message", (event) => {
  const message = JSON.parse(String(event.data));
  if (message.id && pending.has(message.id)) {
    const entry = pending.get(message.id);
    clearTimeout(entry.timer);
    pending.delete(message.id);
    if (message.error) entry.reject(new Error(message.error.message));
    else entry.resolve(message.result);
    return;
  }
  if (message.method === "Runtime.executionContextCreated") contexts.push(message.params.context);
  if (message.method === "Runtime.exceptionThrown" || message.method === "Runtime.consoleAPICalled") {
    events.push(message);
  }
});

await new Promise((resolve, reject) => {
  socket.addEventListener("open", resolve, { once: true });
  socket.addEventListener("error", reject, { once: true });
});

await send("Runtime.enable");
await new Promise((resolve) => setTimeout(resolve, 400));
const context = contexts.find((item) => item.auxData?.isDefault) ?? contexts[0];
if (!context) throw new Error("No UXP execution context found");

const expression = `JSON.stringify({
  title: document.title,
  rootText: document.getElementById("root")?.innerText ?? "",
  buttons: Array.from(document.querySelectorAll("button")).map((button) => ({
    text: button.innerText,
    disabled: button.disabled,
    className: button.className
  })),
  status: document.querySelector(".status-line")?.innerText ?? "",
  error: document.querySelector(".error-banner")?.innerText ?? "",
  settings: localStorage.getItem("ps-cloud-ai:settings"),
  viewport: {
    width: document.documentElement?.clientWidth ?? 0,
    height: document.documentElement?.clientHeight ?? 0
  },
  scroll: {
    top: document.querySelector(".app-shell")?.scrollTop,
    height: document.querySelector(".app-shell")?.scrollHeight,
    client: document.querySelector(".app-shell")?.clientHeight
  }
})`;

const evaluation = await send("Runtime.evaluate", {
  contextId: context.id,
  expression,
  returnByValue: true
});

console.log(JSON.stringify({
  context: { id: context.id, name: context.name, origin: context.origin },
  evaluation,
  page: typeof evaluation.result.value === "string"
    ? JSON.parse(evaluation.result.value)
    : evaluation.result.value,
  events
}, null, 2));

socket.close();
