// Trợ lý AI chạy NGAY TRONG TRÌNH DUYỆT (WebLLM + WebGPU): miễn phí, không khóa, không máy chủ, câu hỏi không rời máy.
// news.js tra dữ liệu web liên quan tới câu hỏi (retrieveContext) rồi gọi window.AI.ask(); AI chỉ diễn đạt từ dữ liệu đó.
const WEBLLM_URL = "https://cdn.jsdelivr.net/npm/@mlc-ai/web-llm@0.2.89/+esm";
const MODELS = {
  light: { label: "Nhẹ: Qwen2.5 1,5B", f16: "Qwen2.5-1.5B-Instruct-q4f16_1-MLC", f32: "Qwen2.5-1.5B-Instruct-q4f32_1-MLC" },
  strong: { label: "Mạnh hơn: Qwen2.5 3B", f16: "Qwen2.5-3B-Instruct-q4f16_1-MLC", f32: "Qwen2.5-3B-Instruct-q4f32_1-MLC" },
};

const SYSTEM = `Bạn là trợ lý của web "Bản đồ loại trừ" (săn hành tinh giống Trái Đất, nhìn bầu trời từ Hà Nội).
Trả lời bằng tiếng Việt, ngắn gọn, dễ hiểu cho người không chuyên.
QUY TẮC BẮT BUỘC:
- CHỈ dùng thông tin trong phần DỮ LIỆU được cung cấp. Không bịa tên, số liệu, bài báo hay kết luận.
- Nếu DỮ LIỆU không đủ để trả lời, nói rõ "web chưa có dữ liệu về việc này" và gợi ý người dùng gõ "tìm thêm tin <tên>" để gửi yêu cầu quét.
- Giữ nguyên tên thiên thể (vd. HIP 74995, Kepler-452 b, TOI-700). Khi liệt kê, dùng gạch đầu dòng.
- Không phóng đại: "ứng viên", "bị bác", "chưa xác nhận" phải giữ đúng như dữ liệu.`;

const state = { engine: null, loading: false, model: null };

async function load(choice, onProgress) {
  if (state.engine || state.loading) return state.engine;
  if (!navigator.gpu) throw new Error("Trình duyệt không hỗ trợ WebGPU (cần Chrome hoặc Edge bản mới, máy có card đồ họa).");
  state.loading = true;
  try {
    const adapter = (await navigator.gpu.requestAdapter({ powerPreference: "high-performance" })) || (await navigator.gpu.requestAdapter());
    // navigator.gpu có nhưng không cấp adapter: Chrome tắt WebGPU cho card / driver này (hay gặp với Intel UHD driver cũ) hoặc tắt tăng tốc phần cứng
    if (!adapter) throw new Error("Chrome có WebGPU nhưng không cho dùng card đồ họa của máy này. Cách sửa: (1) bật Cài đặt → Hệ thống → \"Dùng tính năng tăng tốc đồ họa\" rồi mở lại Chrome; " +
      "(2) cập nhật driver card đồ họa (Intel/NVIDIA/AMD); (3) xem chrome://gpu, mục WebGPU; nếu ghi \"Disabled\" thì bật chrome://flags/#enable-unsafe-webgpu rồi khởi động lại Chrome.");
    const f16 = adapter.features.has("shader-f16");
    const m = MODELS[choice] || MODELS.light;
    const modelId = f16 ? m.f16 : m.f32;
    const webllm = await import(WEBLLM_URL);
    // Cache API mặc định hay lỗi "Cache.add() encountered a network error" khi Hugging Face chuyển hướng tệp sang CDN (xet):
    // dùng IndexedDB trước, lỗi thì thử OPFS rồi mới tới Cache API
    const errors = [];
    for (const backend of ["indexeddb", "opfs", "cache"]) {
      try {
        onProgress && onProgress(0, `Lưu đệm bằng ${backend}…`);
        state.engine = await webllm.CreateMLCEngine(modelId, {
          appConfig: { ...webllm.prebuiltAppConfig, cacheBackend: backend },
          initProgressCallback: (p) => onProgress && onProgress(p.progress ?? 0, `[${backend}] ${p.text || ""}`),
        });
        state.model = modelId; state.backend = backend;
        return state.engine;
      } catch (e) {
        if (/DEVICE_REMOVED|DEVICE_HUNG|requestDevice|device (was )?lost/i.test(e.message))  // lỗi card đồ họa, không phải lưu đệm: đổi backend vô ích
          throw new Error("Card đồ họa bị Windows ngắt (thường do driver cũ treo khi chạy mô hình). Tắt HẲN Chrome (menu ⋮ → Thoát, kiểm tra không còn chrome.exe chạy nền) rồi mở lại; " +
            "nếu lặp lại, cập nhật driver card đồ họa hoặc chọn mô hình Nhẹ. Chi tiết: " + e.message.split("\n")[0]);
        errors.push(`${backend}: ${e.message}`);
        if (!/cache|network|quota|storage|indexeddb|opfs|fetch/i.test(e.message)) break;  // lỗi không phải do lưu đệm / mạng: dừng
      }
    }
    throw new Error(errors.join(" | ") + " (thử: kiểm tra mạng có chặn huggingface.co / raw.githubusercontent.com, còn trống ≥ 2 GB ổ đĩa, tắt chế độ ẩn danh)");
  } finally {
    state.loading = false;
  }
}

// Mỗi lần chỉ một lệnh sinh chữ: hai lệnh chạy chồng trên cùng engine có thể làm hỏng / giải phóng nó
let queue = Promise.resolve();

/** Hỏi AI với dữ liệu tra sẵn; onToken nhận toàn bộ câu trả lời tới thời điểm đó (để vẽ dần). */
function ask(question, context, onToken) {
  const run = queue.then(() => askOnce(question, context, onToken).catch(async (e) => {
    // engine bị giải phóng (mất GPU, tab chạy nền lâu…): nạp lại từ bộ nhớ đệm (nhanh) rồi thử lại một lần
    if (!/disposed|device|lost|destroyed/i.test(e.message)) throw e;
    const choice = Object.keys(MODELS).find((k) => [MODELS[k].f16, MODELS[k].f32].includes(state.model)) || "light";
    state.engine = null;
    onToken && onToken("(AI bị ngắt, đang nạp lại mô hình từ bộ nhớ đệm…)");
    await load(choice);
    return askOnce(question, context, onToken);
  }));
  queue = run.catch(() => {});
  return run;
}

async function askOnce(question, context, onToken) {
  if (!state.engine) throw new Error("AI chưa bật.");
  const chunks = await state.engine.chat.completions.create({
    messages: [
      { role: "system", content: SYSTEM },
      { role: "user", content: `DỮ LIỆU (tra từ web, mới nhất):\n${context}\n\nCÂU HỎI: ${question}` },
    ],
    temperature: 0.2,
    max_tokens: 600,
    stream: true,
  });
  let reply = "";
  for await (const ch of chunks) {
    reply += ch.choices[0]?.delta?.content || "";
    onToken && onToken(reply);
  }
  return reply;
}

window.AI = {
  MODELS, load, ask,
  get ready() { return !!state.engine; },
  get loading() { return state.loading; },
  get model() { return state.model; },
  get backend() { return state.backend; },
  supported: !!navigator.gpu,
};
window.dispatchEvent(new Event("ai-module-ready"));
