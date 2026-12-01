"use strict";

/* =========================================================
   Học nhanh – Giai đoạn 1
   Cấu trúc câu hỏi chuẩn:
   { id, question, options: [4 chuỗi], answerIndex, explanation }
   ========================================================= */

const STORAGE_KEYS = {
  apiKey: "hocnhanh_gemini_key",
  count: "hocnhanh_count",
  noThinking: "hocnhanh_no_thinkingcfg", // các model không hỗ trợ thinkingBudget: 0
  models: "hocnhanh_flash_models",       // danh sách model Flash dùng cho chuỗi dự phòng
};
const GEMINI_MODEL = "gemini-3.8-flash";
const GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta";
const GEMINI_TIMEOUT_MS = 30000;   // timeout mỗi request tạo câu hỏi
const EXPLAIN_TIMEOUT_MS = 15000;  // timeout request giải thích nhỏ
const BATCH_SIZE = 5;              // số câu mỗi gói khi bắn song song
const BATCH_STAGGER_MS = 400;      // giãn cách giữa các gói để không dồn request cùng lúc
const MAX_MODEL_CHAIN = 5;         // tối đa số model Flash thử lần lượt
const MODELS_TTL_MS = 7 * 24 * 3600 * 1000; // hạn dùng của danh sách model đã lưu
const OPTION_KEYS = ["A", "B", "C", "D"];

const SAMPLE_TEXT =
  "Quang hợp là quá trình mà thực vật, tảo và một số vi khuẩn sử dụng năng lượng ánh sáng để tổng hợp chất hữu cơ từ khí cacbonic và nước. " +
  "Quá trình này diễn ra chủ yếu trong lục lạp, nơi chứa sắc tố diệp lục có khả năng hấp thụ ánh sáng đỏ và xanh tím. " +
  "Phương trình tổng quát của quang hợp là 6CO₂ + 6H₂O → C₆H₁₂O₆ + 6O₂. " +
  "Quang hợp gồm hai giai đoạn chính. " +
  "Pha sáng diễn ra ở màng tilacôit, nơi năng lượng ánh sáng được dùng để phân li nước, giải phóng oxy và tạo ra ATP cùng NADPH. " +
  "Pha tối, còn gọi là chu trình Calvin, diễn ra ở chất nền lục lạp, nơi ATP và NADPH được dùng để cố định cacbonic thành glucôzơ. " +
  "Oxy mà cây xanh thải ra khí quyển có nguồn gốc từ nước chứ không phải từ khí cacbonic. " +
  "Cường độ ánh sáng, nồng độ cacbonic và nhiệt độ là những yếu tố ảnh hưởng mạnh đến tốc độ quang hợp.";

/* ---------- DOM ---------- */
const $ = (id) => document.getElementById(id);
const el = {
  progress: $("progress"), progressBar: $("progressBar"),
  setup: $("setup"), quiz: $("quiz"), result: $("result"),
  sourceText: $("sourceText"), charCount: $("charCount"), sampleBtn: $("sampleBtn"),
  apiKey: $("apiKey"), toggleKey: $("toggleKey"), modeHint: $("modeHint"),
  countGroup: $("countGroup"), notice: $("notice"), generateBtn: $("generateBtn"),
  quizCounter: $("quizCounter"), quizScore: $("quizScore"),
  questionText: $("questionText"), options: $("options"),
  explain: $("explain"), explainTitle: $("explainTitle"), explainText: $("explainText"), explainBtn: $("explainBtn"),
  quitBtn: $("quitBtn"), nextBtn: $("nextBtn"),
  resultScore: $("resultScore"), resultLabel: $("resultLabel"), resultBar: $("resultBar"),
  statCorrect: $("statCorrect"), statWrong: $("statWrong"), statPercent: $("statPercent"),
  reviewWrap: $("reviewWrap"), reviewList: $("reviewList"),
  backBtn: $("backBtn"), retryBtn: $("retryBtn"),
  toast: $("toast"), historyBtn: $("historyBtn"), history: $("history"), historyList: $("historyList"),
  noticeText: $("noticeText"), noticeAction: $("noticeAction"),
  mode: $("mode"), modeInfo: $("modeInfo"), modeStandard: $("modeStandard"), modeGame: $("modeGame"), modeBack: $("modeBack"),
  game: $("game"), hearts: $("hearts"), combo: $("combo"), gameScore: $("gameScore"),
  timerBar: $("timerBar"), gameCounter: $("gameCounter"), gameTime: $("gameTime"),
  gameQuestion: $("gameQuestion"), gameOptions: $("gameOptions"),
  gameFeedback: $("gameFeedback"), gameFeedbackTitle: $("gameFeedbackTitle"), gameFeedbackText: $("gameFeedbackText"),
  gameQuit: $("gameQuit"), popup: $("popup"), gameBlind: $("gameBlind"),
  gameResult: $("gameResult"), grScore: $("grScore"), grLabel: $("grLabel"), grCombo: $("grCombo"),
  grAccuracy: $("grAccuracy"), grMastered: $("grMastered"), grReviewWrap: $("grReviewWrap"),
  grReviewList: $("grReviewList"), grModeBtn: $("grModeBtn"), grRetryBtn: $("grRetryBtn"),
};

/* ---------- Trạng thái ---------- */
const state = {
  count: 10,
  questions: [],
  index: 0,
  correct: 0,
  answered: false,
  results: [], // { question, picked, isCorrect }
  modeNote: "",
  currentSetId: null,
};

/* ---------- Tiện ích ---------- */
function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function safeStorage(action, key, value) {
  try {
    if (action === "get") return localStorage.getItem(key);
    if (action === "set") localStorage.setItem(key, value);
    if (action === "remove") localStorage.removeItem(key);
  } catch (e) { /* localStorage có thể bị chặn */ }
  return null;
}

function countWords(text) {
  const m = text.trim().match(/\S+/g);
  return m ? m.length : 0;
}

function showNotice(message, isError, action) {
  el.noticeText.textContent = message;
  el.notice.classList.toggle("error", Boolean(isError));
  el.noticeAction.hidden = !(message && action);
  if (message && action) {
    el.noticeAction.textContent = action.label;
    el.noticeAction.onclick = action.onClick;
  } else {
    el.noticeAction.onclick = null;
  }
  el.notice.hidden = !message;
}

let toastTimer = null;
function toast(message, isError) {
  el.toast.textContent = message;
  el.toast.classList.toggle("error", Boolean(isError));
  el.toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.toast.hidden = true; }, isError ? 6000 : 2600);
}

function showView(name) {
  clearGameTimers(); // dừng đồng hồ/tiến trình game khi chuyển màn hình
  ["setup", "mode", "quiz", "result", "game", "gameResult"].forEach((v) => { el[v].hidden = v !== name; });
  el.progress.hidden = ["setup", "mode"].includes(name);
  window.scrollTo({ top: 0, behavior: "smooth" });
}

let loadingTimer = null;

function setLoading(isLoading) {
  const label = el.generateBtn.querySelector(".btn-label");
  clearInterval(loadingTimer);
  loadingTimer = null;

  el.generateBtn.disabled = isLoading;
  el.generateBtn.querySelector(".spinner").hidden = !isLoading;

  if (!isLoading) {
    label.textContent = "Tạo câu hỏi";
    return;
  }

  const startedAt = performance.now();
  const tick = () => {
    label.textContent = "Đang tạo đề... " + ((performance.now() - startedAt) / 1000).toFixed(1) + "s";
  };
  tick();
  loadingTimer = setInterval(tick, 100);
}

/* =========================================================
   1. KHU VỰC NHẬP LIỆU
   ========================================================= */
function updateModeHint() {
  const hasKey = el.apiKey.value.trim().length > 0;
  el.modeHint.textContent = hasKey
    ? "Chế độ AI: Gemini sẽ tạo câu hỏi kiểm tra hiểu bản chất. Key chỉ lưu trên trình duyệt này."
    : "Chế độ offline: tạo câu hỏi điền khuyết ngay trên máy của bạn.";
}

function initInputs() {
  // Xóa cache model của các phiên bản cũ (danh sách model Flash giờ lưu ở khóa riêng)
  ["hocnhanh_gemini_model", "hocnhanh_gemini_model_v2"].forEach((k) => safeStorage("remove", k));

  const savedKey = safeStorage("get", STORAGE_KEYS.apiKey);
  if (savedKey) el.apiKey.value = savedKey;
  updateModeHint();

  const savedCount = parseInt(safeStorage("get", STORAGE_KEYS.count), 10);
  if ([5, 10, 15].includes(savedCount)) state.count = savedCount;
  setCountUI(state.count);

  el.sampleBtn.addEventListener("click", () => {
    el.sourceText.value = SAMPLE_TEXT;
    el.charCount.textContent = countWords(SAMPLE_TEXT) + " từ";
    showNotice("");
    el.sourceText.focus();
  });

  el.sourceText.addEventListener("input", () => {
    el.charCount.textContent = countWords(el.sourceText.value) + " từ";
  });

  el.apiKey.addEventListener("input", () => {
    const value = el.apiKey.value.trim();
    if (value) safeStorage("set", STORAGE_KEYS.apiKey, value);
    else safeStorage("remove", STORAGE_KEYS.apiKey);
    safeStorage("remove", STORAGE_KEYS.models); // key mới có thể có danh sách model khác
    updateModeHint();
  });

  el.toggleKey.addEventListener("click", () => {
    const hidden = el.apiKey.type === "password";
    el.apiKey.type = hidden ? "text" : "password";
    el.toggleKey.textContent = hidden ? "Ẩn" : "Hiện";
  });

  el.countGroup.addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-count]");
    if (!btn) return;
    state.count = parseInt(btn.dataset.count, 10);
    safeStorage("set", STORAGE_KEYS.count, String(state.count));
    setCountUI(state.count);
  });

  el.generateBtn.addEventListener("click", () => handleGenerate());
}

function setCountUI(count) {
  el.countGroup.querySelectorAll("button").forEach((b) => {
    const active = parseInt(b.dataset.count, 10) === count;
    b.classList.toggle("active", active);
    b.setAttribute("aria-checked", String(active));
  });
}

/* =========================================================
   2. BỘ XỬ LÝ SINH CÂU HỎI
   ========================================================= */
const MIN_CHARS = 30;

class GeminiError extends Error {
  constructor(message, kind) {
    super(message);
    this.name = "GeminiError";
    this.kind = kind || ""; // "timeout" | "network" | "abort"
  }
}

