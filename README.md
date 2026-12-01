# Học nhanh

Web app học tập tối giản: dán một đoạn kiến thức, nhận ngay bộ câu hỏi trắc nghiệm để luyện tập hoặc chơi game phản xạ. Chạy **100% trên trình duyệt**, viết bằng HTML, CSS và Vanilla JavaScript, không cần backend, không cần build.

![HTML](https://img.shields.io/badge/HTML5-e34f26?logo=html5&logoColor=white)
![CSS](https://img.shields.io/badge/CSS3-1572b6?logo=css3&logoColor=white)
![JavaScript](https://img.shields.io/badge/Vanilla_JS-f7df1e?logo=javascript&logoColor=black)
![Zero Backend](https://img.shields.io/badge/Zero--Backend-5b5bd6)

## Tính năng chính

- **Hai nguồn sinh đề:** Gemini AI (khi có API key) hoặc bộ phân tích Offline (không cần key).
- **Hai chế độ học:** Luyện tập chuẩn (đúng/sai tức thì, giải thích) và Game Phản xạ (3 mạng, 15 giây/câu, Combo).
- **Xuất đề** dạng Markdown/Text để dán vào Word hoặc Zalo, **lưu lịch sử** bộ đề trên trình duyệt.
- Giao diện sáng, tối giản (phong cách Notion/Linear), responsive cho cả máy tính và điện thoại.

## Điểm nhấn kỹ thuật

### 1. Kiến trúc Hybrid: AI + Rule-based NLP Offline

```mermaid
flowchart LR
    A[Văn bản đầu vào] --> B{Có Gemini API key?}
    B -- Có --> C[Chia gói 5 câu<br/>Promise.all + stagger 400ms]
    C --> D[Multi-Model Fallback Chain]
    B -- Không --> E[Rule-based NLP Offline]
    D --> F[(Mảng câu hỏi chuẩn<br/>id, question, options, answerIndex)]
    E --> F
    F --> G[Luyện tập chuẩn]
    F --> H[Game Phản xạ]
```

Cả hai nhánh cùng trả về một schema câu hỏi thống nhất nên phần giao diện không phụ thuộc nguồn sinh đề.

**Chế độ AI:** mỗi request chia theo 3 cấp độ nhận thức: (1) bản chất và so sánh khái niệm, (2) quan hệ nguyên nhân – hệ quả, (3) bài toán/tình huống suy luận. System prompt cấm chép nguyên văn câu trong tài liệu và ép 4 đáp án cùng từ loại, độ dài tương đương. Output rút gọn `{"q","o","a"}`, không sinh `explanation` lúc tạo đề (giải thích được lấy theo yêu cầu bằng một request nhỏ và có cache) để giảm latency.

**Chế độ Offline** (thuần JS, không gọi mạng), phân tích cấu trúc câu thay vì đục lỗ ngẫu nhiên từng âm tiết:

| Bộ trích xuất | Nhận diện | Câu hỏi sinh ra |
|---|---|---|
| Định nghĩa | `:`, "là", "gồm", "bằng" | "Khái niệm nào sau đây được định nghĩa là: …?" (đáp án nhiễu là các khái niệm/đề mục khác trong bài) |
| Nhân – Quả | "vì", "do", "nhờ", "nên" | "Vì sao [A]?" (đáp án nhiễu là các mệnh đề từ câu khác) |
| Số liệu & Công thức | Regex cho số mũ, số nhóm hàng nghìn, ký hiệu (`+Z`), số thập phân, công thức, phương trình | Ẩn đúng giá trị và tạo 3 đáp án nhiễu cùng định dạng |
| Dự phòng | Chỉ khi văn bản không có cấu trúc nào ở trên | Ẩn trọn một cụm danh từ 2–4 tiếng, không cắt đôi từ ghép |

Ví dụ biến đổi (mutation) đáp án nhiễu:

- `10^-10` → `10^-9`, `10^-11`, `10^-8` (đổi số mũ)
- `10 000` → `100 000`, `1 000`, `100` (nhân/chia bậc 10, giữ cách nhóm số)
- `A = Z + N` → `A = Z − N`, `Z + N = A`, `Z = A + N` (đảo dấu, đảo vế, hoán vị biến)

Các câu được chọn xen kẽ giữa các loại (round-robin) và mỗi câu gốc chỉ dùng một lần.

### 2. BYOK và Multi-Model Fallback Chain

- **BYOK (Bring Your Own Key):** người dùng tự nhập Gemini API key, key chỉ nằm trong `localStorage` và được gửi thẳng từ trình duyệt tới Google.
- **Model discovery:** gọi `GET /v1beta/models` một lần, lọc model `flash` hỗ trợ `generateContent`, loại bản `image`, `audio`, `tts`, `thinking`, `preview`, `exp`, `live`; lưu danh sách vào `localStorage` (TTL 7 ngày).
- **Fallback chain:** thử lần lượt tối đa 5 model (bản chuẩn trước, `lite` sau, version cao trước).

| Tình huống | Hành vi |
|---|---|
| HTTP `503`, `429`, `500`, `502`, `504`, `404`, hoặc timeout | Tự chuyển sang model Flash kế tiếp, hiển thị trạng thái "đang thử model dự phòng" |
| HTTP `400`/`401`/`403` (key sai), mất mạng | Báo lỗi ngay, vì đổi model không giúp ích |
| Toàn bộ model thất bại | Báo lỗi đỏ kèm danh sách model và mã lỗi, cùng nút chuyển sang chế độ Offline |

- **Tối ưu tốc độ:** `thinkingBudget: 0` (tự gọi lại không kèm trường này nếu model trả `400`), `responseMimeType: "application/json"`, timeout 30 giây, ưu tiên model vừa phản hồi tốt trong 2 phút.
- **Giảm tải Free Tier:** chia 10/15 câu thành các gói 5 câu chạy song song bằng `Promise.all`, gói thứ *i* xuất phát trễ *i* × 400ms; một gói lỗi không làm mất các gói còn lại.

### 3. Adaptive Error Loop (Trị điểm mù)

Trong **Game Phản xạ**:

- 3 mạng ❤️, thanh đếm ngược 15 giây/câu.
- Điểm mỗi câu đúng = (100 + điểm thưởng tốc độ tối đa 50) × hệ số **Combo** (x1, x2, x3…). Sai hoặc hết giờ: mất 1 mạng, Combo về x1, hiện đáp án đúng 2 giây.
- Câu sai/hết giờ được đánh dấu **điểm mù**, **xáo lại thứ tự A/B/C/D** (tránh nhớ vị trí nút) rồi đẩy xuống cuối hàng đợi, lặp lại cho đến khi trả lời đúng hoặc hết mạng.
- Màn hình tổng kết: tổng điểm, Combo cao nhất, tỷ lệ đúng ngay lần đầu, danh sách điểm mù kèm nút "Xem giải thích" (chỉ gọi AI khi bấm).

### 4. Zero-Backend

- Toàn bộ logic chạy phía client: 3 file `index.html`, `style.css`, `app.js`, không dependency, không bước build.
- `localStorage` lưu: API key, số câu hỏi đã chọn, lịch sử tối đa 20 bộ đề (gồm văn bản gốc và bộ câu hỏi), danh sách model Flash.
- **Xuất đề** bằng một nút: Phần I là câu hỏi, Phần II là đáp án và giải thích (chỉ gồm các giải thích đã có), định dạng văn bản thuần để dán vào Word hoặc Zalo.
- Lỗi được xử lý thân thiện bằng tiếng Việt (key sai, mất mạng, timeout, văn bản quá ngắn dưới 30 ký tự).

## Bắt đầu nhanh

**Trải nghiệm trực tiếp:** [Mở ứng dụng Học nhanh tại đây](https://kimanh-jully.github.io/smart-quiz-arena/)

Hoặc tải mã nguồn về chạy trên máy cá nhân:

```bash
git clone https://github.com/kimanh-jully/smart-quiz-arena.git
cd smart-quiz-arena
# Cách 1: mở trực tiếp file index.html trong trình duyệt
# Cách 2: chạy static server
python3 -m http.server 8000   # rồi mở http://localhost:8000
```

1. Dán nội dung kiến thức, hoặc bấm **Nạp văn bản mẫu**.
2. (Tùy chọn) nhập Gemini API key lấy tại [Google AI Studio](https://aistudio.google.com/apikey) để dùng chế độ AI.
3. Chọn 5, 10 hoặc 15 câu, bấm **Tạo câu hỏi**, rồi chọn **Luyện tập chuẩn** hoặc **Game Phản xạ (Combo)**.

## Cấu trúc dự án

```text
.
├── index.html   # Markup: nhập liệu, làm bài, game, tổng kết, lịch sử
├── style.css    # Giao diện sáng, responsive, hiệu ứng game
└── app.js       # Sinh đề (Gemini + Offline), Fallback Chain, quiz, game, lịch sử, xuất đề
```

## Lưu ý

- **Bảo mật API key:** key lưu dạng văn bản thường trong `localStorage` và gửi qua query string `?key=` từ trình duyệt. Chỉ dùng trên thiết bị cá nhân, nên giới hạn (restrict) key trong Google AI Studio/Cloud Console và không dùng trên máy dùng chung.
- **Chế độ Offline** được tối ưu cho tiếng Việt. Văn bản ít cấu trúc (định nghĩa, nhân – quả, số liệu) có thể cho ít câu hơn số lượng chọn; với tiếng Anh, bộ này chỉ tạo được câu về số liệu và công thức.
- Nội dung do AI sinh ra cần được kiểm tra lại trước khi dùng cho mục đích giảng dạy chính thức.
- Dữ liệu `localStorage` gắn với từng trình duyệt và thiết bị, không đồng bộ giữa các máy.

## Giấy phép

Chưa chọn giấy phép. Hãy thêm file `LICENSE` phù hợp (ví dụ MIT) trước khi công khai.
