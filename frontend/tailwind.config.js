/** @type {import('tailwindcss').Config} */
// Design tokens — "Định Giá Đất" (dark proptech).
// Màu nền ink (xanh rêu rất đậm), nhấn gold (giá/CTA), jade (tốt/ổn định), clay (cảnh báo).
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      colors: {
        ink: {
          950: '#060B09',
          900: '#09110E',
          850: '#0D1713',
          800: '#111D18',
          700: '#172720',
          600: '#1F342B',
          500: '#2A4539',
        },
        gold: {
          300: '#F8DDA1',
          400: '#F2C86E',
          500: '#E8B44A',
          600: '#C4922F',
          700: '#8F6A21',
        },
        jade: {
          300: '#9DF0CB',
          400: '#6BE8B2',
          500: '#3DDC97',
          600: '#27B87B',
          900: '#0F3B2C',
        },
        clay: {
          300: '#F5B39A',
          400: '#EF8E6B',
          500: '#E2704A',
          900: '#3A1A10',
        },
        azure: {
          400: '#7CC4FF',
          500: '#4AA8F5',
        },
        mist: {
          50: '#F2F7F4',
          100: '#DCE8E2',
          200: '#B9CCC3',
          300: '#93AA9F',
          400: '#728A7F',
          500: '#536A60',
        },
      },
      fontFamily: {
        display: ['"Be Vietnam Pro"', 'system-ui', 'sans-serif'],
        body: ['"Be Vietnam Pro"', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      borderRadius: {
        card: '16px',
        control: '12px',
      },
      boxShadow: {
        panel: '0 1px 0 0 rgba(255,255,255,0.04) inset, 0 24px 60px -32px rgba(0,0,0,0.9)',
        card: '0 1px 0 0 rgba(255,255,255,0.035) inset, 0 10px 30px -18px rgba(0,0,0,0.8)',
        gold: '0 0 0 1px rgba(232,180,74,0.25), 0 18px 50px -24px rgba(232,180,74,0.45)',
        focus: '0 0 0 3px rgba(232,180,74,0.35)',
      },
      animation: {
        'fade-up': 'fadeUp .5s cubic-bezier(.2,.7,.2,1) both',
        'fade-in': 'fadeIn .35s ease-out both',
        'pulse-soft': 'pulseSoft 2.6s ease-in-out infinite',
        'slide-in': 'slideIn .35s ease-out both',
      },
      keyframes: {
        fadeUp: { '0%': { opacity: 0, transform: 'translateY(10px)' }, '100%': { opacity: 1, transform: 'translateY(0)' } },
        fadeIn: { '0%': { opacity: 0 }, '100%': { opacity: 1 } },
        pulseSoft: { '0%,100%': { opacity: .45 }, '50%': { opacity: 1 } },
        slideIn: { '0%': { opacity: 0, transform: 'translateX(-8px)' }, '100%': { opacity: 1, transform: 'translateX(0)' } },
      },
    },
  },
  plugins: [],
}
