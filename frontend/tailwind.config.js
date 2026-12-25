/** @type {import('tailwindcss').Config} */
export default {
  content: [
    './index.html',
    './src/**/*.{js,ts,jsx,tsx}',
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'sans-serif'],
        display: ['"Space Grotesk"', 'Inter', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      colors: {
        pitch: {
          50: '#ecfdf5',
          400: '#34d399',
          500: '#10b981',
          600: '#059669',
          950: '#022c22',
        },
        stadium: {
          950: '#060a10',
          900: '#0b1220',
          850: '#101a2d',
          800: '#162238',
          700: '#24344f',
        },
      },
      boxShadow: {
        stadium: '0 10px 40px -12px rgba(0, 0, 0, 0.7)',
        emeraldGlow: '0 0 24px rgba(16, 185, 129, 0.28)',
      },
      animation: {
        'pulse-live': 'pulse-live 1.6s ease-in-out infinite',
        'ball-pop': 'ball-pop 0.35s cubic-bezier(0.16, 1, 0.3, 1)',
      },
      keyframes: {
        'pulse-live': {
          '0%, 100%': { opacity: '1', transform: 'scale(1)' },
          '50%': { opacity: '0.45', transform: 'scale(0.88)' },
        },
        'ball-pop': {
          '0%': { opacity: '0', transform: 'translateY(-8px) scale(0.96)' },
          '100%': { opacity: '1', transform: 'translateY(0) scale(1)' },
        },
      },
    },
  },
  plugins: [],
};
