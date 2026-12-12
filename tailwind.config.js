/** @type {import('tailwindcss').Config} */
export default {
  content: [
    './index.html',
    './src/**/*.{js,ts,jsx,tsx}'
  ],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        obsidian: {
          950: '#070709',
          900: '#0a0a0c',
          850: '#101013',
          800: '#16161a',
          750: '#1d1d22',
          700: '#26262c'
        },
        gem: {
          emerald: '#34d399',
          amber: '#fbbf24',
          rose: '#fb7185'
        }
      },
      fontFamily: {
        sans: [
          '"Segoe UI Variable Text"',
          '"Segoe UI Variable Display"',
          '"Segoe UI"',
          '-apple-system',
          'BlinkMacSystemFont',
          'system-ui',
          'sans-serif'
        ],
        mono: [
          '"Cascadia Code"',
          '"JetBrains Mono"',
          '"Consolas"',
          'ui-monospace',
          'monospace'
        ]
      },
      borderRadius: {
        fluent: '12px',
        'fluent-lg': '16px',
        'fluent-xl': '20px'
      },
      boxShadow: {
        'glass-card': 'inset 0 1px 0 rgba(255, 255, 255, 0.08), 0 8px 24px rgba(0, 0, 0, 0.36)',
        'glass-card-hover': 'inset 0 1px 0 rgba(255, 255, 255, 0.13), 0 12px 30px rgba(0, 0, 0, 0.48)',
        'glass-elevated': 'inset 0 1px 0 rgba(255, 255, 255, 0.11), 0 18px 48px rgba(0, 0, 0, 0.65)',
        'orb-off': 'inset 0 1px 1px rgba(255, 255, 255, 0.12), inset 0 -10px 24px rgba(0, 0, 0, 0.65), 0 14px 36px rgba(0, 0, 0, 0.6)',
        'orb-on': 'inset 0 1px 2px rgba(255, 255, 255, 0.35), inset 0 -8px 20px rgba(255, 255, 255, 0.08), 0 0 42px rgba(255, 255, 255, 0.16), 0 12px 32px rgba(0, 0, 0, 0.55)'
      }
    }
  },
  plugins: []
}