async function handleGenerate(options) {
  const forceOffline = Boolean(options && options.forceOffline);
  const text = el.sourceText.value.trim();
  const apiKey = forceOffline ? "" : el.apiKey.value.trim();

  if (text.length < MIN_CHARS) {
    showNotice(
      "Nội dung quá ngắn (" + text.length + "/" + MIN_CHARS + " ký tự). Hãy dán đoạn kiến thức dài hơn hoặc bấm “Nạp văn bản mẫu”.",
      true
    );
    el.sourceText.focus();
    return;
  }

  cancelGeneration(); // hủy request cũ (nếu có) và bỏ qua kết quả muộn của chúng
  const myGen = generation;
  showNotice("");
  setLoading(true);

  try {
    let questions;
    let note = "";

    if (apiKey) {
      const result = await generateWithGemini(text, state.count, apiKey, (msg) => {
        if (myGen === generation) showNotice(msg, false); // trạng thái thử model dự phòng (không phải lỗi)
      });
      questions = result.questions;
      if (result.failures.length) {
        note = "Có " + result.failures.length + " gói câu hỏi bị lỗi (" +
          String(result.failures[0].message).slice(0, 160) + ") nên bạn có " + questions.length + "/" + state.count + " câu.";
      } else if (questions.length < state.count) {
        note = "Gemini chỉ trả về " + questions.length + "/" + state.count + " câu hợp lệ.";
      }
    } else {
      questions = generateOfflineQuestions(text, state.count);
      if (questions.length < state.count) {
        note = "Nội dung chỉ đủ để tạo " + questions.length + " câu hỏi (bạn chọn " + state.count + ").";
      }
    }

    if (myGen !== generation) return;
    if (!questions.length) {
      throw new Error("Không tạo được câu hỏi nào. Hãy thử nội dung dài hơn, gồm nhiều câu đầy đủ.");
    }
    showNotice("");
    openModeSelect(questions, null, note);
  } catch (err) {
    if (myGen !== generation) return;
    console.error(err);
    if (apiKey) {
      showNotice(err && err.message ? err.message : "Gọi Gemini thất bại vì lỗi không xác định.", true, {
        label: "Tạo bằng chế độ offline",
        onClick: () => handleGenerate({ forceOffline: true }),
      });
    } else {
      showNotice(err && err.message ? err.message : "Đã xảy ra lỗi không xác định. Vui lòng thử lại.", true);
    }
  } finally {
    if (myGen === generation) setLoading(false);
  }
}

/* ---------- 2a. Gemini ---------- */
const GEMINI_LEVELS = [
  "CẤP 1 – Bản chất và so sánh: hỏi về bản chất của một khái niệm, phân biệt hoặc so sánh các khái niệm với nhau",
  "CẤP 2 – Quan hệ nguyên nhân – hệ quả: hỏi vì sao, điều gì dẫn tới điều gì, điều gì xảy ra khi một yếu tố thay đổi",
  "CẤP 3 – Suy luận: đặt một bài toán nhỏ hoặc tình huống mới, buộc người học áp dụng công thức/quy tắc có trong văn bản để suy ra kết quả (nếu văn bản không có công thức thì dùng quy tắc hoặc nguyên lý chính)",
];

const GEMINI_SYSTEM_PROMPT = [
  "Bạn là giáo viên giỏi, chuyên thiết kế câu hỏi trắc nghiệm kiểm tra mức độ HIỂU BẢN CHẤT và KHẢ NĂNG SUY LUẬN của người học.",
  "Chỉ dựa vào kiến thức trong nội dung được cung cấp, không bịa thêm dữ kiện.",
  "",
  "QUY TẮC CẤM:",
  "- TUYỆT ĐỐI KHÔNG chép nguyên văn hoặc gần nguyên văn một câu trong tài liệu rồi đục lỗ để làm câu điền khuyết.",
  "- Mỗi câu hỏi phải được viết lại bằng lời mới, buộc người học phải hiểu chứ không thể đoán theo ngữ pháp hay nhận mặt chữ.",
  "",
  "BA CẤP ĐỘ CÂU HỎI:",
  GEMINI_LEVELS[0] + ".",
  GEMINI_LEVELS[1] + ".",
  GEMINI_LEVELS[2] + ".",
  "",
  "QUY TẮC VỀ BỐN ĐÁP ÁN A, B, C, D:",
  "- Cùng từ loại và cùng dạng cấu trúc (cùng là danh từ/cụm danh từ, hoặc cùng là mệnh đề, hoặc cùng là số kèm đơn vị).",
  "- Độ dài tương đương nhau (chênh nhau không quá khoảng 30%); không để đáp án đúng dài hoặc chi tiết hơn hẳn.",
  "- Cả bốn đều đúng ngữ pháp và nghe tự nhiên khi ghép vào câu hỏi.",
  "- Ba đáp án nhiễu phải hợp lý và dễ gây nhầm lẫn trong thực tế (hiểu lầm phổ biến, khái niệm gần giống, đảo ngược tinh vi); không dùng đáp án ngớ ngẩn.",
  "- Chỉ có một đáp án đúng; chỉ số đáp án đúng phân bố ngẫu nhiên.",
  "",
  "ĐỊNH DẠNG: chỉ trả về một mảng JSON hợp lệ, mỗi phần tử có đúng 3 trường {\"q\":\"câu hỏi ngắn gọn\",\"o\":[\"A\",\"B\",\"C\",\"D\"],\"a\":0} (a là chỉ số 0-3 của đáp án đúng).",
  "TUYỆT ĐỐI không sinh phần giải thích hay bất kỳ trường nào khác.",
  "Giữ nguyên ngôn ngữ của văn bản gốc và các ký hiệu toán học.",
].join("\n");

const GEMINI_SCHEMA = {
  type: "ARRAY",
  items: {
    type: "OBJECT",
    properties: {
      q: { type: "STRING" },
      o: { type: "ARRAY", items: { type: "STRING" } },
      a: { type: "INTEGER" },
    },
    required: ["q", "o", "a"],
  },
};

/* focus = trọng tâm riêng của gói (null khi chỉ có một gói: để AI kết hợp đa dạng) */
function buildGeminiBody(text, size, focus, withThinkingConfig) {
  const generationConfig = {
    responseMimeType: "application/json",
    responseSchema: GEMINI_SCHEMA,
    temperature: 0.4,
  };
  if (withThinkingConfig) generationConfig.thinkingConfig = { thinkingBudget: 0 };

  const focusLine = focus
    ? "\nTrong gói này CHỈ tạo câu hỏi thuộc: " + focus + ". Các gói khác đảm nhận cấp độ khác nên không được trùng nội dung."
    : "\nPhân bổ đều cả 3 cấp độ trong gói này (cấp 1, cấp 2, cấp 3), mỗi câu thuộc đúng một cấp.";

  return {
    systemInstruction: { parts: [{ text: GEMINI_SYSTEM_PROMPT }] },
    contents: [{
      role: "user",
      parts: [{
        text: "Tạo đúng " + size + " câu hỏi trắc nghiệm từ nội dung sau." + focusLine +
          "\n\nNỘI DUNG:\n\"\"\"\n" + text + "\n\"\"\"",
      }],
    }],
    generationConfig,
  };
}

/* ---------- Gọi generateContent chuẩn ---------- */
let generation = 0;                  // tăng mỗi lần tạo đề mới để bỏ qua kết quả của lượt cũ
const activeControllers = new Set(); // các request đang chạy, để hủy khi cần

const KEY_ERROR_PATTERN = /api key|api_key|unauthenticated|permission|credential|expired/;

function geminiErrorText(data) {
  return (data && data.error && data.error.message ? String(data.error.message) : "").toLowerCase();
}

async function postGemini(model, body, apiKey, timeoutMs) {
  const controller = new AbortController();
  activeControllers.add(controller);
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; controller.abort(); }, timeoutMs);

  try {
    const url = GEMINI_API_BASE + "/models/" + model + ":generateContent?key=" + encodeURIComponent(apiKey);
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const data = await response.json().catch(() => null);
    return { ok: response.ok, status: response.status, data };
  } catch (err) {
    if (timedOut) {
      throw new GeminiError(
        "Timeout sau " + (timeoutMs / 1000) + "s khi gọi model " + model + ". " +
        "Google chưa kịp phản hồi nên nhiều khả năng là mạng chậm hoặc nghẽn, chưa phải lỗi API Key.", "timeout"
      );
    }
    if (err && err.name === "AbortError") throw new GeminiError("Yêu cầu tới model " + model + " đã bị hủy.", "abort");
    throw new GeminiError(
      "Lỗi mạng khi gọi model " + model + ": không kết nối được tới Google (" +
      ((err && err.message) || "không rõ nguyên nhân") + "). Hãy kiểm tra Internet, VPN hoặc tường lửa.", "network"
    );
  } finally {
    clearTimeout(timer);
    activeControllers.delete(controller);
  }
}

/* Chuyển {q,o,a} thành câu hỏi chuẩn (xáo đáp án, giữ đúng answerIndex). Sai cấu trúc thì trả null */
function toQuestion(obj) {
  if (!obj || typeof obj !== "object") return null;
  const question = String(obj.q ?? obj.question ?? "").trim();
  const rawOptions = obj.o ?? obj.options;
  const answer = Number(obj.a ?? obj.answerIndex);
  if (!question || !Array.isArray(rawOptions)) return null;

  const options = rawOptions.map((o) => String(o).trim());
  if (options.length !== 4 || options.some((o) => !o) || new Set(options).size !== 4) return null;
  if (!Number.isInteger(answer) || answer < 0 || answer > 3) return null;

  const correctText = options[answer];
  const shuffled = shuffle(options);
  return { id: 0, question, options: shuffled, answerIndex: shuffled.indexOf(correctText), explanation: "" };
}

function parseQuestions(data, model) {
  const candidate = data && data.candidates && data.candidates[0];
  const parts = candidate && candidate.content && candidate.content.parts;
  if (!Array.isArray(parts) || !parts.length) {
    const reason = data && data.promptFeedback && data.promptFeedback.blockReason;
    throw new GeminiError(reason
      ? "Gemini từ chối xử lý nội dung này (" + reason + "). Hãy thử đoạn văn bản khác."
      : "Model " + model + " không trả về kết quả nào.");
  }

  const raw = parts.filter((p) => !p.thought).map((p) => p.text || "").join("").replace(/```json|```/g, "").trim();
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (e) {
    throw new GeminiError("Model " + model + " trả về dữ liệu không phải JSON hợp lệ.");
  }

  const list = Array.isArray(parsed) ? parsed : (parsed && Array.isArray(parsed.questions) ? parsed.questions : []);
  const questions = list.map(toQuestion).filter(Boolean);
  if (!questions.length) throw new GeminiError("Model " + model + " trả về câu hỏi sai định dạng.");
  return questions;
}

