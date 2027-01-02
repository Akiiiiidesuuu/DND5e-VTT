import type { Config } from 'tailwindcss';

export default {
  content: ['./index.html', './src/**/*.{ts,tsx}', '../shared/src/**/*.{ts,tsx}'],
  safelist: [
    'bg-emerald-500',
    'bg-lime-500',
    'bg-amber-500',
    'bg-rose-600',
    'bg-zinc-700',
    'text-emerald-400',
    'text-lime-400',
    'text-amber-400',
    'text-rose-400',
    'text-zinc-500',
  ],
  theme: {
    extend: {
      colors: {
        obsidian: {
          950: '#090b10',
          900: '#0f131c',
          850: '#141a26',
          800: '#1a2232',
          700: '#253046',
        },
        gold: {
          300: '#f3d98b',
          400: '#e2be58',
          500: '#c9a13b',
          600: '#9e7a24',
          700: '#6e5216',
        },
        parchment: {
          100: '#faf3e0',
          200: '#f1e2be',
          300: '#e2cba0',
          900: '#2c1e11',
        },
        crimson: {
          500: '#dc2626',
          600: '#b91c1c',
          700: '#991b1b',
          800: '#7f1d1d',
          900: '#450a0a',
          950: '#2d0606',
        },
      },
      fontFamily: {
        fantasy: ['"Cinzel"', '"Noto Serif SC"', 'Georgia', 'serif'],
        sans: ['"Inter"', '"PingFang SC"', '"Microsoft YaHei"', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'monospace'],
      },
      boxShadow: {
        gold: '0 0 18px rgba(212, 175, 55, 0.25)',
        crit: '0 0 22px rgba(234, 179, 8, 0.45)',
        fumble: '0 0 18px rgba(220, 38, 38, 0.4)',
      },
    },
  },
  plugins: [],
} satisfies Config;
