import { useEffect, useState } from 'react';
import { AlertTriangle, Download, FileText, Loader2, ShieldCheck, Trash2, X } from 'lucide-react';
import { useAdmin } from '../lib/auth';
import { getSession } from '../lib/session';

export type LegalTab = 'privacy' | 'terms' | 'disclaimer';

type Props = {
  open: boolean;
  initialTab?: LegalTab;
  onClose: () => void;
};

export default function LegalModal({ open, initialTab = 'privacy', onClose }: Props) {
  const { user, isSuperAdmin, logout } = useAdmin();
  const [tab, setTab] = useState<LegalTab>(initialTab);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  useEffect(() => {
    setTab(initialTab);
    setMsg('');
  }, [initialTab, open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  async function handleExportData() {
    const token = getSession()?.token;
    if (!token || busy) return;
    setBusy(true);
    setMsg('');
    try {
      const r = await fetch('/api/me/export-data', { headers: { Authorization: token } });
      const d = await r.json();
      if (!r.ok) {
        setMsg(d.error || 'Không xuất được dữ liệu.');
        return;
      }
      const blob = new Blob([JSON.stringify(d, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `du-lieu-ca-nhan-dinhgiadat-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      setMsg('Đã tải xuống bản sao toàn bộ dữ liệu cá nhân của bạn (JSON).');
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteData() {
    const token = getSession()?.token;
    if (!token || busy) return;
    if (!window.confirm('Bạn có chắc chắn muốn xoá vĩnh viễn tài khoản và toàn bộ dữ liệu cá nhân khỏi Định Giá Đất? Thao tác này không thể hoàn tác.')) {
      return;
    }
    setBusy(true);
    setMsg('');
    try {
      const r = await fetch('/api/me/delete-data', { method: 'DELETE', headers: { Authorization: token } });
      const d = (await r.json()) as { ok?: boolean; message?: string; error?: string };
      if (!r.ok || !d.ok) {
        setMsg(d.error || 'Không xoá được tài khoản.');
        return;
      }
      setMsg(d.message || 'Đã xoá toàn bộ dữ liệu cá nhân.');
      logout();
      setTimeout(onClose, 1200);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-[1220] flex items-center justify-center p-3 sm:p-5 bg-black/75 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-label="Trung tâm Pháp lý & Bảo vệ dữ liệu cá nhân"
      onClick={onClose}
    >
      <div
        className="panel w-full max-w-3xl max-h-[88vh] flex flex-col overflow-hidden !border-gold-400/30 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="p-4 sm:p-5 border-b border-white/[0.08] flex items-center justify-between gap-3">
          <div>
            <div className="label-xs text-jade-400">Tuân thủ Pháp luật Việt Nam (cập nhật 2026)</div>
            <h2 className="font-display font-bold text-mist-50 mt-0.5" style={{ fontSize: 'var(--fs-heading)' }}>
              Trung tâm Pháp lý &amp; Bảo vệ Dữ liệu Cá nhân
            </h2>
          </div>
          <button type="button" onClick={onClose} className="btn btn-ghost !min-h-[34px] !p-1.5" aria-label="Đóng">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="px-4 sm:px-5 pt-3 pb-2 border-b border-white/[0.06] flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setTab('privacy')}
            className={`chip ${tab === 'privacy' ? 'chip-gold' : ''}`}
          >
            <ShieldCheck className="w-3.5 h-3.5" /> Bảo mật &amp; Dữ liệu cá nhân
          </button>
          <button
            type="button"
            onClick={() => setTab('terms')}
            className={`chip ${tab === 'terms' ? 'chip-gold' : ''}`}
          >
            <FileText className="w-3.5 h-3.5" /> Điều khoản sử dụng
          </button>
          <button
            type="button"
            onClick={() => setTab('disclaimer')}
            className={`chip ${tab === 'disclaimer' ? 'chip-gold' : ''}`}
          >
            <AlertTriangle className="w-3.5 h-3.5" /> Miễn trừ Giá &amp; Quy hoạch
          </button>
        </div>

        {/* Content */}
        <div className="p-4 sm:p-6 overflow-y-auto space-y-4 text-mist-200 leading-relaxed" style={{ fontSize: 'var(--fs-small)' }}>
          {tab === 'privacy' && (
            <>
              <div className="panel-flat p-3.5 border border-jade-400/25 text-xs text-mist-300">
                <b>Cơ sở pháp lý hiện hành:</b> Tuân thủ <b>Luật Bảo vệ dữ liệu cá nhân số 91/2025/QH15</b> (ban hành 26/06/2025, hiệu lực 01/01/2026) và <b>Nghị định số 356/2025/NĐ-CP</b> (hiệu lực 01/01/2026, thay thế Nghị định 13/2023/NĐ-CP).
              </div>

              <section className="space-y-1.5">
                <h3 className="font-display font-bold text-mist-50">1. Loại dữ liệu cá nhân thu thập (Tối thiểu hoá)</h3>
                <ul className="list-disc pl-5 space-y-1 text-mist-300">
                  <li><b>Khi đăng nhập Google (Gmail) hoặc Email:</b> Email, họ tên hiển thị và ảnh đại diện công khai từ Google OAuth để định danh tài khoản và cấp hạn mức tra cứu miễn phí (10 lượt/ngày).</li>
                  <li><b>Cookie thiết yếu &amp; chống lạm dụng:</b> Cookie phiên ẩn danh ký HMAC và mã băm một chiều (SHA-256) của địa chỉ IP theo ngày (không lưu IP thô) để đếm hạn mức miễn phí theo ngày VN và bảo vệ hệ thống khỏi bot.</li>
                  <li><b>Thống kê truy cập nội bộ (chỉ khi bạn chủ động đồng ý):</b> Mục đã xem, thiết bị, khu vực thành phố tổng quát nhằm cải thiện chất lượng dữ liệu.</li>
                  <li><b>KHÔNG thu thập dữ liệu nhạy cảm:</b> Chúng tôi không yêu cầu ảnh CCCD/CMND khi đăng ký (tuân thủ Luật 91/2025/QH15), không theo dõi định vị GPS cá nhân của người dùng (chỉ xử lý toạ độ thửa đất bạn tự nhập/bấm) và không lưu thông tin thẻ ngân hàng.</li>
                  <li><b>Dữ liệu khử nhận dạng:</b> Các chỉ số tổng hợp thị trường (Trung vị P50, P25–P75, Heatmap 34 tỉnh) là dữ liệu thống kê đã khử nhận dạng, không gắn với cá nhân cụ thể.</li>
                  <li><b>Độ tuổi tối thiểu:</b> Dịch vụ dành cho người dùng từ đủ <b>18 tuổi trở lên</b>. Sự im lặng hoặc tiếp tục duyệt web không mặc nhiên được coi là đồng ý xử lý dữ liệu phân tích.</li>
                </ul>
              </section>

              <section className="space-y-1.5">
                <h3 className="font-display font-bold text-mist-50">2. Hạ tầng lưu trữ &amp; Chuyển dữ liệu xuyên biên giới (Điều 20 Luật 91/2025/QH15)</h3>
                <p className="text-mist-300">
                  Nền tảng vận hành trên hạ tầng đám mây toàn cầu <b>Cloudflare Workers &amp; D1</b> (vùng APAC) và tích hợp xác thực <b>Google OAuth 2.0</b>. Việc đăng nhập và sử dụng dịch vụ có thể bao gồm quá trình truyền tải và lưu trữ dữ liệu mã hoá (TLS 1.3 / PBKDF2) trên máy chủ đặt ngoài lãnh thổ Việt Nam của các nhà cung cấp hạ tầng đạt chuẩn bảo mật quốc tế nêu trên. Chúng tôi <b>tuyệt đối không bán, không chia sẻ</b> dữ liệu cá nhân cho bên môi giới hay đơn vị quảng cáo thứ ba.
                </p>
              </section>

              <section className="space-y-1.5">
                <h3 className="font-display font-bold text-mist-50">3. Quyền của Chủ thể Dữ liệu (Điều 4 Luật 91/2025/QH15)</h3>
                <p className="text-mist-300">
                  Bạn có đầy đủ quyền: được biết, đồng ý hoặc rút lại sự đồng ý, xem/chỉnh sửa, yêu cầu trích xuất bản sao dữ liệu, yêu cầu xoá hoặc hạn chế xử lý dữ liệu cá nhân. Hệ thống cam kết tiếp nhận phản hồi trong <b>02 ngày làm việc</b> và cung cấp công cụ tự trích xuất / tự xoá tài khoản tức thì ngay bên dưới. Khi có sự cố an toàn dữ liệu (nếu xảy ra), chúng tôi tuân thủ nghĩa vụ thông báo trong vòng <b>72 giờ</b> theo quy định.
                </p>
              </section>

              {/* Công cụ tự thực thi quyền dữ liệu cá nhân */}
              <div className="panel-flat p-4 space-y-2.5 border border-gold-400/25">
                <div className="label-xs text-gold-400">Công cụ tự quản lý dữ liệu cá nhân của bạn</div>
                {user ? (
                  <>
                    <div className="text-xs text-mist-300">
                      Đang đăng nhập: <b className="text-mist-100">{user.email}</b>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button type="button" onClick={handleExportData} disabled={busy} className="btn btn-ghost !min-h-[36px] text-xs">
                        {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5 text-jade-400" />}
                        Tải xuống dữ liệu của tôi (JSON)
                      </button>
                      {!isSuperAdmin && (
                        <button type="button" onClick={handleDeleteData} disabled={busy} className="btn btn-ghost !min-h-[36px] text-xs text-clay-400">
                          <Trash2 className="w-3.5 h-3.5" /> Xoá vĩnh viễn tài khoản &amp; dữ liệu
                        </button>
                      )}
                    </div>
                    {msg && <div className="text-xs text-jade-400">{msg}</div>}
                  </>
                ) : (
                  <p className="text-xs text-mist-400">
                    Đăng nhập tài khoản để tự tải xuống bản sao dữ liệu cá nhân hoặc yêu cầu xoá tài khoản ngay lập tức. Mọi yêu cầu hỗ trợ riêng tư vui lòng gửi về email quản trị hệ thống.
                  </p>
                )}
              </div>
            </>
          )}

          {tab === 'terms' && (
            <>
              <section className="space-y-1.5">
                <h3 className="font-display font-bold text-mist-50">1. Phạm vi dịch vụ &amp; Trạng thái phi thương mại hiện tại</h3>
                <p className="text-mist-300">
                  <b>Định Giá Đất</b> là nền tảng công cụ tra cứu dữ liệu bảng giá đất công khai, thống kê giá thị trường và bản đồ quy hoạch tham khảo. Trong giai đoạn hiện tại, nền tảng <b>mở miễn phí có giới hạn lượt theo ngày</b> để phục vụ cộng đồng trải nghiệm — <b>chưa mở chức năng đặt mua, thu phí trực tuyến hay sàn giao dịch mua bán BĐS</b> (trước khi mở bán gói dịch vụ trả phí trong tương lai, chủ sở hữu sẽ thực hiện đầy đủ thủ tục thông báo theo Nghị định 52/2013/NĐ-CP, Nghị định 85/2021/NĐ-CP và Luật Thương mại điện tử số 122/2025/QH15).
                </p>
              </section>

              <section className="space-y-1.5">
                <h3 className="font-display font-bold text-mist-50">2. Hạn mức sử dụng miễn phí &amp; Chống lạm dụng</h3>
                <ul className="list-disc pl-5 space-y-1 text-mist-300">
                  <li>Mỗi tài khoản khách vãng lai hoặc thành viên miễn phí được cấp hạn mức tra cứu theo ngày (làm mới lúc <b>00:00 giờ Việt Nam</b>).</li>
                  <li>Nghiêm cấm sử dụng bot, trình thu thập tự động (scraper), tấn công dò quét API, hoặc cố tình lách giới hạn gây ảnh hưởng tới sự ổn định của hệ thống.</li>
                  <li>Các liên kết nguồn tin tham khảo và văn bản gốc đều dẫn trực tiếp về trang phát hành chính thức; người dùng tôn trọng bản quyền của các cơ quan báo chí và đơn vị phát hành dữ liệu gốc.</li>
                </ul>
              </section>

              <section className="space-y-1.5">
                <h3 className="font-display font-bold text-mist-50">3. Quyền sở hữu trí tuệ &amp; Thay đổi điều khoản</h3>
                <p className="text-mist-300">
                  Giao diện, thuật toán chuẩn hoá dữ liệu 34 tỉnh/thành mới, biểu đồ biên độ và cấu trúc trực quan hoá thuộc quyền quản lý của đội ngũ phát triển Định Giá Đất. Nghiêm cấm sao chép, phân phối thương mại hoặc dựng công cụ tương tự từ dữ liệu trích xuất của hệ thống; chúng tôi có quyền áp dụng rào cản kỹ thuật hoặc khoá tài khoản vi phạm. Khi có yêu cầu đính chính/gỡ bỏ sai sót (Notice &amp; Takedown), hệ thống tiếp nhận xử lý trong <b>24–72 giờ</b>.
                </p>
              </section>
            </>
          )}

          {tab === 'disclaimer' && (
            <>
              <div className="panel-flat p-4 border border-clay-400/35 bg-clay-400/[0.06] space-y-2">
                <div className="flex items-center gap-2 font-display font-bold text-clay-300">
                  <AlertTriangle className="w-4 h-4 shrink-0" /> Tuyên bố miễn trừ trách nhiệm bắt buộc
                </div>
                <p className="text-mist-200 text-xs leading-relaxed">
                  Thông tin bảng giá đất, trung vị giá thị trường ước tính, biểu đồ biến động và các phân tích trên <b>Định Giá Đất</b> được tổng hợp từ nguồn dữ liệu công khai và mô hình thống kê chỉ nhằm mục đích <b>tham khảo thông tin</b>. Kết quả hiển thị <b>không phải là Chứng thư thẩm định giá</b> theo <b>Luật Giá số 16/2023/QH15</b>, <b>không phải là kết quả tư vấn xác định giá đất</b> theo <b>Luật Đất đai số 31/2024/QH15</b> và <b>Nghị định 71/2024/NĐ-CP</b> (sửa đổi bởi NĐ 226/2025/NĐ-CP), và không có giá trị pháp lý thay thế cơ quan nhà nước hay tổ chức thẩm định giá được cấp phép trong các giao dịch vay vốn ngân hàng, kê khai thuế, bồi thường, chuyển nhượng hoặc giải quyết tranh chấp.
                </p>
              </div>

              <section className="space-y-1.5">
                <h3 className="font-display font-bold text-mist-50">1. Về giá thị trường rao bán vs giá chốt giao dịch</h3>
                <p className="text-mist-300">
                  Mọi chỉ số giá thị trường (Trung vị P50, P10, P25–P75, P90) được tính toán từ tin rao bán công khai tại thời điểm thu thập và đã cắt ngoại lai thống kê — <b>giá rao bán không đồng nhất với giá chốt giao dịch thực tế</b>. Các khu vực dưới 3 tin được gắn nhãn “chưa đủ mẫu / ít tin” để cảnh báo người dùng.
                </p>
              </section>

              <section className="space-y-1.5">
                <h3 className="font-display font-bold text-mist-50">2. Về bản đồ quy hoạch phủ trên Google Vệ tinh</h3>
                <p className="text-mist-300">
                  Các lớp ảnh bản đồ quy hoạch được kết nối từ nguồn công khai để hỗ trợ trực quan hoá vị trí tương đối. Ranh giới bản đồ số có thể tồn tại sai số hệ toạ độ (WGS84 ↔ VN-2000) hoặc độ trễ cập nhật so với đồ án điều chỉnh mới nhất. Trước khi đặt cọc hoặc giao dịch, người dùng <b>bắt buộc đối chiếu trích lục địa chính &amp; chứng chỉ quy hoạch chính thức</b> tại Văn phòng Đăng ký đất đai hoặc UBND địa phương.
                </p>
              </section>

              <section className="space-y-1.5">
                <h3 className="font-display font-bold text-mist-50">3. Về thông tin chủ sở hữu thửa đất</h3>
                <p className="text-mist-300">
                  Theo quy định bảo vệ dữ liệu cá nhân hiện hành, hệ thống <b>không lưu trữ và không công khai</b> họ tên, số điện thoại hay thông tin cá nhân của chủ sử dụng đất tại từng thửa. Người dùng tự chịu trách nhiệm đối với mọi quyết định đầu tư, mua bán của mình.
                </p>
              </section>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
