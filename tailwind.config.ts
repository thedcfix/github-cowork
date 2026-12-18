import type { Config } from 'tailwindcss';

const config: Config = {
  darkMode: 'class',
  content: ['./src/renderer/**/*.{html,ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        serif: ['"Georgia"', '"Cambria"', '"Times New Roman"', 'serif'],
        sans: ['"Segoe UI Variable"', '"Segoe UI"', 'Inter', 'system-ui', 'sans-serif'],
        mono: ['"Cascadia Code"', '"JetBrains Mono"', 'Consolas', 'monospace']
      },
      colors: {
        canvas: 'var(--bg-canvas)',
        sidebar: 'var(--bg-sidebar)',
        surface: 'var(--bg-surface)',
        'surface-hover': 'var(--bg-surface-hover)',
        'surface-muted': 'var(--bg-surface-muted)',
        border: 'var(--border-subtle)',
        'border-strong': 'var(--border-strong)',
        ink: 'var(--text-primary)',
        'ink-secondary': 'var(--text-secondary)',
        'ink-muted': 'var(--text-muted)',
        accent: 'var(--accent)',
        'accent-hover': 'var(--accent-hover)',
        'accent-soft': 'var(--accent-soft)'
      },
      boxShadow: {
        composer: '0 2px 16px -2px rgba(0, 0, 0, 0.08), 0 0 0 1px var(--border-subtle)',
        card: '0 1px 4px rgba(0, 0, 0, 0.04)'
      }
    }
  },
  plugins: []
};

export default config;
