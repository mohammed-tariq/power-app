/** @type {import('tailwindcss').Config} */
module.exports = {
  darkMode: 'class',
  content: ['./App.{js,jsx,ts,tsx}', './src/**/*.{js,jsx,ts,tsx}'],
  presets: [require('nativewind/preset')],
  theme: {
    extend: {
      colors: {
        surface: {
          DEFAULT: '#FAFAF8',
          muted: '#F3F2EE',
          card: '#FFFFFF',
        },
        ink: {
          DEFAULT: '#1C1B19',
          muted: '#6B6560',
          faint: '#A39E97',
        },
        accent: {
          DEFAULT: '#2D6A4F',
          soft: '#D8F3DC',
          dark: '#1B4332',
        },
        /** Dark palette (use with dark: prefix) */
        dsurface: {
          DEFAULT: '#121211',
          muted: '#1C1B19',
          card: '#1E1D1B',
        },
        dink: {
          DEFAULT: '#F3F2EE',
          muted: '#A39E97',
          faint: '#6B6560',
        },
        danger: {
          DEFAULT: '#C1121F',
          soft: '#FFE5E5',
        },
      },
      fontFamily: {
        sans: ['System'],
      },
    },
  },
  plugins: [],
};
