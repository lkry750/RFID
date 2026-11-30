const status = document.querySelector("#status");
const result = document.querySelector("#result");
const form = document.querySelector("#write-form");
const fields = document.querySelector("#fields");
const writeButton = document.querySelector("#write");
const readButton = document.querySelector("#read");
const cancelButton = document.querySelector("#cancel");
const photoTypes = new Set(["image/jpeg", "image/png", "image/webp"]);
const photoInput = document.querySelector("#photo");
const photoStatus = document.querySelector("#photo-status");
const samplePhoto = document.querySelector("#sample-photo");
let photoData = null;
let activeOperation = null;

function setOperation(operation) {
  activeOperation = operation;
  if (writeButton) writeButton.disabled = operation !== null;
  if (fields) fields.disabled = operation !== null;
  if (readButton) readButton.disabled = operation !== null;
  cancelButton.hidden = operation === null;
}

async function runOperation(waitingMessage, perform, failureHint = "") {
  if (activeOperation) return;

  const operation = new AbortController();
  setOperation(operation);
  status.textContent = waitingMessage;

  try {
    await perform(new NDEFReader(), operation.signal);
  } catch (error) {
    if (!operation.signal.aborted) {
      status.textContent = `操作に失敗しました。NFCの設定、権限、タグの対応形式を確認してください。(${error.name}) ${failureHint}`;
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

photoInput?.addEventListener("change", async () => {
  const photo = photoInput.files[0];
  photoData = null;
  if (!photo) {
    photoStatus.textContent = "写真が選択されていません。";
    return;
  }
  if (!photoTypes.has(photo.type)) {
    photoStatus.textContent = "JPEG、PNG、WebPのいずれかを選んでください。";
    return;
  }

  photoStatus.textContent = "画像を準備しています。";
  try {
    const data = await photo.arrayBuffer();
    if (photoInput.files[0] !== photo) return;
    photoData = data;
    photoStatus.textContent = `${photo.name}（${photo.size.toLocaleString("ja-JP")} B）。NDEFの管理情報の分も容量が必要です。`;
  } catch {
    if (photoInput.files[0] === photo) {
      photoStatus.textContent = "画像ファイルを読み取れませんでした。";
    }
  }
});

samplePhoto?.addEventListener("click", () => {
  const png = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNgKGAAAADkAHH1iECRAAAAAElFTkSuQmCC"), (byte) => byte.charCodeAt(0));
  const transfer = new DataTransfer();
  transfer.items.add(new File([png], "sample.png", { type: "image/png" }));
  photoInput.files = transfer.files;
  photoInput.dispatchEvent(new Event("change"));
});

form?.addEventListener("submit", (event) => {
  event.preventDefault();
  if (writeButton.disabled) return;

  const text = document.querySelector("#message").value;
  const url = document.querySelector("#url").value.trim();
  const photo = photoInput.files[0];
  const records = [];

  if (text.trim()) records.push({ recordType: "text", data: text, lang: "ja" });
  if (url) {
    try {
      new URL(url);
    } catch {
      status.textContent = "https:// などで始まるURLを入力してください。";
      document.querySelector("#url").focus();
      return;
    }
    records.push({ recordType: "url", data: url });
  }
  if (photo && !photoData) {
    status.textContent = photoStatus.textContent;
    return;
  }
  if (!records.length && !photo) {
    status.textContent = "テキスト、URL、写真のいずれかを指定してください。";
    return;
  }

  if (photo) records.push({ recordType: "mime", mediaType: photo.type, data: photoData });
  const failureHint = photo
    ? `画像は${photo.size.toLocaleString("ja-JP")} Bです。容量を切り分けるには、テキストとURLを空にして実験用PNGだけで試してください。`
    : "";
  runOperation("書き込み待機中。タグを1枚かざしてください。", async (reader, signal) => {
    await reader.write({ records }, { signal });
    if (!signal.aborted) status.textContent = "書き込みました。タグを離し、ヘッダーの「read」から読み取れます。";
  }, failureHint);
});

readButton?.addEventListener("click", () => {
  result.textContent = "読み取り待機中";
  runOperation("読み取り待機中。タグを1枚かざしてください。", async (reader, signal) => {
    try {
      const event = await readOnce(reader, signal);
      if (signal.aborted) return;

      result.replaceChildren();
      for (const record of event.message.records) {
        const item = document.createElement("p");
        switch (record.recordType) {
          case "text":
            item.textContent = `テキスト\n${new TextDecoder(record.encoding || "utf-8").decode(record.data)}`;
            break;
          case "url":
          case "absolute-url":
            item.textContent = `URL\n${new TextDecoder().decode(record.data)}`;
            break;
          case "mime":
            if (!photoTypes.has(record.mediaType)) {
              item.textContent = `MIME：${record.mediaType}`;
              break;
            }

            const bytes = record.data?.byteLength ?? 0;
            item.textContent = `写真（${record.mediaType}、${bytes.toLocaleString("ja-JP")} B）`;
            if (bytes === 0) {
              item.append("。画像データが空です。");
              break;
            }

            const image = document.createElement("img");
            const source = URL.createObjectURL(new Blob([record.data], { type: record.mediaType }));
            image.alt = "タグから読み取った写真";
            image.onload = () => {
              item.firstChild.appendData(` ${image.naturalWidth} × ${image.naturalHeight} px`);
              URL.revokeObjectURL(source);
            };
            image.onerror = () => {
              image.remove();
              item.append("。画像データは読み取れましたが、表示できませんでした。");
              URL.revokeObjectURL(source);
            };
            item.append(image);
            image.src = source;
            break;
          case "empty":
            item.textContent = "空のレコード";
            break;
          default:
            item.textContent = `レコード種別：${record.recordType}`;
        }
        result.append(item);
      }
      if (!event.message.records.length) result.textContent = "タグにデータがありません。";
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