/* ---------- Chuỗi model Flash dự phòng ---------- */
const MODEL_EXCLUDE = /image|audio|tts|thinking|preview|exp|live|robotics|embed/;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let lastGoodModel = null; // { model, at }: model vừa phản hồi tốt, ưu tiên thử trước trong vài phút

/* Lọc model Flash hỗ trợ generateContent; bản chuẩn xếp trước bản lite, version cao xếp trước */
function parseFlashModels(models) {
  const versionOf = (name) => {
    const m = /gemini-(\d+(?:\.\d+)?)/.exec(name);
    return m ? m[1].split(".").map(Number) : [0];
  };
  const cmp = (a, b) => { // version giảm dần
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
      const d = (b[i] || 0) - (a[i] || 0);
      if (d !== 0) return d;
    }
    return 0;
  };
  const names = (models || [])
    .filter((m) => m && typeof m.name === "string" && Array.isArray(m.supportedGenerationMethods) &&
      m.supportedGenerationMethods.includes("generateContent"))
    .map((m) => m.name.replace(/^models\//, ""))
    .filter((n) => n.includes("flash") && !MODEL_EXCLUDE.test(n));

  const unique = Array.from(new Set(names));
  const full = unique.filter((n) => !n.includes("lite")).sort((a, b) => cmp(versionOf(a), versionOf(b)));
  const lite = unique.filter((n) => n.includes("lite")).sort((a, b) => cmp(versionOf(a), versionOf(b)));
  return full.concat(lite);
}

function readModelCache() {
  try {
    const cache = JSON.parse(safeStorage("get", STORAGE_KEYS.models) || "null");
    if (cache && Array.isArray(cache.list) && cache.list.length && Date.now() - cache.savedAt < MODELS_TTL_MS) return cache.list;
  } catch (e) { /* cache hỏng: bỏ qua */ }
  return null;
}

/* GET /models một lần rồi lưu localStorage. Không tra được thì dùng model mặc định */
async function getFlashModels(apiKey) {
  const cached = readModelCache();
  if (cached) return cached.slice(0, MAX_MODEL_CHAIN);

  const controller = new AbortController();
  activeControllers.add(controller);
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(GEMINI_API_BASE + "/models?pageSize=1000&key=" + encodeURIComponent(apiKey), { signal: controller.signal });
    const data = await response.json().catch(() => null);
    if (!response.ok) {
      if ([400, 401, 403].includes(response.status)) {
        throw new GeminiError(describeGeminiHttpError(response.status, data, "(danh sách model)"));
      }
      return [GEMINI_MODEL];
    }
    const list = parseFlashModels(data && data.models);
    if (!list.length) return [GEMINI_MODEL];
    safeStorage("set", STORAGE_KEYS.models, JSON.stringify({ list, savedAt: Date.now() }));
    return list.slice(0, MAX_MODEL_CHAIN);
  } catch (err) {
    if (err instanceof GeminiError) throw err;
    return [GEMINI_MODEL]; // lỗi mạng/timeout khi tra danh sách: để bước gọi chính báo nguyên nhân
  } finally {
    clearTimeout(timer);
    activeControllers.delete(controller);
  }
}

function noThinkingModels() {
  const raw = safeStorage("get", STORAGE_KEYS.noThinking);
  if (!raw) return [];
  try {
    const v = JSON.parse(raw);
    return Array.isArray(v) ? v : [String(v)];
  } catch (e) {
    return [raw]; // định dạng cũ: tên một model
  }
}

/* Gọi một model. Lỗi 400 do thinkingConfig thì gọi lại ngay không kèm trường đó và nhớ model đó */
async function requestModel(model, makeBody, apiKey, timeoutMs) {
  let useThinkingConfig = !noThinkingModels().includes(model);
  let dropped = false;
  for (let attempt = 0; attempt < 2; attempt++) {
    const result = await postGemini(model, makeBody(useThinkingConfig), apiKey, timeoutMs);
    if (result.ok) {
      if (dropped) safeStorage("set", STORAGE_KEYS.noThinking, JSON.stringify(noThinkingModels().concat(model)));
      return result;
    }
    if (result.status === 400 && useThinkingConfig && !KEY_ERROR_PATTERN.test(geminiErrorText(result.data))) {
      useThinkingConfig = false;
      dropped = true;
      continue;
    }
    return result;
  }
}

const OVERLOAD_STATUS = new Set([429, 500, 502, 503, 504, 404]); // chuyển model khác; lỗi khác (key sai, 400...) báo ngay

/* Thử lần lượt từng model Flash: 503/429/timeout thì chuyển model kế tiếp, không dừng chương trình */
async function callWithFallback(models, makeBody, apiKey, timeoutMs, onStatus) {
  let order = models;
  if (lastGoodModel && Date.now() - lastGoodModel.at < 120000 && models.includes(lastGoodModel.model)) {
    order = [lastGoodModel.model].concat(models.filter((m) => m !== lastGoodModel.model));
  }

  const failures = [];
  for (let i = 0; i < order.length; i++) {
    const model = order[i];
    let reason = "";
    try {
      const result = await requestModel(model, makeBody, apiKey, timeoutMs);
      if (result.ok) {
        lastGoodModel = { model, at: Date.now() };
        return { data: result.data, model };
      }
      if (!OVERLOAD_STATUS.has(result.status)) {
        throw new GeminiError(describeGeminiHttpError(result.status, result.data, model));
      }
      reason = result.status === 429 ? "vượt giới hạn lượt gọi (429)"
        : result.status === 404 ? "không khả dụng (404)" : "đang quá tải (" + result.status + ")";
      failures.push(model + " (" + result.status + ")");
    } catch (err) {
      if (err instanceof GeminiError && err.kind === "timeout") {
        reason = "không phản hồi kịp (timeout)";
        failures.push(model + " (timeout)");
      } else {
        throw err; // key sai, mất mạng, bị hủy...: đổi model cũng vô ích
      }
    }
    if (onStatus && i < order.length - 1) onStatus("Model " + model + " " + reason + ", đang thử model dự phòng " + order[i + 1] + "...");
  }

  throw new GeminiError(
    "Tất cả " + order.length + " model Flash đều không phản hồi: " + failures.join(", ") +
    ". Hãy thử lại sau ít phút hoặc dùng chế độ offline."
  );
}

/* Một gói câu hỏi */
async function generateBatch(text, size, focus, apiKey, models, onStatus) {
  const { data, model } = await callWithFallback(
    models, (withThinking) => buildGeminiBody(text, size, focus, withThinking), apiKey, GEMINI_TIMEOUT_MS, onStatus
  );
  return parseQuestions(data, model);
}

/* Chia count thành các gói 5 câu, bắn song song bằng Promise.all (gói thứ i xuất phát trễ i x 400ms) rồi gộp, loại câu trùng */
async function generateWithGemini(text, count, apiKey, onStatus) {
  if (navigator.onLine === false) {
    throw new GeminiError("Bạn đang ngoại tuyến. Hãy kiểm tra kết nối Internet rồi thử lại, hoặc dùng chế độ offline.", "network");
  }

  const gen = generation;
  const models = await getFlashModels(apiKey);
  const sizes = [];
  for (let left = count; left > 0; left -= BATCH_SIZE) sizes.push(Math.min(BATCH_SIZE, left));

  // Mỗi gói tự bắt lỗi: một gói hỏng không làm mất các gói còn lại
  const settled = await Promise.all(sizes.map(async (size, i) => {
    try {
      if (i > 0) await sleep(i * BATCH_STAGGER_MS);
      if (gen !== generation) throw new GeminiError("Yêu cầu đã bị hủy.", "abort");
      const questions = await generateBatch(text, size, sizes.length > 1 ? GEMINI_LEVELS[i % GEMINI_LEVELS.length] : null, apiKey, models, onStatus);
      return { ok: true, questions };
    } catch (error) {
      return { ok: false, error };
    }
  }));

  const questions = [];
  const failures = [];
  const seen = new Set();
  settled.forEach((r) => {
    if (!r.ok) { failures.push(r.error); return; }
    r.questions.forEach((q) => {
      const key = q.question.toLowerCase().replace(/\s+/g, " ");
      if (seen.has(key)) return;
      seen.add(key);
      questions.push(q);
    });
  });

  if (!questions.length) {
    throw failures[0] || new GeminiError("Gemini không trả về câu hỏi hợp lệ nào. Hãy bấm Tạo câu hỏi để thử lại.");
  }

  const result = questions.slice(0, count);
  result.forEach((q, i) => { q.id = i + 1; });
  return { questions: result, failures };
}

/* ---------- Giải thích theo yêu cầu (request nhỏ, có cache) ---------- */
const EXPLAIN_SYSTEM_PROMPT =
  "Bạn là giáo viên. Giải thích đúng trọng tâm, bằng MỘT câu ngắn (tối đa 20 từ), vì sao đáp án đúng là đúng. " +
  "Giữ nguyên ngôn ngữ của câu hỏi. Không nhắc lại câu hỏi, không dùng markdown.";

async function fetchExplanationFromGemini(q, apiKey) {
  const prompt = "Câu hỏi: " + q.question + "\n" +
    q.options.map((o, i) => OPTION_KEYS[i] + ". " + o).join("\n") + "\n" +
    "Đáp án đúng: " + OPTION_KEYS[q.answerIndex] + ". " + q.options[q.answerIndex] + "\nHãy giải thích.";

  const makeBody = (withThinking) => {
    const generationConfig = { maxOutputTokens: 100, temperature: 0.3 };
    if (withThinking) generationConfig.thinkingConfig = { thinkingBudget: 0 };
    return {
      systemInstruction: { parts: [{ text: EXPLAIN_SYSTEM_PROMPT }] },
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      generationConfig,
    };
  };

  const models = await getFlashModels(apiKey);
  const { data, model } = await callWithFallback(models, makeBody, apiKey, EXPLAIN_TIMEOUT_MS);
  const cand = data && data.candidates && data.candidates[0];
  const parts = cand && cand.content && cand.content.parts;
  const text = Array.isArray(parts) ? parts.filter((p) => !p.thought).map((p) => p.text || "").join("").trim() : "";
  if (!text) throw new GeminiError("Gemini trả về giải thích rỗng (model " + model + ").");
  return text;
}

