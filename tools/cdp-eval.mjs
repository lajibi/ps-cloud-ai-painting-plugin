const [socketUrl, expression] = process.argv.slice(2);

if (!socketUrl || !expression) {
  console.error("Usage: node tools/cdp-eval.mjs <websocket-url> <expression>");
  process.exit(2);
}

const socket = new WebSocket(socketUrl);
let contextId;
let requestId = 1;
let evaluationId;
const timeout = setTimeout(() => {
  console.error("Timed out waiting for the UXP runtime.");
  socket.close();
  process.exit(1);
}, 8_000);

function evaluate() {
  evaluationId = requestId++;
  socket.send(JSON.stringify({
    id: evaluationId,
    method: "Runtime.evaluate",
    params: {
      expression,
      contextId,
      awaitPromise: true,
      returnByValue: true
    }
  }));
}

socket.addEventListener("open", () => {
  socket.send(JSON.stringify({ id: requestId++, method: "Runtime.enable" }));
});

socket.addEventListener("message", (event) => {
  const message = JSON.parse(String(event.data));
  if (message.method === "Runtime.executionContextCreated" && !contextId) {
    contextId = message.params.context.id;
    evaluate();
    return;
  }
  if (message.id === evaluationId && message.result?.exceptionDetails) {
    clearTimeout(timeout);
    console.error(JSON.stringify(message.result.exceptionDetails));
    socket.close();
    process.exitCode = 1;
    return;
  }
  if (message.id === evaluationId && message.result?.result) {
    clearTimeout(timeout);
    console.log(JSON.stringify(message.result.result.value ?? message.result.result.description ?? message.result.result));
    socket.close();
  }
  if (message.id === evaluationId && message.error) {
    clearTimeout(timeout);
    console.error(JSON.stringify(message.error));
    socket.close();
    process.exitCode = 1;
  }
});

socket.addEventListener("error", (error) => {
  clearTimeout(timeout);
  console.error(error.message || "WebSocket connection failed.");
  process.exitCode = 1;
});
