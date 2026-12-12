import { Heart } from 'lucide-react';
import { useFavorites, type FavoriteItem } from '../lib/favorites';

type Props = {
  targetKey: string;
  targetType: FavoriteItem['target_type'];
  label: string;
  province?: string;
  priceM2?: number;
  size?: 'xs' | 'sm' | 'md';
  showText?: boolean;
  className?: string;
};

export default function FavoriteHeartButton({
  targetKey,
  targetType,
  label,
  province = '',
  priceM2 = 0,
  size = 'sm',
  showText = false,
  className = '',
}: Props) {
  const { isFav, toggleFav } = useFavorites();
  const active = isFav(targetKey);

  const iconCls = size === 'xs' ? 'w-3.5 h-3.5' : size === 'md' ? 'w-4 h-4' : 'w-3.5 h-3.5';
  const padCls = showText
    ? 'px-2.5 py-1 rounded-full gap-1.5 text-[11px] font-semibold'
    : size === 'xs'
      ? 'p-1 rounded-lg'
      : 'p-1.5 rounded-xl';

  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        e.preventDefault();
        toggleFav({
          target_key: targetKey,
          target_type: targetType,
          label,
          province,
          price_m2: Math.round(priceM2 || 0),
        });
      }}
      title={active ? `Bỏ yêu thích: ${label}` : `Lưu khu vực yêu thích: ${label}`}
      aria-label={active ? `Bỏ yêu thích ${label}` : `Thả tim yêu thích ${label}`}
      aria-pressed={active}
      className={`inline-flex items-center justify-center border transition-all duration-150 active:scale-90 shrink-0 ${padCls} ${
        active
          ? 'bg-rose-500/15 border-rose-500/45 text-rose-500 shadow-[0_0_12px_rgba(244,63,94,0.22)]'
          : 'bg-white/[0.04] border-white/[0.10] text-mist-400 hover:text-rose-400 hover:border-rose-400/40'
      } ${className}`}
    >
      <Heart className={`${iconCls} transition-transform ${active ? 'fill-rose-500 text-rose-500 scale-110' : ''}`} />
      {showText && <span>{active ? 'Đã thích' : 'Yêu thích'}</span>}
    </button>
  );
}