function describeGeminiHttpError(status, data, model) {
  const apiMessage = data && data.error && data.error.message ? String(data.error.message) : "";
  const lower = apiMessage.toLowerCase();
  const head = "Lỗi HTTP " + status + " từ Google khi gọi model " + model;
  const detail = apiMessage ? " Chi tiết từ Google: " + apiMessage.slice(0, 240) : "";

  if (/location/.test(lower)) {
    return head + " (khu vực không được hỗ trợ): Gemini chưa hỗ trợ khu vực mạng hiện tại của bạn." + detail;
  }
  if ([400, 401, 403].includes(status) && KEY_ERROR_PATTERN.test(lower)) {
    return head + " (lỗi API Key): key không hợp lệ, đã hết hạn hoặc chưa được cấp quyền. Hãy kiểm tra lại key tại aistudio.google.com/apikey." + detail;
  }
  if (status === 401 || status === 403) {
    return head + " (lỗi quyền truy cập): Google từ chối key này." + detail;
  }
  if (/no longer available|deprecated/.test(lower) || status === 404) {
    return head + " (model không khả dụng): model này không còn được hỗ trợ với key của bạn." + detail;
  }
  if (status === 429) {
    return head + " (vượt giới hạn): key hết quota hoặc gửi quá nhiều yêu cầu, hãy chờ vài phút." + detail;
  }
  if (status >= 500) {
    return head + " (lỗi phía Google): máy chủ đang quá tải, hãy thử lại sau ít phút." + detail;
  }
  return head + "." + detail;
}

/* ---------- 2b. Offline: Trích xuất Tri thức & Suy luận ---------- */
const BLANK = "_____";
const SENTENCE_RE = /(?:[^.!?…\n]|[.!?…](?!\s|$))+[.!?…]*/g;

const STOP_WORDS = new Set((
  "và của là có các những một trong được cho với này đó khi để từ đến ra vào không như cũng nhưng thì mà hoặc nên bởi vì do theo trên dưới " +
  "về rất đã sẽ đang còn nơi chỉ hơn nhiều mọi mỗi ở bằng sau trước cùng chứ phải nếu thế nào gì sao tại qua lại khác đều cả thường gọi hay " +
  "mới ấy đây kia bị nhờ giữa ngoài vẫn luôn diễn dùng gồm nhất hết lên xuống ngay rồi sự việc " +
  "the a an and or of to in on for with is are was were be been that this these those it its as by at from which who can will not but if " +
  "then than also into their they there have has had such more most other when what how why where while about over under between"
).split(/\s+/));

const NON_TERM = /^(ví dụ|vd|chú ý|lưu ý|ghi chú|note|example|nhận xét|kết luận|đáp án|bài tập|câu hỏi|mục tiêu|hướng dẫn)\b/i;
const BAD_SUBJECT_START = /^(đây|đó|nó|điều|họ|chúng|ta|việc này|cái này)\b/i;
const BAD_SUBJECT_END = new Set(["cũng", "chính", "thường", "đều", "chỉ", "luôn", "vẫn", "sẽ", "đang", "đã", "không", "chưa", "còn", "mới", "rất", "đúng", "phải"]);

