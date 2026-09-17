/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        // Sampled from the Astra Cloud mark: navy ground, brand blue, star cyan.
        brand: {
          50: '#eef4ff', 100: '#d9e6ff', 200: '#bcd3ff', 300: '#8eb6ff',
          400: '#598eff', 500: '#0B58E0', 600: '#004EEA', 700: '#0040bd',
          800: '#003296', 900: '#002267', 950: '#010817',
        },
        cyanstar: {
          400: '#5ecbe8', 500: '#35B5DC', 600: '#1d93b8',
        },
        // Reserved for AI surfaces, so a gradient always means "this is AI".
        ai: {
          400: '#a99bff', 500: '#8b7bff', 600: '#6d5dfc', 700: '#5546d6',
        },
        ink: {
          50: '#f6f7f9', 100: '#eceef2', 200: '#d5d9e2', 300: '#b0b8c7',
          400: '#8590a5', 500: '#66718a', 600: '#515a70', 700: '#42495b',
          800: '#242936', 850: '#1b1f29', 900: '#151821', 950: '#0b0d12',
        },
      },
      fontFamily: {
        sans: ['Inter', 'ui-sans-serif', 'system-ui', '-apple-system', 'Segoe UI', 'Roboto', 'sans-serif'],
        mono: ['ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
      },
      boxShadow: {
        card: '0 1px 2px rgba(0,0,0,.06), 0 8px 24px -12px rgba(0,0,0,.18)',
        pop: '0 12px 40px -12px rgba(0,0,0,.45)',
      },
      keyframes: {
        'fade-in': { from: { opacity: 0, transform: 'translateY(4px)' }, to: { opacity: 1, transform: 'none' } },
        shimmer: { '100%': { transform: 'translateX(100%)' } },
        'slide-up': { from: { opacity: 0, transform: 'translateY(10px)' }, to: { opacity: 1, transform: 'none' } },
        'slide-in-right': { from: { opacity: 0, transform: 'translateX(16px)' }, to: { opacity: 1, transform: 'none' } },
        'pop-in': { from: { opacity: 0, transform: 'scale(.96)' }, to: { opacity: 1, transform: 'none' } },
        'ai-sheen': { to: { backgroundPosition: '200% center' } },
        'pulse-ring': {
          '0%': { transform: 'scale(.8)', opacity: '.7' },
          '70%': { transform: 'scale(1.6)', opacity: '0' },
          '100%': { transform: 'scale(1.6)', opacity: '0' },
        },
        'draw-in': { from: { strokeDashoffset: '1000' }, to: { strokeDashoffset: '0' } },
      },
      animation: {
        'fade-in': 'fade-in .18s ease-out',
        'slide-up': 'slide-up .35s cubic-bezier(.2,.8,.2,1) backwards',
        'slide-in-right': 'slide-in-right .3s cubic-bezier(.2,.8,.2,1) backwards',
        'pop-in': 'pop-in .22s cubic-bezier(.2,.8,.2,1) backwards',
        'ai-sheen': 'ai-sheen 5s linear infinite',
        'pulse-ring': 'pulse-ring 2.2s cubic-bezier(.2,.8,.2,1) infinite',
      },
    },
  },
  plugins: [],
};
