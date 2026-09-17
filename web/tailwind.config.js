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
      },
      animation: {
        'fade-in': 'fade-in .18s ease-out',
      },
    },
  },
  plugins: [],
};