/* ----- Tiện ích văn bản ----- */
function words(s) { return String(s).trim().split(/\s+/).filter(Boolean); }
function stripEnd(s) { return String(s).replace(/[\s.,;:!?…]+$/u, "").trim(); }
function normKey(s) { return String(s).toLowerCase().replace(/[\s.,;:!?…"“”'’()]+/g, " ").trim(); }
function capFirst(s) { const c = Array.from(s); return c.length ? c[0].toUpperCase() + c.slice(1).join("") : s; }
function cleanLine(line) {
  return line.replace(/^\s*(?:[-–—•*·▪]\s+)+/u, "").replace(/^\(?\d{1,2}[.)]\s+/, "").trim();
}

/* Hạ chữ cái đầu, trừ chữ viết tắt (ATP), từ có số hoặc danh từ riêng xuất hiện viết hoa giữa câu */
function lowerFirst(s, ctx) {
  const first = words(s)[0] || "";
  if (/^\p{Lu}{2,}/u.test(first) || /\d/.test(first) || (ctx && ctx.proper.has(first))) return s;
  const c = Array.from(s);
  return c.length ? c[0].toLowerCase() + c.slice(1).join("") : s;
}

function cleanTerm(t) { return capFirst(stripEnd(t).replace(/^(?:một|các|những|mỗi|cái|việc)\s+/i, "")); }

function isTermLike(t) {
  const w = words(t);
  if (w.length < 1 || w.length > 7 || /[,;]/.test(t) || NON_TERM.test(t.trim())) return false;
  if (BAD_SUBJECT_START.test(t.trim()) || BAD_SUBJECT_END.has(w[w.length - 1].toLowerCase())) return false;
  return !w.some((x) => /^(là|có|được|để|khi|thì|mà|nên|vì|do|nếu|và)$/i.test(x));
}

/* Chọn n đáp án nhiễu từ các nhóm ứng viên (ưu tiên nhóm đầu), gần độ dài với đáp án đúng, không trùng, không lộ trong câu hỏi */
function pickDistractors(correct, pools, n, avoidText, targetWords) {
  const used = new Set([normKey(correct)]);
  const avoid = normKey(avoidText || "");
  const result = [];
  for (const pool of pools) {
    const ranked = pool
      .map((p) => ({ p, d: Math.abs(words(p).length - targetWords) + Math.random() * 0.6 }))
      .sort((a, b) => a.d - b.d);
    for (const { p } of ranked) {
      const key = normKey(p);
      if (!key || used.has(key) || (avoid && avoid.includes(key))) continue;
      used.add(key);
      result.push(p);
      if (result.length >= n) return result;
    }
  }
  return result;
}

/* ----- Phân tích văn bản ----- */
function nounChunks(sentence) {
  // Cụm danh từ = các tiếng liền nhau nằm giữa từ chức năng/dấu câu/số. Luôn lấy trọn cụm, không bao giờ cắt đôi từ ghép
  const tokens = [];
  const re = /[\p{L}\p{N}\p{M}]+/gu;
  let m;
  while ((m = re.exec(sentence)) !== null) tokens.push({ text: m[0], start: m.index, end: m.index + m[0].length });

  const chunks = [];
  let cur = [];
  const flush = () => {
    if (cur.length >= 2 && cur.length <= 4) {
      const start = cur[0].start;
      const end = cur[cur.length - 1].end;
      chunks.push({ text: sentence.slice(start, end), start, end, n: cur.length });
    }
    cur = [];
  };
  tokens.forEach((t) => {
    if (STOP_WORDS.has(t.text.toLowerCase()) || /\d/.test(t.text)) { flush(); return; }
    if (cur.length && !/^\s+$/.test(sentence.slice(cur[cur.length - 1].end, t.start))) flush();
    cur.push(t);
  });
  flush();
  return chunks;
}

function analyzeText(text) {
  const lines = text.normalize("NFC").split(/\r?\n/).map(cleanLine).filter(Boolean);
  const ctx = { sentences: [], headings: [], proper: new Set(), concepts: [], defs: new Map(), chunks: [], clauses: [], chunkFreq: new Map() };

  lines.forEach((line) => {
    const isHeading = words(line).length <= 7 && !/[.!?…]$/.test(line) && /^\p{Lu}/u.test(line) &&
      !/:\s*\S/.test(line) && !/\s(là|=|→)\s/.test(line);
    if (isHeading) {
      const h = stripEnd(line.replace(/:$/, ""));
      if (h && !NON_TERM.test(h)) ctx.headings.push(h);
      return;
    }
    (line.match(SENTENCE_RE) || []).map((x) => x.trim()).forEach((sn) => {
      const wc = words(sn).length;
      if (wc >= 4 && wc <= 60) ctx.sentences.push({ text: sn, index: ctx.sentences.length });
    });
  });

  ctx.sentences.forEach((s) => {
    // danh từ riêng: từ viết hoa đứng giữa câu
    words(s.text).slice(1).forEach((w) => {
      const clean = w.replace(/[^\p{L}\p{N}]/gu, "");
      if (/^\p{Lu}\p{Ll}/u.test(clean)) ctx.proper.add(clean);
    });
    nounChunks(s.text).forEach((c) => {
      ctx.chunks.push({ ...c, sentenceIndex: s.index });
      const k = normKey(c.text);
      ctx.chunkFreq.set(k, (ctx.chunkFreq.get(k) || 0) + 1);
    });
    // mệnh đề đặc điểm (làm đáp án nhiễu cho câu hỏi Nhân - Quả)
    stripEnd(s.text).split(/,\s+|\s*;\s*|\s+(?:nơi|để)\s+/).forEach((seg) => {
      const w = words(seg).length;
      if (w >= 3 && w <= 16 && !/^(và|nhưng|còn|hoặc|tuy|mà)\s/i.test(seg)) ctx.clauses.push({ text: seg.trim(), sentenceIndex: s.index });
    });
    const def = extractDefinition(s.text);
    if (def) ctx.defs.set(s.index, def);
  });

  const concepts = new Map();
  ctx.defs.forEach((d) => concepts.set(normKey(d.term), d.term));
  ctx.headings.forEach((h) => concepts.set(normKey(h), cleanTerm(h)));
  ctx.concepts = Array.from(concepts.values());
  return ctx;
}

/* ----- Bộ trích xuất Định nghĩa: ":", "là", "gồm", "bằng" ----- */
const FORMULA_EXPR = "(?:[\\p{L}\\p{N}_()²³]+)(?:(?:\\s*[+×÷*\\/−]\\s*|\\s-\\s)[\\p{L}\\p{N}_()²³]+)*";
const FORMULA_RE = new RegExp("(?<![\\p{L}\\p{N}_(])(" + FORMULA_EXPR + ")\\s*(=|→|->|⇌)\\s*(" + FORMULA_EXPR + ")", "u");

function extractDefinition(sentence) {
  const s = stripEnd(sentence);
  let m = /^([^:]{2,70}?)\s*:\s*(\S.{10,})$/.exec(s);
  let found = null;
  if (m && isTermLike(m[1]) && words(m[2]).length >= 4) found = { term: m[1], desc: m[2], verb: "định nghĩa là" };
  if (!found && (m = /^(.{2,70}?)\s+là\s+(\S.*)$/.exec(s)) && isTermLike(m[1]) && words(m[2]).length >= 4) {
    found = { term: m[1], desc: m[2], verb: "định nghĩa là" };
  }
  if (!found && (m = /^(.{2,70}?)\s+(gồm|bao gồm|bằng)\s+(\S.*)$/.exec(s)) && isTermLike(m[1]) && words(m[3]).length >= 2 &&
      (m[2] !== "bằng" || /^(tổng|hiệu|tích|thương|số|nửa|một nửa|gấp|bình phương|căn|\d)/i.test(m[3]))) {
    found = { term: m[1], desc: m[2] + " " + m[3], verb: "mô tả là" };
  }
  if (!found || words(found.desc).length > 35 || FORMULA_RE.test(found.desc)) return null;
  return { term: cleanTerm(found.term), desc: found.desc.trim(), verb: found.verb };
}

function buildDefinitionCandidate(s, ctx) {
  const def = ctx.defs.get(s.index);
  if (!def) return null;
  const others = ctx.concepts.filter((c) => normKey(c) !== normKey(def.term));
  const foreign = ctx.chunks.filter((c) => c.sentenceIndex !== s.index);
  const frequent = foreign.filter((c) => (ctx.chunkFreq.get(normKey(c.text)) || 0) >= 2).map((c) => capFirst(c.text));
  const phrases = foreign.map((c) => capFirst(c.text));
  const distractors = pickDistractors(def.term, [others, frequent, phrases], 3, def.desc, words(def.term).length).map(capFirst);
  if (distractors.length < 3) return null;
  return {
    sentenceIndex: s.index,
    question: "Khái niệm nào sau đây được " + def.verb + ": “" + stripEnd(def.desc) + "”?",
    correct: def.term,
    distractors,
    explanation: "Đáp án đúng là “" + def.term + "”.\nCâu đầy đủ: " + s.text,
  };
}

/* ----- Bộ trích xuất Nhân - Quả: "vì", "do", "nên" ----- */
function extractCause(sentence) {
  const s = stripEnd(sentence);
  if (/\b(vì vậy|vì thế|do đó|do vậy|bởi vậy|vì sao|tại sao)\b/i.test(s)) return null;
  let m = /^(?:vì|do|bởi vì|nhờ)\s+(.+?)\s*,?\s+nên\s+(.+)$/i.exec(s);
  let cause, effect;
  if (m) { cause = m[1]; effect = m[2]; }
  else if ((m = /^(.+?)\s*,?\s+(?:vì|do|bởi vì|nhờ)\s+(.+)$/i.exec(s))) { effect = m[1]; cause = m[2]; }
  else if ((m = /^(.+?),\s+nên\s+(.+)$/i.exec(s))) { cause = m[1]; effect = m[2]; }
  else return null;

  if (words(cause).length > 14) cause = cause.split(/\s*,\s*/)[0];
  if (/^(được|bị|có thể|dễ|thường|sẽ|đã|phải|cần|không|rất|nên)\b/i.test(effect.trim())) return null; // thiếu chủ ngữ
  if (words(effect).length < 3 || words(cause).length < 3 || words(cause).length > 18) return null;
  return { effect: stripEnd(effect), cause: stripEnd(cause) };
}

function buildCauseCandidate(s, ctx) {
  const c = extractCause(s.text);
  if (!c) return null;
  const causeClauses = [];
  ctx.sentences.forEach((o) => {
    if (o.index === s.index) return;
    const oc = extractCause(o.text);
    if (oc) causeClauses.push(capFirst(oc.cause));
  });
  const clauses = ctx.clauses.filter((x) => x.sentenceIndex !== s.index).map((x) => capFirst(x.text));
  const target = words(c.cause).length;
  const distractors = pickDistractors(capFirst(c.cause), [causeClauses, clauses], 3, s.text, target);
  if (distractors.length < 3) return null;
  return {
    sentenceIndex: s.index,
    question: "Vì sao " + lowerFirst(c.effect, ctx) + "?",
    correct: capFirst(c.cause),
    distractors,
    explanation: "Đáp án đúng là “" + capFirst(c.cause) + "”.\nCâu đầy đủ: " + s.text,
  };
}

/* ----- Bộ đột biến Số liệu & Công thức ----- */
const SUPERSCRIPTS = "⁰¹²³⁴⁵⁶⁷⁸⁹";
const toSup = (n) => String(n).replace(/\d/g, (d) => SUPERSCRIPTS[d]);
const fromSup = (s) => Number(Array.from(s).map((ch) => SUPERSCRIPTS.indexOf(ch)).join(""));
const FLIP_OP = { "+": "−", "−": "+", "-": "+", "×": "÷", "÷": "×", "*": "/", "/": "*" };
const OP_RE = /[+−×÷*\/]|(?<=\s)-(?=\s)/g;

const NUMBER_PATTERNS = [
  ["sci", /(?<![\d.,])(?:\d+(?:[.,]\d+)?\s*[x×*]\s*)?10\s*(?:\^\s*[-−–+]?\s*\d+|[⁻⁺]?[⁰¹²³⁴⁵⁶⁷⁸⁹]+)/g],
  ["group", /(?<![\d.,])\d{1,3}(?:[ \u00A0\u202F]\d{3})+(?!\d)/g],
  ["group", /(?<![\d.,])\d{1,3}(?:\.\d{3}){2,}(?!\d)/g],
  ["signed", /(?<=^|[\s(])[+−-](?:\d+|[A-Za-z])(?![\p{L}\p{N}_])/gu],
  ["dec", /(?<![\p{L}\p{N}_.,^⁻−-])\d+[.,]\d+(?![\p{L}\p{N}_]|[.,]\d)/gu],
  ["int", /(?<![\p{L}\p{N}_.,^⁻−-])\d+(?![\p{L}\p{N}_]|[.,]\d)/gu],
];
const KIND_RANK = { sci: 0, group: 1, signed: 2, dec: 3, int: 4 };

function distinct(list, correct, n) {
  const out = [];
  list.forEach((x) => { if (x !== correct && !out.includes(x)) out.push(x); });
  return out.length >= n ? out.slice(0, n) : null;
}

function findFormula(sentence) {
  const m = FORMULA_RE.exec(sentence);
  if (!m || !/[+×÷*\/−]|\s-\s|→|->|⇌|[²³]|\^/.test(m[0])) return null;
  return { text: m[0], start: m.index, end: m.index + m[0].length, left: m[1], sep: m[2], right: m[3] };
}

/* Đảo dấu phép tính, đảo vế, hoán vị biến, đổi hệ số / số mũ */
function mutateFormula(f) {
  const text = f.text;
  const out = [];
  Array.from(text.matchAll(OP_RE)).forEach((o) => out.push(text.slice(0, o.index) + FLIP_OP[o[0]] + text.slice(o.index + 1)));
  out.push(f.right + " " + f.sep + " " + f.left);

  const parts = f.right.split(/(\s*[+×÷*\/−]\s*|\s-\s)/);
  if (parts.length >= 3 && !/[+×÷*\/−]|\s-\s/.test(f.left)) {
    [0, parts.length - 1].forEach((k) => {
      const np = parts.slice();
      np[k] = f.left;
      out.push(parts[k] + " " + f.sep + " " + np.join(""));
    });
  }
  const coef = /(^|[^\p{L}\p{N}_^])(\d+)(?=[\p{L}(])/u.exec(text);
  if (coef) out.push(text.replace(coef[0], coef[1] + Number(coef[2]) * 2));
  if (/²/.test(text)) out.push(text.replace("²", "³"));
  if (/³/.test(text)) out.push(text.replace("³", "²"));
  if (/[²³]/.test(text)) out.push(text.replace(/[²³]/, ""));
  const caret = /\^(\d+)/.exec(text);
  if (caret) out.push(text.replace(caret[0], "^" + (Number(caret[1]) + 1)));
  if (text.match(OP_RE) && text.match(OP_RE).length > 1) out.push(text.replace(OP_RE, (c) => FLIP_OP[c]));

  const normalized = out.map((x) => x.replace(/\s+/g, " "));
  return distinct(normalized, text.replace(/\s+/g, " "), 3);
}

/* Đổi bậc số (x10, :10, x100, :100), đổi số mũ, đảo dấu ký hiệu */
function mutateNumber(kind, text) {
  if (kind === "sci") {
    const m = /^(.*?)10\s*(?:\^\s*([-−–+]?)\s*(\d+)|([⁻⁺]?)([⁰¹²³⁴⁵⁶⁷⁸⁹]+))$/.exec(text);
    if (!m) return null;
    const caret = m[3] !== undefined;
    const negChar = m[2] && /[-−–]/.test(m[2]) ? m[2] : "-";
    const exp = caret ? Number(m[3]) * (/[-−–]/.test(m[2]) ? -1 : 1) : fromSup(m[5]) * (m[4] === "⁻" ? -1 : 1);
    const build = (e) => m[1] + "10" + (caret ? "^" + (e < 0 ? negChar : "") + Math.abs(e) : (e < 0 ? "⁻" : "") + toSup(Math.abs(e)));
    return distinct([exp + 1, exp - 1, exp + 2, -exp, exp - 2].map(build), text, 3);
  }
  if (kind === "group") {
    const sep = text.includes(".") ? "." : (text.match(/[ \u00A0\u202F]/) || [" "])[0];
    const n = Number(text.replace(/[ \u00A0\u202F.]/g, ""));
    const fmt = (v) => String(v).replace(/\B(?=(\d{3})+(?!\d))/g, sep);
    const c = [n * 10, n / 10, n * 100, n / 100, n * 1000, n / 1000].filter((v) => Number.isInteger(v) && v > 0 && v !== n);
    return distinct(c.map(fmt), text, 3);
  }
  if (kind === "signed") {
    const sign = text[0];
    const mag = text.slice(1);
    const flip = sign === "+" ? "−" : "+";
    const c = /\d/.test(mag)
      ? [flip + mag, sign + (Number(mag) + 1), sign + Number(mag) * 2, flip + (Number(mag) + 1)]
      : [flip + mag, sign + "2" + mag, sign + mag + "/2", flip + "2" + mag];
    return distinct(c, text, 3);
  }
  const dec = /[.,]/.exec(text);
  const v = Number(text.replace(",", "."));
  if (!isFinite(v) || v === 0) return null;
  const fmt = (x) => { const t = String(parseFloat(x.toPrecision(12))); return dec ? t.replace(".", dec[0]) : t; };
  let c = kind === "int" && v < 10 ? [v * 10, v * 100, v + 1, v - 1, v * 2] : [v * 10, v / 10, v * 100, v / 100, v * 2, v / 2];
  if (kind === "int") c = c.filter(Number.isInteger);
  return distinct(c.filter((x) => x > 0 && x !== v).map(fmt), text, 3);
}

function buildNumberCandidate(s) {
  const sentence = s.text;
  let target = null;
  let distractors = null;
  let label = "công thức";

  const formula = findFormula(sentence);
  if (formula) {
    distractors = mutateFormula(formula);
    if (distractors) target = formula;
  }

  if (!target) {
    const found = [];
    NUMBER_PATTERNS.forEach(([kind, re]) => {
      Array.from(sentence.matchAll(re)).forEach((m) => {
        const start = m.index;
        const end = start + m[0].length;
        if (kind === "int" && /^(1[5-9]\d\d|20\d\d)$/.test(m[0])) return; // bỏ qua năm
        if (found.some((f) => start < f.end && end > f.start)) return;
        found.push({ kind, text: m[0], start, end });
      });
    });
    found.sort((a, b) => KIND_RANK[a.kind] - KIND_RANK[b.kind] || a.start - b.start);
    for (const f of found) {
      const d = mutateNumber(f.kind, f.text);
      if (d) { target = f; distractors = d; label = f.kind === "signed" ? "ký hiệu" : "số liệu"; break; }
    }
  }
  if (!target) return null;

  return {
    sentenceIndex: s.index,
    question: "Chọn " + label + " đúng để điền vào chỗ trống:\n" + sentence.slice(0, target.start) + BLANK + sentence.slice(target.end),
    correct: target.text,
    distractors,
    explanation: "Đáp án đúng là “" + target.text + "”.\nCâu đầy đủ: " + sentence,
  };
}

/* ----- Dự phòng: ẩn trọn một cụm danh từ (2-4 tiếng liền nhau) ----- */
function buildFallbackCandidate(s, ctx) {
  const own = ctx.chunks.filter((c) => c.sentenceIndex === s.index);
  if (!own.length) return null;
  const scored = own.map((c) => ({
    c,
    score: (c.n === 3 ? 3 : c.n === 2 ? 2.5 : 2) + Math.min(ctx.chunkFreq.get(normKey(c.text)) || 1, 3) + Math.random(),
  })).sort((a, b) => b.score - a.score);

  for (const { c } of scored) {
    const same = ctx.chunks.filter((x) => x.sentenceIndex !== s.index && x.n === c.n).map((x) => x.text);
    const near = ctx.chunks.filter((x) => x.sentenceIndex !== s.index && x.n !== c.n).map((x) => x.text);
    const distractors = pickDistractors(c.text, [same, near], 3, s.text, c.n).map((d) => lowerFirst(d, ctx));
    if (distractors.length < 3) continue;
    const correct = lowerFirst(c.text, ctx);
    return {
      sentenceIndex: s.index,
      question: "Điền cụm từ thích hợp vào chỗ trống:\n" + s.text.slice(0, c.start) + BLANK + s.text.slice(c.end),
      correct,
      distractors,
      explanation: "Đáp án đúng là “" + correct + "”.\nCâu đầy đủ: " + s.text,
    };
  }
  return null;
}

/* ----- Điều phối ----- */
function generateOfflineQuestions(text, count) {
  const ctx = analyzeText(text);
  if (!ctx.sentences.length) {
    throw new Error("Không tìm thấy câu đủ dài để tạo câu hỏi. Hãy dán đoạn văn gồm các câu đầy đủ.");
  }

  const pools = [
    shuffle(ctx.sentences.map((s) => buildDefinitionCandidate(s, ctx)).filter(Boolean)),
    shuffle(ctx.sentences.map((s) => buildCauseCandidate(s, ctx)).filter(Boolean)),
    shuffle(ctx.sentences.map((s) => buildNumberCandidate(s)).filter(Boolean)),
  ];

  let chosen = [];
  if (pools.some((p) => p.length)) {
    // Có cấu trúc tri thức: lần lượt lấy Định nghĩa → Nhân - Quả → Số liệu, mỗi câu gốc chỉ dùng một lần
    const usedSentences = new Set();
    const cursors = [0, 0, 0];
    let progressed = true;
    while (chosen.length < count && progressed) {
      progressed = false;
      for (let t = 0; t < pools.length && chosen.length < count; t++) {
        while (cursors[t] < pools[t].length && usedSentences.has(pools[t][cursors[t]].sentenceIndex)) cursors[t]++;
        if (cursors[t] < pools[t].length) {
          const cand = pools[t][cursors[t]++];
          usedSentences.add(cand.sentenceIndex);
          chosen.push(cand);
          progressed = true;
        }
      }
    }
  } else {
    // Không có cấu trúc nào: mới dùng phương án dự phòng
    chosen = shuffle(ctx.sentences).map((s) => buildFallbackCandidate(s, ctx)).filter(Boolean).slice(0, count);
  }

  return chosen
    .sort((a, b) => a.sentenceIndex - b.sentenceIndex)
    .map((c, i) => {
      const options = shuffle([c.correct].concat(c.distractors));
      return { id: i + 1, question: c.question, options, answerIndex: options.indexOf(c.correct), explanation: c.explanation };
    });
}

/* =========================================================
   3. GIAO DIỆN LÀM BÀI (CHẾ ĐỘ LUYỆN TẬP)
   ========================================================= */
function startQuiz(questions) {
  state.questions = questions;
  state.index = 0;
  state.correct = 0;
  state.results = [];
  showView("quiz");
  renderQuestion();
}

function updateProgress(done) {
  const total = state.questions.length || 1;
  el.progressBar.style.width = Math.round((done / total) * 100) + "%";
}

function refreshQuizCounter() {
  const len = state.questions.length;
  el.quizCounter.textContent = "Câu " + (state.index + 1) + " / " + len;
  el.nextBtn.textContent = state.index === len - 1 ? "Xem kết quả" : "Câu tiếp theo";
  updateProgress(state.answered ? state.index + 1 : state.index);
}

function renderQuestion() {
  const q = state.questions[state.index];
  state.answered = false;

  el.quizScore.textContent = "Đúng " + state.correct;
  el.questionText.textContent = q.question;
  el.explain.hidden = true;
  el.explain.classList.remove("ok", "bad");
  el.nextBtn.disabled = true;
  refreshQuizCounter();

  el.options.textContent = "";
  q.options.forEach((optionText, i) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "option";
    btn.dataset.index = String(i);

    const key = document.createElement("span");
    key.className = "option-key";
    key.textContent = OPTION_KEYS[i];

    const label = document.createElement("span");
    label.className = "option-text";
    label.textContent = optionText;

    btn.append(key, label);
    btn.addEventListener("click", () => selectOption(i));
    el.options.appendChild(btn);
  });
}

function selectOption(picked) {
  if (state.answered) return;
  state.answered = true;

  const q = state.questions[state.index];
  const isCorrect = picked === q.answerIndex;
  if (isCorrect) state.correct++;
  state.results.push({ question: q, picked, isCorrect });

  el.options.querySelectorAll(".option").forEach((btn, i) => {
    btn.disabled = true;
    if (i === q.answerIndex) {
      btn.classList.add("correct");
      btn.querySelector(".option-key").textContent = "✓";
    } else if (i === picked) {
      btn.classList.add("wrong");
      btn.querySelector(".option-key").textContent = "✕";
    } else {
      btn.classList.add("dim");
    }
  });

  el.explain.classList.add(isCorrect ? "ok" : "bad");
  el.explainTitle.textContent = isCorrect
    ? "Chính xác"
    : "Chưa đúng. Đáp án đúng là " + OPTION_KEYS[q.answerIndex] + ".";
  el.explain.hidden = false;
  // Sai: tự lấy giải thích. Đúng: chỉ hiện nút "Xem giải thích"
  bindExplanation(q, el.explainText, el.explainBtn, () => state.questions[state.index] === q && !el.quiz.hidden, !isCorrect);

  el.quizScore.textContent = "Đúng " + state.correct;
  el.nextBtn.disabled = false;
  refreshQuizCounter();
  el.nextBtn.focus({ preventScroll: true });
}

function nextQuestion() {
  if (!state.answered) return;
  if (state.index < state.questions.length - 1) {
    state.index++;
    renderQuestion();
    window.scrollTo({ top: 0, behavior: "smooth" });
  } else {
    showResult();
  }
}

/* ---------- Bảng tổng kết ---------- */
function showResult() {
  const total = state.questions.length;
  const correct = state.correct;
  const wrong = total - correct;
  const percent = Math.round((correct / total) * 100);

  el.resultScore.textContent = correct + "/" + total;
  el.statCorrect.textContent = String(correct);
  el.statWrong.textContent = String(wrong);
  el.statPercent.textContent = percent + "%";

  let label = "Hãy đọc lại nội dung và thử lần nữa.";
  if (percent === 100) label = "Hoàn hảo. Bạn nắm chắc toàn bộ nội dung.";
  else if (percent >= 80) label = "Rất tốt. Chỉ còn vài điểm cần củng cố.";
  else if (percent >= 50) label = "Khá ổn. Hãy xem lại các câu sai bên dưới.";
  el.resultLabel.textContent = label;

  el.reviewList.textContent = "";
  const wrongItems = state.results.filter((r) => !r.isCorrect);
  el.reviewWrap.hidden = wrongItems.length === 0;
  wrongItems.forEach((r) => {
    const item = document.createElement("div");
    item.className = "review-item";

    const q = document.createElement("div");
    q.className = "q";
    q.textContent = r.question.question;

    const a = document.createElement("div");
    a.className = "a";
    a.textContent = "Đáp án đúng: " + r.question.options[r.question.answerIndex];

    const e = document.createElement("div");
    e.className = "e";
    bindExplanation(r.question, e, null, () => true, true);

    item.append(q, a, e);
    el.reviewList.appendChild(item);
  });

  showView("result");
  updateProgress(total);
  el.resultBar.style.width = "0%";
  requestAnimationFrame(() => requestAnimationFrame(() => { el.resultBar.style.width = percent + "%"; }));
}

/* ---------- Sự kiện điều hướng ---------- */
function initQuizEvents() {
  el.nextBtn.addEventListener("click", nextQuestion);

  el.quitBtn.addEventListener("click", () => {
    if (state.results.length === 0 || window.confirm("Thoát bài luyện tập hiện tại?")) {
      showView("mode");
    }
  });

  el.retryBtn.addEventListener("click", () => {
    startQuiz(shuffle(state.questions).map((q, i) => {
      // Xáo lại thứ tự câu hỏi và đáp án cho lần làm mới
      const correctText = q.options[q.answerIndex];
      const options = shuffle(q.options);
      return Object.assign({}, q, { id: i + 1, options, answerIndex: options.indexOf(correctText) });
    }));
  });

  el.backBtn.addEventListener("click", () => showView("mode"));

  // Phím tắt: 1-4 hoặc A-D để chọn đáp án, Enter để sang câu tiếp
  document.addEventListener("keydown", (e) => {
    if (el.quiz.hidden || e.ctrlKey || e.metaKey || e.altKey) return;
    const tag = e.target.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA") return;

    const keyMap = { "1": 0, "2": 1, "3": 2, "4": 3, a: 0, b: 1, c: 2, d: 3 };
    const k = e.key.toLowerCase();
    if (k in keyMap && !state.answered && keyMap[k] < state.questions[state.index].options.length) {
      selectOption(keyMap[k]);
    } else if (e.key === "Enter" && state.answered && tag !== "BUTTON") {
      nextQuestion();
    }
  });
}

/* =========================================================
   4. CHỌN CHẾ ĐỘ & MINI-GAME PHẢN XẠ
   ========================================================= */
const GAME = {
  seconds: 15,        // thời gian mỗi câu
  lives: 3,           // số mạng
  basePoints: 100,    // điểm cơ bản mỗi câu đúng
  speedBonus: 50,     // điểm thưởng tối đa khi trả lời nhanh
  correctDelay: 900,  // chuyển câu sau khi đúng (ms)
  wrongDelay: 2000,   // hiện đáp án đúng khi sai/hết giờ (ms)
};

const game = {
  queue: [], total: 0, current: null, locked: false,
  lives: 0, score: 0, combo: 1, maxCombo: 1,
  attempts: 0, correct: 0, mastered: 0,
  wrongMap: new Map(), // id -> câu từng làm sai (điểm mù)
  firstTry: new Map(), // id -> đúng/sai ở lần trả lời đầu tiên
  masteredIds: new Set(), // id các câu đã trả lời đúng
  deadline: 0, timerId: null, nextId: null,
};

function clearGameTimers() {
  clearInterval(game.timerId);
  clearTimeout(game.nextId);
  game.timerId = null;
  game.nextId = null;
}

function updateModeInfo() {
  const n = state.questions.length;
  el.modeInfo.textContent = "Có " + n + " câu hỏi sẵn sàng. " + (state.modeNote ? state.modeNote + " " : "") +
    "Bạn muốn luyện tập theo cách nào?";
}

function openModeSelect(questions, setId, note) {
  state.questions = questions;
  state.currentSetId = setId || null;
  state.modeNote = note || "";
  updateModeInfo();
  showView("mode");
}

/* Bản sao câu hỏi với thứ tự đáp án mới (tránh nhớ vị trí khi hỏi lại) */
function cloneShuffled(q) {
  const correctText = q.options[q.answerIndex];
  let options = shuffle(q.options);
  // Cố tránh trường hợp xáo ra đúng thứ tự cũ để người chơi không nhớ vị trí nút bấm
  for (let i = 0; i < 6 && options.every((o, idx) => o === q.options[idx]); i++) options = shuffle(q.options);
  return Object.assign({}, q, { options, answerIndex: options.indexOf(correctText) });
}

function restartAnimation(node, className) {
  node.classList.remove(className);
  void node.offsetWidth; // buộc trình duyệt tính lại để chạy lại animation
  node.classList.add(className);
}

function startGame() {
  game.queue = shuffle(state.questions).map(cloneShuffled);
  game.total = game.queue.length;
  game.current = null;
  game.locked = false;
  game.lives = GAME.lives;
  game.score = 0;
  game.combo = 1;
  game.maxCombo = 1;
  game.attempts = 0;
  game.correct = 0;
  game.mastered = 0;
  game.wrongMap = new Map();
  game.firstTry = new Map();
  game.masteredIds = new Set();

  showView("game");
  renderHearts();
  updateHud();
  updateGameProgress();
  nextGameQuestion();
}

function renderHearts() {
  el.hearts.textContent = "";
  for (let i = 0; i < GAME.lives; i++) {
    const heart = document.createElement("span");
    heart.className = "heart" + (i >= game.lives ? " lost" : "");
    heart.textContent = "❤️";
    el.hearts.appendChild(heart);
  }
}

function updateHud() {
  el.gameScore.textContent = String(game.score);
  el.combo.textContent = "Combo x" + game.combo;
  el.combo.classList.toggle("active", game.combo >= 2);
  el.combo.classList.toggle("hot", game.combo >= 4);
}

function updateGameProgress() {
  el.gameCounter.textContent = "Đã vượt qua " + game.mastered + " / " + game.total;
  el.progressBar.style.width = Math.round((game.mastered / (game.total || 1)) * 100) + "%";
}

function nextGameQuestion() {
  if (game.queue.length === 0) {
    endGame(true);
    return;
  }

  const q = game.queue.shift();
  game.current = q;
  game.locked = false;

  el.gameQuestion.textContent = q.question;
  el.gameFeedback.hidden = true;
  el.gameFeedback.classList.remove("ok", "bad");
  el.gameOptions.classList.remove("shake");
  el.gameBlind.hidden = !q.blind; // câu hỏi lại từ điểm mù

  el.gameOptions.textContent = "";
  q.options.forEach((optionText, i) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "option";

    const key = document.createElement("span");
    key.className = "option-key";
    key.textContent = OPTION_KEYS[i];

    const label = document.createElement("span");
    label.className = "option-text";
    label.textContent = optionText;

    btn.append(key, label);
    btn.addEventListener("click", () => answerGame(i));
    el.gameOptions.appendChild(btn);
  });

  startTimer();
}

function startTimer() {
  const totalMs = GAME.seconds * 1000;
  game.deadline = performance.now() + totalMs;
  el.timerBar.classList.remove("low");
  el.timerBar.style.width = "100%";
  el.gameTime.textContent = GAME.seconds + "s";

  clearInterval(game.timerId);
  game.timerId = setInterval(() => {
    const remaining = game.deadline - performance.now();
    if (remaining <= 0) {
      answerGame(-1); // hết giờ
      return;
    }
    el.timerBar.style.width = (remaining / totalMs) * 100 + "%";
    el.timerBar.classList.toggle("low", remaining <= 5000);
    el.gameTime.textContent = Math.ceil(remaining / 1000) + "s";
  }, 50);
}

/* picked = -1 nghĩa là hết giờ */
function answerGame(picked) {
  if (game.locked || !game.current) return;
  game.locked = true;
  clearInterval(game.timerId);

  const q = game.current;
  const remainingMs = Math.max(0, game.deadline - performance.now());
  const isCorrect = picked === q.answerIndex;
  game.attempts++;
  if (!game.firstTry.has(q.id)) game.firstTry.set(q.id, isCorrect); // chỉ tính lần trả lời đầu tiên

  el.gameOptions.querySelectorAll(".option").forEach((btn, i) => {
    btn.disabled = true;
    if (i === q.answerIndex) {
      btn.classList.add("correct");
      btn.querySelector(".option-key").textContent = "✓";
    } else if (i === picked) {
      btn.classList.add("wrong");
      btn.querySelector(".option-key").textContent = "✕";
    } else {
      btn.classList.add("dim");
    }
  });

  if (isCorrect) {
    const bonus = Math.round(GAME.speedBonus * (remainingMs / (GAME.seconds * 1000)));
    const points = (GAME.basePoints + bonus) * game.combo;
    game.score += points;
    game.correct++;
    game.mastered++;
    game.masteredIds.add(q.id);
    game.maxCombo = Math.max(game.maxCombo, game.combo);
    game.combo++;

    el.popup.textContent = "+" + points + (bonus >= 25 ? " ⚡" : "");
    restartAnimation(el.popup, "show");
    restartAnimation(el.gameOptions.children[q.answerIndex], "pop");
    updateHud();
    restartAnimation(el.combo, "pulse");
    updateGameProgress();

    game.nextId = setTimeout(nextGameQuestion, GAME.correctDelay);
    return;
  }

  // Sai hoặc hết giờ: trừ mạng, reset combo, đẩy câu xuống cuối hàng đợi để hỏi lại
  game.lives--;
  game.combo = 1;
  game.wrongMap.set(q.id, q);
  game.queue.push(Object.assign(cloneShuffled(q), { blind: true })); // đổi thứ tự A/B/C/D rồi đẩy xuống cuối hàng đợi

  restartAnimation(el.gameOptions, "shake");
  renderHearts();
  restartAnimation(el.hearts, "hit");
  updateHud();

  const correctLabel = OPTION_KEYS[q.answerIndex] + ". " + q.options[q.answerIndex];
  el.gameFeedback.classList.add("bad");
  el.gameFeedbackTitle.textContent = (picked === -1 ? "Hết giờ. " : "Chưa đúng. ") + "Đáp án đúng là " + correctLabel;
  bindExplanation(q, el.gameFeedbackText, null, () => game.current === q, false); // chỉ hiện nếu đã có sẵn, không gọi AI giữa game
  el.gameFeedback.hidden = false;

  game.nextId = setTimeout(() => {
    if (game.lives <= 0) endGame(false);
    else nextGameQuestion();
  }, GAME.wrongDelay);
}

function endGame(won) {
  clearGameTimers();
  const firstTotal = game.firstTry.size;
  const firstCorrect = Array.from(game.firstTry.values()).filter(Boolean).length;
  const accuracy = firstTotal ? Math.round((firstCorrect / firstTotal) * 100) : 0;

  el.grScore.textContent = game.score.toLocaleString("vi-VN");
  el.grLabel.textContent = won
    ? "Bạn đã trả lời đúng tất cả câu hỏi, kể cả các điểm mù."
    : "Hết mạng. Còn " + (game.total - game.mastered) + " câu chưa vượt qua, hãy ôn lại bên dưới.";
  el.grCombo.textContent = "x" + game.maxCombo;
  el.grAccuracy.textContent = accuracy + "%";
  el.grMastered.textContent = game.mastered + "/" + game.total;

  el.grReviewList.textContent = "";
  const wrongList = Array.from(game.wrongMap.values());
  el.grReviewWrap.hidden = wrongList.length === 0;
  wrongList.forEach((q) => {
    const item = document.createElement("div");
    item.className = "review-item";

    const cleared = game.masteredIds.has(q.id);
    const tag = document.createElement("div");
    tag.className = "tag " + (cleared ? "ok" : "bad");
    tag.textContent = cleared ? "Đã ôn đúng ở lượt hỏi lại" : "Chưa vượt qua";

    const qq = document.createElement("div");
    qq.className = "q";
    qq.textContent = q.question;

    const a = document.createElement("div");
    a.className = "a";
    a.textContent = "Đáp án đúng: " + q.options[q.answerIndex];

    const e = document.createElement("div");
    e.className = "e";

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "btn btn-ghost";
    btn.textContent = "Xem giải thích";
    bindExplanation(q, e, btn, () => true, false); // chỉ gọi AI khi bấm nút

    item.append(tag, qq, a, e, btn);
    el.grReviewList.appendChild(item);
  });

  showView("gameResult");
  el.progress.hidden = false;
  updateGameProgress();
}

function initGameEvents() {
  el.modeStandard.addEventListener("click", () => startQuiz(state.questions));
  el.modeGame.addEventListener("click", startGame);
  el.modeBack.addEventListener("click", () => showView("setup"));
  el.grModeBtn.addEventListener("click", () => showView("mode"));
  el.grRetryBtn.addEventListener("click", startGame);

  el.gameQuit.addEventListener("click", () => {
    if (game.attempts === 0 || window.confirm("Thoát game hiện tại?")) showView("mode");
  });

  // Phím tắt 1-4 hoặc A-D trong game
  document.addEventListener("keydown", (e) => {
    if (el.game.hidden || e.ctrlKey || e.metaKey || e.altKey) return;
    const keyMap = { "1": 0, "2": 1, "3": 2, "4": 3, a: 0, b: 1, c: 2, d: 3 };
    const k = e.key.toLowerCase();
    if (k in keyMap) answerGame(keyMap[k]);
  });
}

/* =========================================================
   5. XUẤT BỘ ĐỀ & LỊCH SỬ
   ========================================================= */
function buildExportText(questions) {
  const lines = [];
  const date = new Date().toLocaleDateString("vi-VN");
  lines.push("BỘ ĐỀ TRẮC NGHIỆM (" + questions.length + " câu)");
  lines.push("Ngày tạo: " + date);
  lines.push("");
  lines.push("PHẦN I. CÂU HỎI");
  lines.push("");
  questions.forEach((q, i) => {
    lines.push("Câu " + (i + 1) + ". " + q.question);
    q.options.forEach((opt, j) => lines.push(OPTION_KEYS[j] + ". " + opt));
    lines.push("");
  });
  lines.push("------------------------------");
  lines.push("PHẦN II. ĐÁP ÁN VÀ GIẢI THÍCH");
  lines.push("");
  questions.forEach((q, i) => {
    lines.push("Câu " + (i + 1) + ": " + OPTION_KEYS[q.answerIndex] + ". " + q.options[q.answerIndex]);
    const ex = getExplanation(q);
    if (ex) lines.push("Giải thích: " + ex);
    lines.push("");
  });
  return lines.join("\n").trim() + "\n";
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch (e) {
    // Dự phòng cho trình duyệt chặn Clipboard API (ví dụ mở file trực tiếp)
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    let ok = false;
    try { ok = document.execCommand("copy"); } catch (err) { ok = false; }
    document.body.removeChild(area);
    return ok;
  }
}

async function exportQuestions() {
  if (!state.questions.length) {
    toast("Chưa có bộ đề nào để xuất.", true);
    return;
  }
  const ok = await copyText(buildExportText(state.questions));
  if (ok) toast("Đã copy bộ đề. Hãy dán vào Word hoặc Zalo.");
  else toast("Không copy được. Hãy thử trình duyệt khác hoặc cấp quyền clipboard.", true);
}

/* ---------- Lịch sử (localStorage) ---------- */
const HISTORY_KEY = "hocnhanh_history";
const HISTORY_MAX = 20;

function isValidQuestion(q) {
  return q && typeof q.question === "string" && Array.isArray(q.options) && q.options.length === 4 &&
    Number.isInteger(q.answerIndex) && q.answerIndex >= 0 && q.answerIndex < 4 && typeof q.explanation === "string";
}

function loadHistory() {
  try {
    const list = JSON.parse(safeStorage("get", HISTORY_KEY) || "[]");
    if (!Array.isArray(list)) return [];
    return list.filter((s) => s && s.id && Array.isArray(s.questions) && s.questions.length && s.questions.every(isValidQuestion));
  } catch (e) {
    return [];
  }
}

function writeHistory(list) {
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(list));
    return true;
  } catch (e) {
    return false;
  }
}

function makeTitle(source, questions) {
  const firstLine = (source || "").split("\n").map((l) => l.trim()).find(Boolean) || questions[0].question;
  return firstLine.length > 50 ? firstLine.slice(0, 50).trim() + "…" : firstLine;
}

function saveCurrentSet() {
  if (!state.questions.length) {
    toast("Chưa có bộ đề nào để lưu.", true);
    return;
  }
  const source = el.sourceText.value.trim().slice(0, 20000);
  const old = loadHistory();
  const existing = state.currentSetId && old.find((s) => s.id === state.currentSetId);
  const id = existing ? existing.id : Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

  const entry = {
    id,
    title: existing ? existing.title : makeTitle(source, state.questions),
    savedAt: Date.now(),
    source,
    questions: state.questions,
  };
  const list = [entry].concat(old.filter((s) => s.id !== id)).slice(0, HISTORY_MAX);

  if (!writeHistory(list)) {
    toast("Không lưu được: bộ nhớ trình duyệt đã đầy hoặc đang bị chặn.", true);
    return;
  }
  state.currentSetId = id;
  renderHistory();
  toast(existing ? "Đã cập nhật bộ đề trong lịch sử." : "Đã lưu bộ đề vào lịch sử.");
}

function openSavedSet(id) {
  const set = loadHistory().find((s) => s.id === id);
  if (!set) {
    toast("Không tìm thấy bộ đề này.", true);
    renderHistory();
    return;
  }
  el.sourceText.value = set.source || "";
  el.charCount.textContent = countWords(el.sourceText.value) + " từ";
  cancelGeneration();
  setHistoryOpen(false);
  openModeSelect(set.questions, set.id, "");
}

function deleteSavedSet(id) {
  if (!window.confirm("Xóa bộ đề này khỏi lịch sử?")) return;
  const list = loadHistory().filter((s) => s.id !== id);
  if (!writeHistory(list)) toast("Không xóa được bộ đề.", true);
  if (state.currentSetId === id) state.currentSetId = null;
  renderHistory();
}

function setHistoryOpen(open) {
  el.history.hidden = !open;
  el.historyBtn.setAttribute("aria-expanded", String(open));
  if (open) renderHistory();
}

function renderHistory() {
  const list = loadHistory();
  el.historyBtn.textContent = "Lịch sử (" + list.length + ")";
  el.historyList.textContent = "";

  if (!list.length) {
    const empty = document.createElement("div");
    empty.className = "history-empty";
    empty.textContent = "Chưa có bộ đề nào. Tạo đề rồi bấm “Lưu bộ đề này”.";
    el.historyList.appendChild(empty);
    return;
  }

  list.forEach((set) => {
    const item = document.createElement("div");
    item.className = "history-item";

    const info = document.createElement("div");
    info.className = "history-info";
    const title = document.createElement("div");
    title.className = "history-title";
    title.textContent = set.title;
    const meta = document.createElement("div");
    meta.className = "history-meta";
    meta.textContent = set.questions.length + " câu · " +
      new Date(set.savedAt).toLocaleString("vi-VN", { dateStyle: "short", timeStyle: "short" });
    info.append(title, meta);

    const actions = document.createElement("div");
    actions.className = "history-actions";
    const openBtn = document.createElement("button");
    openBtn.type = "button";
    openBtn.className = "btn btn-ghost";
    openBtn.textContent = "Mở";
    openBtn.addEventListener("click", () => openSavedSet(set.id));
    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "btn btn-ghost btn-danger";
    delBtn.textContent = "Xóa";
    delBtn.addEventListener("click", () => deleteSavedSet(set.id));
    actions.append(openBtn, delBtn);

    item.append(info, actions);
    el.historyList.appendChild(item);
  });
}

function initToolsEvents() {
  document.querySelectorAll(".js-export").forEach((b) => b.addEventListener("click", exportQuestions));
  document.querySelectorAll(".js-save").forEach((b) => b.addEventListener("click", saveCurrentSet));
  el.historyBtn.addEventListener("click", () => setHistoryOpen(el.history.hidden));
  renderHistory();

  // Lưới an toàn: lỗi không lường trước vẫn hiện thông báo thay vì im lặng
  window.addEventListener("unhandledrejection", () => {
    setLoading(false);
    toast("Đã xảy ra lỗi không mong muốn. Vui lòng thử lại.", true);
  });
}

/* =========================================================
   6. GIẢI THÍCH THEO YÊU CẦU
   ========================================================= */
function cancelGeneration() {
  generation++;
  activeControllers.forEach((c) => c.abort());
  activeControllers.clear();
  setLoading(false);
}

/* ---------- Giải thích: cache + giới hạn 3 request song song ---------- */
const explainCache = new Map();
const explainPending = new Map();
const explainWaiters = [];
let explainActive = 0;

function explainKey(q) {
  return q.question + "||" + q.options[q.answerIndex];
}

function getExplanation(q) {
  return q.explanation || explainCache.get(explainKey(q)) || "";
}

function storeExplanation(q, text) {
  explainCache.set(explainKey(q), text);
  q.explanation = text;
  const original = state.questions.find((x) => x.question === q.question);
  if (original) original.explanation = text;
}

async function withExplainSlot(task) {
  if (explainActive >= 3) await new Promise((resolve) => explainWaiters.push(resolve));
  explainActive++;
  try {
    return await task();
  } finally {
    explainActive--;
    const next = explainWaiters.shift();
    if (next) next();
  }
}

/* Trả về { text } hoặc { error } */
async function loadExplanation(q) {
  const cached = getExplanation(q);
  if (cached) return { text: cached };

  const apiKey = el.apiKey.value.trim();
  if (!apiKey) {
    return { text: "Đáp án đúng là “" + q.options[q.answerIndex] + "”. Nhập Gemini API Key để xem giải thích do AI viết." };
  }

  const key = explainKey(q);
  if (!explainPending.has(key)) {
    const request = withExplainSlot(() => fetchExplanationFromGemini(q, apiKey));
    explainPending.set(key, request);
    request.then(() => explainPending.delete(key), () => explainPending.delete(key));
  }

  try {
    const text = await explainPending.get(key);
    storeExplanation(q, text);
    return { text };
  } catch (err) {
    return { error: "Chưa lấy được giải thích. " + (err && err.message ? err.message : "Lỗi không xác định.") };
  }
}

/* Gắn giải thích vào một khung: hiện ngay nếu đã có cache, tự tải nếu autoLoad, ngược lại hiện nút */
function bindExplanation(q, textEl, btnEl, isCurrent, autoLoad) {
  const cached = getExplanation(q);
  textEl.textContent = "";
  if (btnEl) btnEl.hidden = true;
  if (cached) {
    textEl.textContent = cached;
    return;
  }

  const load = async () => {
    if (btnEl) btnEl.hidden = true;
    textEl.textContent = "Đang lấy giải thích...";
    const result = await loadExplanation(q);
    if (!isCurrent()) return;
    if (result.text) {
      textEl.textContent = result.text;
    } else {
      textEl.textContent = result.error;
      if (btnEl) {
        btnEl.textContent = "Thử lại";
        btnEl.hidden = false;
      }
    }
  };

  if (btnEl) {
    btnEl.textContent = "Xem giải thích";
    btnEl.onclick = load;
  }
  if (autoLoad) load();
  else if (btnEl) btnEl.hidden = false;
}

/* ---------- Khởi động ---------- */
initInputs();
initQuizEvents();
initGameEvents();
initToolsEvents();