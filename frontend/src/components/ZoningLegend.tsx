import { useState } from 'react';
import { BookOpen, ChevronDown, ChevronUp } from 'lucide-react';

const CODES: { code: string; label: string; color: string; group: string }[] = [
  { code: 'ODT', label: 'Đất ở đô thị', color: '#E86BA8', group: 'Đất ở' },
  { code: 'ONT', label: 'Đất ở nông thôn', color: '#F29CC4', group: 'Đất ở' },
  { code: 'CLN', label: 'Đất trồng cây lâu năm', color: '#E6A665', group: 'Nông nghiệp' },
  { code: 'LUC', label: 'Đất chuyên trồng lúa nước', color: '#F6E87B', group: 'Nông nghiệp' },
  { code: 'HNK', label: 'Đất trồng cây hằng năm khác', color: '#F7DC94', group: 'Nông nghiệp' },
  { code: 'NTS', label: 'Đất nuôi trồng thủy sản', color: '#99D8E6', group: 'Nông nghiệp' },
  { code: 'RSX', label: 'Đất rừng sản xuất', color: '#B8D982', group: 'Nông nghiệp' },
  { code: 'RPH', label: 'Đất rừng phòng hộ', color: '#8CC46B', group: 'Nông nghiệp' },
  { code: 'TMD', label: 'Đất thương mại, dịch vụ', color: '#E0706E', group: 'Phi NN' },
  { code: 'SKC', label: 'Đất sản xuất, kinh doanh', color: '#C97AB8', group: 'Phi NN' },
  { code: 'SKK', label: 'Đất khu công nghiệp', color: '#B469A6', group: 'Phi NN' },
  { code: 'DGT', label: 'Đất giao thông', color: '#F0B654', group: 'Hạ tầng' },
  { code: 'MNC', label: 'Đất có mặt nước chuyên dùng', color: '#7AC2EA', group: 'Hạ tầng' },
  { code: 'DGD', label: 'Đất giáo dục / đào tạo', color: '#EE8C73', group: 'Công cộng' },
];

export default function ZoningLegend({ defaultOpen = false }: { defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="panel-flat p-2.5">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full flex items-center gap-2 text-left"
        aria-expanded={open}
      >
        <BookOpen className="w-3.5 h-3.5 text-gold-400 shrink-0" aria-hidden />
        <span className="label-xs flex-1">Chú giải ký hiệu quy hoạch (ODT · ONT · CLN · TMD · SKC…)</span>
        {open ? <ChevronUp className="w-3.5 h-3.5 text-mist-400" /> : <ChevronDown className="w-3.5 h-3.5 text-mist-400" />}
      </button>
      {open && (
        <div className="mt-2.5 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-1.5">
          {CODES.map((c) => (
            <div key={c.code} className="flex items-center gap-1.5 px-2 py-1 rounded-lg bg-white/[0.03] border border-white/[0.05]">
              <span className="w-3 h-3 rounded-sm shrink-0 border border-black/30" style={{ background: c.color }} aria-hidden />
              <span className="num font-semibold text-mist-100 shrink-0" style={{ fontSize: '11px' }}>{c.code}</span>
              <span className="text-mist-300 truncate" style={{ fontSize: '11px' }} title={c.label}>{c.label}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
