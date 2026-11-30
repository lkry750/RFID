const status = document.querySelector("#status");
const result = document.querySelector("#result");
const form = document.querySelector("#write-form");
const fields = document.querySelector("#fields");
const writeButton = document.querySelector("#write");
const readButton = document.querySelector("#read");
const cancelButton = document.querySelector("#cancel");
let activeOperation = null;

function setOperation(operation) {
  activeOperation = operation;
  if (writeButton) writeButton.disabled = operation !== null;
  if (fields) fields.disabled = operation !== null;
  if (readButton) readButton.disabled = operation !== null;
  cancelButton.hidden = operation === null;
}

async function runOperation(waitingMessage, perform) {
  if (activeOperation) return;

  const operation = new AbortController();
  setOperation(operation);
  status.textContent = waitingMessage;

  try {
    await perform(new NDEFReader(), operation.signal);
  } catch (error) {
    if (!operation.signal.aborted) {
      status.textContent = `操作に失敗しました。NFCの設定、権限、タグの対応形式を確認してください。(${error.name})`;
    }
  } finally {
    operation.abort();
    if (activeOperation === operation) setOperation(null);
  }
}

function readOnce(reader, signal) {
  return new Promise((resolve, reject) => {
    signal.addEventListener("abort", () => reject(signal.reason), { once: true });
    reader.addEventListener("reading", resolve, { once: true, signal });
    reader.addEventListener("readingerror", () => {
      status.textContent = "タグを読み取れませんでした。位置を変えるか、別のタグをかざしてください。";
    }, { signal });
    reader.scan({ signal }).catch(reject);
  });
}

form?.addEventListener("submit", (event) => {
  event.preventDefault();
  if (writeButton.disabled) return;

  const text = document.querySelector("#message").value;
  const url = document.querySelector("#url").value.trim();
  const json = document.querySelector("#json").value.trim();
  const records = [];

  if (text.trim()) records.push({ recordType: "text", data: text, lang: "ja" });
  if (url) records.push({ recordType: "url", data: url });
  if (json) {
    try {
      JSON.parse(json);
    } catch {
      status.textContent = "JSONの形式を確認してください。";
      document.querySelector("#json").focus();
      return;
    }
    records.push({
      recordType: "mime",
      mediaType: "application/json",
      data: new TextEncoder().encode(json),
    });
  }
  if (!records.length) {
    status.textContent = "テキスト、URL、JSONのいずれかを入力してください。";
    return;
  }

  runOperation("書き込み待機中。タグを1枚かざしてください。", async (reader, signal) => {
    await reader.write({ records }, { signal });
    if (!signal.aborted) status.textContent = "書き込みました。タグを離し、ヘッダーの「read」から読み取れます。";
  });
});

readButton?.addEventListener("click", () => {
  result.textContent = "読み取り待機中";
  runOperation("読み取り待機中。タグを1枚かざしてください。", async (reader, signal) => {
    try {
      const event = await readOnce(reader, signal);
      if (signal.aborted) return;

      const records = event.message.records.map((record) => {
        switch (record.recordType) {
          case "text":
            return `テキスト\n${new TextDecoder(record.encoding || "utf-8").decode(record.data)}`;
          case "url":
          case "absolute-url":
            return `URL\n${new TextDecoder().decode(record.data)}`;
          case "mime":
            if (record.mediaType === "application/json") {
              return `JSON\n${new TextDecoder().decode(record.data)}`;
            }
            return `MIME：${record.mediaType}`;
          case "empty":
            return "空のレコード";
          default:
            return `レコード種別：${record.recordType}`;
        }
      });
      result.textContent = records.join("\n\n") || "タグにデータがありません。";
      status.textContent = "読み取りました。";
    } catch (error) {
      result.textContent = "読み取ったデータはありません。";
      throw error;
    }
  });
});

cancelButton.addEventListener("click", () => {
  activeOperation?.abort();
  status.textContent = "待機をキャンセルしました。";
});

if (!window.isSecureContext) {
  status.textContent = "スマホで使うには、このページをHTTPSで開いてください。";
} else if (!("NDEFReader" in window)) {
  status.textContent = "Web NFCに対応したAndroidのChromeで開いてください。";
} else {
  setOperation(null);
  status.textContent = writeButton
    ? "入力して書き込みを開始してください。"
    : "読み取りを開始し、スマホの背面にタグをかざしてください。";
}
