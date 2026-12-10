/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./src/**/*.{js,ts,jsx,tsx,mdx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['var(--font-karla)', 'system-ui', '-apple-system', 'Segoe UI', 'sans-serif'],
        serif: ['var(--font-fraunces)', 'Georgia', 'Times New Roman', 'serif'],
      },
      colors: {
        brand: {
          50: '#fdf4f0',
          100: '#fbe4da',
          400: '#e3805a',
          500: '#c9542f',
          600: '#a63f21',
          700: '#7f2f18',
        },
        ink: {
          DEFAULT: '#2a1b14',
          muted: '#8a7466',
          faint: '#b7a296',
        },
        hairline: '#f0ddd2',
        danger: '#b3261e',
        cream: '#fff9f6',
      },
      maxWidth: {
        app: '480px',
      },
    },
  },
  plugins: [],
};
