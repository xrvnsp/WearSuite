/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        oneui: {
          bg: '#0b0d12',
          surface: '#151922',
          elevated: '#1c222e',
          border: '#252c3b',
          accent: '#0381fe',
          accentHover: '#1a8eff',
        },
      },
      borderRadius: {
        oneui: '22px',
      },
      fontFamily: {
        sans: ['Inter', 'Segoe UI', 'system-ui', '-apple-system', 'sans-serif'],
      },
    },
  },
  plugins: [],
};
