(function () {
  if (typeof globalThis.TextEncoder === "undefined") {
    globalThis.TextEncoder = class TextEncoder {
      encode(input) {
        var text = String(input === undefined ? "" : input);
        var bytes = [];
        for (var index = 0; index < text.length; index += 1) {
          var code = text.charCodeAt(index);
          if (code >= 0xd800 && code <= 0xdbff && index + 1 < text.length) {
            var next = text.charCodeAt(index + 1);
            if (next >= 0xdc00 && next <= 0xdfff) {
              code = 0x10000 + ((code - 0xd800) << 10) + (next - 0xdc00);
              index += 1;
            }
          }
          if (code <= 0x7f) {
            bytes.push(code);
          } else if (code <= 0x7ff) {
            bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
          } else if (code <= 0xffff) {
            bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
          } else {
            bytes.push(0xf0 | (code >> 18), 0x80 | ((code >> 12) & 0x3f), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
          }
        }
        return new Uint8Array(bytes);
      }

      encodeInto(input, destination) {
        var encoded = this.encode(input);
        var written = Math.min(encoded.length, destination.length);
        destination.set(encoded.subarray(0, written));
        return { read: String(input).length, written: written };
      }
    };
  }

  if (typeof globalThis.TextDecoder === "undefined") {
    globalThis.TextDecoder = class TextDecoder {
      constructor(label) {
        this.encoding = String(label || "utf-8").toLowerCase().replace("_", "-");
      }

      decode(input) {
        var bytes = input instanceof Uint8Array
          ? input
          : ArrayBuffer.isView(input)
            ? new Uint8Array(input.buffer, input.byteOffset, input.byteLength)
            : new Uint8Array(input || 0);
        if (this.encoding === "latin1" || this.encoding === "iso-8859-1") {
          var latin = "";
          for (var latinIndex = 0; latinIndex < bytes.length; latinIndex += 1) latin += String.fromCharCode(bytes[latinIndex]);
          return latin;
        }

        var output = "";
        for (var index = 0; index < bytes.length;) {
          var first = bytes[index++];
          var code;
          if (first < 0x80) {
            code = first;
          } else if (first < 0xe0) {
            code = ((first & 0x1f) << 6) | (bytes[index++] & 0x3f);
          } else if (first < 0xf0) {
            code = ((first & 0x0f) << 12) | ((bytes[index++] & 0x3f) << 6) | (bytes[index++] & 0x3f);
          } else {
            code = ((first & 0x07) << 18) | ((bytes[index++] & 0x3f) << 12) | ((bytes[index++] & 0x3f) << 6) | (bytes[index++] & 0x3f);
          }
          if (code <= 0xffff) {
            output += String.fromCharCode(code);
          } else {
            code -= 0x10000;
            output += String.fromCharCode(0xd800 + (code >> 10), 0xdc00 + (code & 0x3ff));
          }
        }
        return output;
      }
    };
  }

  function showFailure(error) {
    var status = document.getElementById("boot-status");
    if (!status) return;
    var message = error && (error.message || error.reason || error);
    // Error text can contain provider/server-supplied strings; only ever
    // render it as plain text so it can never become markup in the panel.
    status.textContent = "";
    var title = document.createElement("strong");
    title.textContent = "插件界面启动失败";
    status.appendChild(title);
    status.appendChild(document.createElement("br"));
    status.appendChild(document.createTextNode(String(message || "未知错误")));
    status.style.color = "#ffb4ab";
  }

  window.addEventListener("error", function (event) {
    showFailure(event.error || event.message);
  });
  window.addEventListener("unhandledrejection", function (event) {
    showFailure(event.reason);
  });
})();
