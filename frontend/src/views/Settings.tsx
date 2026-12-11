import { useEffect, useMemo, useState } from 'react';
import { Download, RefreshCw, Info, Database, MapPin, Layers, Radio } from 'lucide-react';
import { Panel, SectionTitle, Stat } from '../components/Panel';
import { useStore } from '../lib/store';
import { useAdmin } from '../lib/auth';
import { apiChangePassword } from '../lib/session';
import { loadAppConfig, type AppConfig } from '../lib/api';
import { fetchRadarStatus, triggerRadarRun, type RadarStatus } from '../lib/market';

export default function Settings() {
  const { listings, listingsTotal, landPrices, landPricesTotal, reload, loading, error } = useStore();
  const { admin } = useAdmin();
  const [pulling, setPulling] = useState(false);
  const [pwOld, setPwOld] = useState('');
  const [pwNew, setPwNew] = useState('');
  const [pwBusy, setPwBusy] = useState(false);
  const [pwMsg, setPwMsg] = useState('');
  const [pwOk, setPwOk] = useState(false);
  const [cfg, setCfg] = useState<AppConfig | null>(null);
  const [radar, setRadar] = useState<RadarStatus | null>(null);
  const [radarBusy, setRadarBusy] = useState(false);
  const [radarMsg, setRadarMsg] = useState('');

  useEffect(() => {
    loadAppConfig().then(setCfg).catch(() => setCfg({}));
    fetchRadarStatus().then(setRadar).catch(() => setRadar(null));
  }, []);

  async function runRadarNow() {
    if (!admin?.token || radarBusy) return;
    setRadarBusy(true);
    setRadarMsg('');
    try {
      const res = await triggerRadarRun(admin.token);
      setRadarMsg(res.ok ? (res.summary || 'Đã chạy Rada cập nhật xong.') : (res.error || 'Lỗi khi chạy Rada.'));
      await fetchRadarStatus().then(setRadar);
      await reload();
    } catch (e) {
      setRadarMsg(e instanceof Error ? e.message : 'Lỗi kết nối.');
    } finally {
      setRadarBusy(false);
    }
  }

  async function changePw(e: React.FormEvent) {
    e.preventDefault();
    if (pwBusy) return;
    setPwMsg('');
    setPwBusy(true);
    try {
      await apiChangePassword(pwOld, pwNew);
      setPwOk(true);
      setPwMsg('Đã đổi mật khẩu. Dùng mật khẩu mới cho lần đăng nhập sau.');
      setPwOld('');
      setPwNew('');
    } catch (e) {
      setPwOk(false);
      setPwMsg(e instanceof Error ? e.message : 'Không đổi được mật khẩu.');
    } finally {
      setPwBusy(false);
    }
  }

  const sources = useMemo(() => {
    const m = new Map<string, number>();
    listings.forEach((l) => m.set(l.source, (m.get(l.source) || 0) + 1));
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [listings]);

  const exportAll = () => {
    const blob = new Blob([JSON.stringify({ listings, land_prices: landPrices }, null, 1)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `dinh-gia-dat-export-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
  };

  return (
    <div className="space-y-4">
      <Panel>
        <SectionTitle kicker="Hệ thống" title="Dữ liệu & nguồn" right={<button className="btn" onClick={async () => { setPulling(true); await reload(); setPulling(false); }} disabled={loading || pulling}>{pulling ? <RefreshCw className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />} Nạp lại</button>} />
        <div className="grid gap-2 sm:grid-cols-4">
          <Stat label="Tin thị trường" value={(listingsTotal || listings.length).toLocaleString('vi-VN')} />
          <Stat label="Dòng bảng giá" value={(landPricesTotal || landPrices.length).toLocaleString('vi-VN')} />
          <Stat label="Nguồn tin" value={sources.length} />
          <Stat label="Tình trạng" value={error ? 'Lỗi kho' : loading ? 'Đang nạp' : 'Bình thường'} tone={error ? 'clay' : 'jade'} sub={error || undefined} />
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <button className="btn" onClick={exportAll}><Download className="w-4 h-4" /> Xuất JSON toàn bộ</button>
        </div>
      </Panel>

      <Panel>
        <SectionTitle
          kicker="Rada tự động hằng ngày · Cloudflare Cron + Antigravity"
          title="Dò giá đất & cập nhật biến động hằng ngày"
          right={
            <button type="button" className="btn btn-gold" onClick={runRadarNow} disabled={radarBusy}>
              <Radio className={`w-4 h-4 ${radarBusy ? 'animate-spin' : ''}`} />
              {radarBusy ? 'Đang quét Rada…' : 'Chạy Rada ngay'}
            </button>
          }
        />
        <div className="grid gap-2 sm:grid-cols-3 mb-3">
          <Stat label="Lịch chạy tự động" value="Hằng ngày" sub="09:00 sáng VN (Cron 0 2 * * *)" tone="gold" />
          <Stat label="Mốc lịch sử giá" value={radar?.snapshots_total ?? 0} sub={radar?.latest_snapshot_date ? `Mốc gần nhất: ${radar.latest_snapshot_date}` : 'Chưa có mốc'} tone="jade" />
          <Stat label="Số lần Rada đã chạy" value={radar?.runs?.length ?? 0} sub="Cloudflare Cron + Thủ công" />
        </div>
        {radarMsg && <div className="panel-flat p-3 mb-3 text-jade-400" style={{ fontSize: 'var(--fs-small)' }}>{radarMsg}</div>}
        {(radar?.runs?.length ?? 0) > 0 && (
          <div className="space-y-1.5">
            {radar!.runs.slice(0, 5).map((r) => (
              <div key={r.id} className="panel-flat px-3 py-2 flex flex-wrap items-center justify-between gap-2" style={{ fontSize: 'var(--fs-micro)' }}>
                <div>
                  <span className={`chip mr-2 ${r.status === 'ok' ? 'chip-jade' : 'chip-clay'}`}>{r.trigger_type}</span>
                  <span className="text-mist-200">{r.summary || r.status}</span>
                </div>
                <span className="num text-mist-400">{r.started_at?.slice(0, 16)}</span>
              </div>
            ))}
          </div>
        )}
      </Panel>

      <div className="grid gap-4 md:grid-cols-2">
        <Panel>
          <SectionTitle kicker="Nguồn" title="Tin đăng đang dùng" />
          <div className="space-y-1.5">
            {sources.map(([name, n]) => (
              <div key={name} className="flex justify-between items-center panel-flat px-3 py-2">
                <span className="text-mist-200" style={{ fontSize: 'var(--fs-small)' }}>{name}</span>
                <span className="num text-gold-400" style={{ fontSize: 'var(--fs-small)' }}>{n.toLocaleString('vi-VN')} tin</span>
              </div>
            ))}
            {sources.length === 0 && <div className="text-mist-400" style={{ fontSize: 'var(--fs-small)' }}>Chưa có nguồn nào.</div>}
          </div>
        </Panel>

        <Panel>
          <SectionTitle kicker="Cách hoạt động" title="Ba lớp dữ liệu" />
          <div className="space-y-2.5">
            <div className="flex gap-2.5"><MapPin className="w-4 h-4 text-gold-400 shrink-0 mt-0.5" /><div><div className="text-mist-100" style={{ fontSize: 'var(--fs-small)' }}>Toạ độ → địa chính</div><div className="text-mist-400" style={{ fontSize: 'var(--fs-micro)' }}>lat/lng · link Maps · VN-2000; đối chiếu 34 tỉnh mới và 63 tỉnh cũ.</div></div></div>
            <div className="flex gap-2.5"><Layers className="w-4 h-4 text-jade-400 shrink-0 mt-0.5" /><div><div className="text-mist-100" style={{ fontSize: 'var(--fs-small)' }}>Bảng giá đất công bố</div><div className="text-mist-400" style={{ fontSize: 'var(--fs-micro)' }}>Theo quyết định từng tỉnh, có số QĐ + ngày hiệu lực + nguồn. Nạp tay hoặc CSV.</div></div></div>
            <div className="flex gap-2.5"><Database className="w-4 h-4 text-gold-400 shrink-0 mt-0.5" /><div><div className="text-mist-100" style={{ fontSize: 'var(--fs-small)' }}>Giá rao bán thật</div><div className="text-mist-400" style={{ fontSize: 'var(--fs-micro)' }}>Thu thập từ trang rao bán, chuẩn hoá về đ/m², lọc ngoại lai rồi lấy trung vị + P25/P75.</div></div></div>
          </div>
        </Panel>
      </div>

      <Panel>
        <SectionTitle kicker="Cập nhật" title="Làm mới tin đăng thế nào" />
        <div className="text-mist-300" style={{ fontSize: 'var(--fs-small)' }}>
          Tin đăng do bộ thu thập đẩy lên (chạy trên máy/VPS của bạn, để không bị chặn IP). Một lệnh, chạy lại lúc nào cũng được:
          <pre className="panel-flat p-3 mt-2 overflow-x-auto" style={{ fontSize: 'var(--fs-micro)' }}>{`python3 collector/collect_mogi.py --out data/listings.json --pages 6
python3 collector/push.py --app https://dinhgia-m6q2.web.zaka.live \\
  --listings data/listings.json --email ${admin?.email ?? 'quantri@…'} --password <mật khẩu quản trị>`}</pre>
          Quyền ghi đã khoá ở phía máy chủ: chỉ tài khoản quản trị đẩy được dữ liệu, người lạ gọi thẳng API cũng bị chặn.
          Đặt lịch bằng cron (VPS) hoặc Task Scheduler (Windows) là có dữ liệu mới mỗi ngày. App chỉ đọc kho, không tự đi cào — để tránh IP máy chủ bị chặn.
        </div>
      </Panel>

      <Panel>
        <SectionTitle kicker="Tài khoản" title="Mật khẩu quản trị" right={<span className="chip chip-gold">{admin?.email}</span>} />
        <div className="text-mist-400 mb-3" style={{ fontSize: 'var(--fs-small)' }}>
          Mật khẩu cấp lúc triển khai nên đổi ngay. Đổi xong, nhớ cập nhật lại lệnh đẩy dữ liệu (bên dưới) vì bộ thu thập đăng nhập bằng chính tài khoản này.
        </div>
        <form onSubmit={changePw} className="grid gap-2 sm:grid-cols-3 items-end">
          <div>
            <div className="label-xs mb-1.5">Mật khẩu hiện tại</div>
            <input className="field w-full" type="password" autoComplete="current-password" value={pwOld} onChange={(e) => setPwOld(e.target.value)} required />
          </div>
          <div>
            <div className="label-xs mb-1.5">Mật khẩu mới</div>
            <input className="field w-full" type="password" autoComplete="new-password" value={pwNew} onChange={(e) => setPwNew(e.target.value)} placeholder="tối thiểu 8 ký tự" required />
          </div>
          <button className="btn btn-gold py-2 font-semibold" type="submit" disabled={pwBusy}>
            {pwBusy ? 'Đang lưu…' : 'Đổi mật khẩu'}
          </button>
        </form>
        {pwMsg && (
          <div className={`mt-2 chip ${pwOk ? 'chip-jade' : 'chip-clay'}`} style={{ fontSize: 'var(--fs-small)' }}>{pwMsg}</div>
        )}
      </Panel>

      <Panel>
        <SectionTitle kicker="Triển khai" title="Cấu hình nền (điền sau khi deploy)" right={<span className={`chip ${cfg && cfg.ai?.api_key ? 'chip-jade' : ''}`}>{cfg ? 'đã đọc file' : 'đang đọc'}</span>} />
        <div className="text-mist-400 mb-3" style={{ fontSize: 'var(--fs-small)' }}>
          File <code className="text-gold-400">/config/app-config.json</code> trên máy chủ của bạn. Sửa file là app ăn theo ngay, không cần build lại.
          Cấu hình riêng trong trình duyệt (tab AI Agent) luôn được ưu tiên hơn file này.
        </div>
        <div className="grid sm:grid-cols-2 gap-2" style={{ fontSize: 'var(--fs-small)' }}>
          {[
            ['PocketBase URL', cfg?.pocketbase_url, 'để trống = dùng cùng tên miền (/api)'],
            ['Email quản trị', cfg?.admin_email, 'dùng cho rule ghi dữ liệu'],
            ['AI provider', cfg?.ai?.provider, 'gemini / perplexity / openai / openrouter / custom'],
            ['AI model', cfg?.ai?.model, 'ví dụ gemini-2.5-flash, sonar-deep-research'],
            ['API key trong file', cfg?.ai?.api_key ? 'đã điền' : 'trống', 'khuyến nghị để trống — nhập trong tab Cài đặt'],
            ['Collector endpoint', cfg?.collector?.endpoint, 'VPS Việt Nam chạy bộ cào'],
          ].map(([k, v, hint]) => (
            <div key={String(k)} className="panel-flat px-3 py-2">
              <div className="label-xs">{k}</div>
              <div className={v ? 'text-mist-100' : 'text-mist-500'} style={{ fontSize: 'var(--fs-small)' }}>{v || 'trống'}</div>
              <div className="text-mist-500" style={{ fontSize: 'var(--fs-micro)' }}>{hint}</div>
            </div>
          ))}
        </div>
      </Panel>

      <Panel>
        <div className="flex gap-3 items-start">
          <Info className="w-5 h-5 text-gold-400 shrink-0 mt-0.5" />
          <div className="text-mist-300" style={{ fontSize: 'var(--fs-small)' }}>
            <div className="text-mist-100 font-semibold mb-1">Cần biết trước khi dùng để định giá</div>
            Giá công bố trong app chỉ đúng bằng đúng dòng dữ liệu bạn nạp vào (kèm số quyết định và ngày hiệu lực). Dòng nào còn nhãn
            <span className="chip chip-clay mx-1">MẪU</span> là dữ liệu minh hoạ, không dùng để tính tiền.
            Giá thị trường là giá <b className="text-mist-100">rao bán</b>, không phải giá chốt — thường cao hơn giá giao dịch thật 5–12%.
            Khi bảng giá đất công bố của tỉnh có quyết định mới, phải nạp lại thì app mới đúng.
          </div>
        </div>
      </Panel>
    </div>
  );
}
