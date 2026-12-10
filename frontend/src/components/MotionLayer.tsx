import { useEffect, useRef } from 'react';

/**
 * MotionLayer — Hiệu ứng chuyển động tinh tế ở 60fps không làm lag React:
 * 1. Ánh sáng nền (cursor spotlight) mượt theo con trỏ chuột (requestAnimationFrame lerp, GPU translate3d).
 * 2. Ánh kim viền card (--mx, --my) phản chiếu nhẹ khi di chuột qua panel / thẻ dữ liệu.
 * 3. Vòng sóng click màu champagne-gold tinh tế mỗi khi bấm nút / mục menu / thẻ tương tác.
 * Tự động tắt trên thiết bị cảm ứng hoặc khi người dùng bật prefers-reduced-motion.
 */
export default function MotionLayer() {
  const auraRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const finePointer = window.matchMedia('(pointer: fine)').matches;
    if (reduced) return;

    // 1) Click ripple tinh tế cho mọi nút/link/chip tương tác
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      const interactive = target.closest('button, a, .chip, .nav-item, .mobile-nav-item');
      if (!interactive) return;
      if ((interactive as HTMLButtonElement).disabled) return;
      const dot = document.createElement('span');
      dot.className = 'click-ripple-fx';
      dot.style.left = `${e.clientX}px`;
      dot.style.top = `${e.clientY}px`;
      document.body.appendChild(dot);
      window.setTimeout(() => dot.remove(), 520);
    };
    window.addEventListener('pointerdown', onPointerDown, { passive: true });

    if (!finePointer) {
      return () => window.removeEventListener('pointerdown', onPointerDown);
    }

    // 2) Cursor ambient spotlight + per-card specular highlight (--mx, --my)
    let tx = window.innerWidth * 0.5;
    let ty = window.innerHeight * 0.35;
    let cx = tx;
    let cy = ty;
    let visible = false;
    let rafId = 0;
    let lastCard: HTMLElement | null = null;

    const tick = () => {
      cx += (tx - cx) * 0.12;
      cy += (ty - cy) * 0.12;
      const el = auraRef.current;
      if (el) {
        el.style.transform = `translate3d(${cx - 260}px, ${cy - 260}px, 0)`;
        el.style.opacity = visible ? '1' : '0';
      }
      if (Math.abs(tx - cx) > 0.4 || Math.abs(ty - cy) > 0.4) {
        rafId = window.requestAnimationFrame(tick);
      } else {
        rafId = 0;
      }
    };

    const kick = () => {
      if (!rafId) rafId = window.requestAnimationFrame(tick);
    };

    const onPointerMove = (e: PointerEvent) => {
      tx = e.clientX;
      ty = e.clientY;
      visible = true;
      kick();

      const target = e.target as HTMLElement | null;
      const card = target?.closest<HTMLElement>('.panel, .panel-flat, .hero-panel') ?? null;
      if (lastCard && lastCard !== card) {
        lastCard.style.removeProperty('--mx');
        lastCard.style.removeProperty('--my');
      }
      if (card) {
        const r = card.getBoundingClientRect();
        card.style.setProperty('--mx', `${Math.round(e.clientX - r.left)}px`);
        card.style.setProperty('--my', `${Math.round(e.clientY - r.top)}px`);
      }
      lastCard = card;
    };

    const onPointerLeave = () => {
      visible = false;
      kick();
    };

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    document.addEventListener('mouseleave', onPointerLeave, { passive: true });

    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      document.removeEventListener('mouseleave', onPointerLeave);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, []);

  return <div ref={auraRef} className="cursor-aura" aria-hidden />;
}
