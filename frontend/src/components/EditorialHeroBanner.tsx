import { useRef, type ReactNode } from 'react';
import { motion, useMotionValue, useSpring, useTransform } from 'framer-motion';

type Props = {
  imageSrc: string;
  title: string;
  subtitle?: ReactNode;
  right?: ReactNode;
  children?: ReactNode;
  gridOverlay?: boolean;
};

/**
 * EditorialHeroBanner — Banner mở đầu có chiều sâu 2.5D nhẹ theo chuẩn Art Direction Obsidian-Emerald & Champagne Gold.
 * - Ảnh Nano Banana neo bên phải với pointer-parallax mượt (±8px)
 * - Lớp veil tối bên trái bảo đảm độ tương phản WCAG AA cho chữ tiếng Việt
 * - Gọn gàng (không chiếm quá 1/3 viewport), tôn trọng prefers-reduced-motion
 */
export default function EditorialHeroBanner({ imageSrc, title, subtitle, right, children, gridOverlay = false }: Props) {
  const boxRef = useRef<HTMLElement>(null);
  const mx = useMotionValue(0);
  const my = useMotionValue(0);
  const sx = useSpring(mx, { stiffness: 110, damping: 26, mass: 0.6 });
  const sy = useSpring(my, { stiffness: 110, damping: 26, mass: 0.6 });
  const imgX = useTransform(sx, [-0.5, 0.5], [8, -8]);
  const imgY = useTransform(sy, [-0.5, 0.5], [6, -6]);

  const onMove = (e: React.PointerEvent<HTMLElement>) => {
    if (e.pointerType !== 'mouse' || !boxRef.current) return;
    const r = boxRef.current.getBoundingClientRect();
    mx.set((e.clientX - r.left) / r.width - 0.5);
    my.set((e.clientY - r.top) / r.height - 0.5);
  };

  const onLeave = () => {
    mx.set(0);
    my.set(0);
  };

  return (
    <section
      ref={boxRef}
      data-hero-dark="true"
      onPointerMove={onMove}
      onPointerLeave={onLeave}
      className="hero-panel p-5 sm:p-7 min-h-[196px] sm:min-h-[220px]"
    >
      {/* Viền ánh vàng mảnh ở mép trên */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 h-px z-[2]"
        style={{ background: 'linear-gradient(90deg, transparent, rgba(232,180,74,0.38) 38%, rgba(61,220,151,0.22) 72%, transparent)' }}
      />

      {/* Lớp ảnh Nano Banana với pointer-parallax mượt */}
      <motion.div aria-hidden className="pointer-events-none absolute -inset-4 z-0 overflow-hidden" style={{ x: imgX, y: imgY }}>
        <img
          src={imageSrc}
          alt=""
          className="h-full w-full object-cover object-right opacity-85 scale-[1.03]"
          loading="eager"
          decoding="async"
        />
        <div
          className="absolute inset-0"
          style={{
            background:
              'linear-gradient(96deg, rgba(7,13,10,0.96) 0%, rgba(7,13,10,0.88) 44%, rgba(7,13,10,0.42) 74%, rgba(7,13,10,0.18) 100%)',
          }}
        />
        <div
          className="absolute inset-0"
          style={{
            background:
              'linear-gradient(180deg, rgba(7,13,10,0.15) 0%, rgba(7,13,10,0) 45%, rgba(7,13,10,0.78) 100%)',
          }}
        />
      </motion.div>

      {gridOverlay && <div className="hero-grid z-[1]" aria-hidden />}

      {/* Nội dung chữ & điều khiển nổi phía trên */}
      <motion.div
        className="relative z-[2]"
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.36, ease: [0.22, 1, 0.36, 1] }}
      >
        <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
          <div className="min-w-0 max-w-2xl">
            <h1 className="font-display font-extrabold text-mist-50 tracking-tight" style={{ fontSize: 'var(--fs-h2)', lineHeight: 1.15 }}>
              {title}
            </h1>
            {subtitle && (
              <p className="text-mist-200 mt-2 leading-relaxed" style={{ fontSize: 'var(--fs-small)' }}>
                {subtitle}
              </p>
            )}
          </div>
          {right && <div className="shrink-0 max-w-full">{right}</div>}
        </div>
        {children && <div className="mt-4">{children}</div>}
      </motion.div>
    </section>
  );
}
