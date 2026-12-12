import { useRef, type ReactNode } from 'react';
import { motion, useMotionValue, useSpring, useTransform } from 'framer-motion';

/**
 * HeroParallaxStage — Sân khấu Hero 2.5D đa lớp theo chuẩn Google Gemini DemoLab
 * - Plane 1 (z-scene): ảnh địa hình kiến trúc Nano Banana (/assets/hero-terrain.jpg) trượt mềm theo con trỏ
 * - Plane 2 (z-mid): motion graphic trắc địa SVG (vòng định vị, quét rada nhẹ, đường đồng mức & điểm mốc toạ độ)
 * - Plane 3 (z-front): nội dung tiêu đề & thanh tìm kiếm sắc nét trên vùng khoảng thở tối bên trái
 */
export default function HeroParallaxStage({ children }: { children: ReactNode }) {
  const stageRef = useRef<HTMLElement>(null);
  const mx = useMotionValue(0);
  const my = useMotionValue(0);

  const sx = useSpring(mx, { stiffness: 120, damping: 24, mass: 0.6 });
  const sy = useSpring(my, { stiffness: 120, damping: 24, mass: 0.6 });

  const bgX = useTransform(sx, [-0.5, 0.5], [14, -14]);
  const bgY = useTransform(sy, [-0.5, 0.5], [10, -10]);
  const midX = useTransform(sx, [-0.5, 0.5], [-20, 20]);
  const midY = useTransform(sy, [-0.5, 0.5], [-14, 14]);

  const onMove = (e: React.PointerEvent<HTMLElement>) => {
    if (e.pointerType !== 'mouse' || !stageRef.current) return;
    const r = stageRef.current.getBoundingClientRect();
    mx.set((e.clientX - r.left) / r.width - 0.5);
    my.set((e.clientY - r.top) / r.height - 0.5);
  };

  const onLeave = () => {
    mx.set(0);
    my.set(0);
  };

  return (
    <section
      ref={stageRef}
      data-hero-dark="true"
      onPointerMove={onMove}
      onPointerLeave={onLeave}
      className="hero-panel p-6 sm:p-9 lg:p-11"
      aria-labelledby="lookup-hero-title"
    >
      {/* Plane 1: Nano Banana Architectural Topographic Terrain (z-scene) */}
      <motion.div
        aria-hidden
        className="pointer-events-none absolute -inset-6 z-0 overflow-hidden"
        style={{ x: bgX, y: bgY }}
      >
        <img
          src="/assets/hero-terrain.jpg"
          alt=""
          className="h-full w-full object-cover object-right opacity-85 scale-[1.04]"
          loading="eager"
          decoding="async"
        />
        <div
          className="absolute inset-0"
          style={{
            background:
              'linear-gradient(98deg, rgba(7,13,10,0.95) 0%, rgba(7,13,10,0.82) 38%, rgba(7,13,10,0.34) 72%, rgba(7,13,10,0.22) 100%)',
          }}
        />
        <div
          className="absolute inset-0"
          style={{
            background:
              'linear-gradient(180deg, rgba(7,13,10,0.18) 0%, rgba(7,13,10,0) 40%, rgba(7,13,10,0.72) 100%)',
          }}
        />
      </motion.div>

      {/* Plane 2: Architectural Cadastral Radar Motion Graphic (z-mid) */}
      <motion.div
        aria-hidden
        className="pointer-events-none absolute inset-0 z-[1] hidden md:block"
        style={{ x: midX, y: midY }}
      >
        <svg
          className="absolute right-4 top-1/2 -translate-y-1/2 w-[360px] h-[360px] opacity-65"
          viewBox="0 0 360 360"
          fill="none"
        >
          <defs>
            <radialGradient id="dgd-sweep" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#E8B44A" stopOpacity="0.22" />
              <stop offset="65%" stopColor="#3DDC97" stopOpacity="0.06" />
              <stop offset="100%" stopColor="#E8B44A" stopOpacity="0" />
            </radialGradient>
            <linearGradient id="dgd-beam" x1="180" y1="180" x2="320" y2="90" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#E8B44A" stopOpacity="0.45" />
              <stop offset="100%" stopColor="#3DDC97" stopOpacity="0" />
            </linearGradient>
          </defs>

          <circle cx="180" cy="180" r="150" fill="url(#dgd-sweep)" />
          <circle cx="180" cy="180" r="144" stroke="rgba(232,180,74,0.2)" strokeWidth="1" strokeDasharray="3 6" />
          <circle cx="180" cy="180" r="102" stroke="rgba(232,180,74,0.24)" strokeWidth="1" />
          <circle cx="180" cy="180" r="58" stroke="rgba(61,220,151,0.28)" strokeWidth="1" strokeDasharray="4 4" />

          {/* Đường trục toạ độ VN-2000 */}
          <line x1="24" y1="180" x2="336" y2="180" stroke="rgba(255,255,255,0.1)" strokeWidth="1" />
          <line x1="180" y1="24" x2="180" y2="336" stroke="rgba(255,255,255,0.1)" strokeWidth="1" />

          {/* Tia quét rada mượt */}
          <g style={{ transformOrigin: '180px 180px', animation: 'radar-orbit 26s linear infinite' }}>
            <path d="M180 180 L180 36 A144 144 0 0 1 304 108 Z" fill="url(#dgd-beam)" opacity="0.55" />
            <line x1="180" y1="180" x2="180" y2="36" stroke="#F5CE7A" strokeWidth="1.2" strokeOpacity="0.7" />
          </g>

          {/* 3 điểm mốc lô đất nhấp nhẹ */}
          <g>
            <circle cx="238" cy="126" r="10" stroke="#E8B44A" strokeWidth="1" opacity="0.6" style={{ transformOrigin: '238px 126px', animation: 'pulse-ring 3.4s ease-out infinite' }} />
            <circle cx="238" cy="126" r="3.5" fill="#F5CE7A" />
          </g>
          <g>
            <circle cx="136" cy="222" r="9" stroke="#3DDC97" strokeWidth="1" opacity="0.55" style={{ transformOrigin: '136px 222px', animation: 'pulse-ring 4.2s ease-out 1.1s infinite' }} />
            <circle cx="136" cy="222" r="3" fill="#6BE8B2" />
          </g>
          <circle cx="180" cy="180" r="4" fill="#E8B44A" />
        </svg>
      </motion.div>

      <div className="hero-grid z-[1]" aria-hidden />

      {/* Plane 3: Foreground Editorial Copy & Interactive Search Workbench (z-front) */}
      <motion.div
        className="relative z-[2]"
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.42, ease: [0.22, 1, 0.36, 1] }}
      >
        {children}
      </motion.div>
    </section>
  );
}
