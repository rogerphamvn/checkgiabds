import { ShieldAlert, LogIn } from 'lucide-react';
import { useAdmin } from '../lib/auth';
import { Panel } from './Panel';

/**
 * Bảo vệ các tab quản trị khi user không phải Super Admin cố truy cập trực tiếp bằng hash (#land/#data/#agents/#settings).
 */
export function AdminGate({ what }: { what: string }) {
  const { user, openAuthModal } = useAdmin();

  return (
    <div className="max-w-md mx-auto mt-6 sm:mt-12">
      <Panel>
        <div className="flex items-center gap-3 mb-3">
          <div className="icon-tile icon-tile-clay !h-11 !w-11 !rounded-xl shrink-0" aria-hidden>
            <ShieldAlert className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="label-xs">Giới hạn quyền truy cập</div>
            <h2 className="font-display font-bold text-mist-100" style={{ fontSize: 'var(--fs-heading)' }}>
              Chỉ Super Admin mới mở được {what}
            </h2>
          </div>
        </div>
        <p className="text-mist-400 mb-4" style={{ fontSize: 'var(--fs-small)' }}>
          {user
            ? `Tài khoản ${user.email} thuộc quyền Thành viên. Bạn có thể sử dụng đầy đủ các tính năng Tra cứu, Bản đồ quy hoạch, Hồ sơ dự án và Bảng giá thị trường.`
            : 'Khu vực này dành riêng cho tài khoản Super Admin. Khách và thành viên thường vẫn tra cứu giá đất và xem bản đồ quy hoạch bình thường.'}
        </p>
        {!user && (
          <button type="button" onClick={() => openAuthModal('login')} className="btn btn-gold w-full">
            <LogIn className="w-4 h-4" aria-hidden /> Đăng nhập tài khoản
          </button>
        )}
      </Panel>
    </div>
  );
}
