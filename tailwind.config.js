/** @type {import('tailwindcss').Config} */
module.exports = {
  darkMode: 'class',
  content: ['./App.{js,jsx,ts,tsx}', './src/**/*.{js,jsx,ts,tsx}'],
  presets: [require('nativewind/preset')],
  theme: {
    extend: {
      colors: {
        /**
         * The app is dark-only (v2 Night Garden). Pre-v2 screens still use these light-theme
         * names, so they point at Night Garden values; `white` becomes the card colour, which
         * also turns white-on-accent labels into dark-on-emerald, as the design has it.
         */
        white: '#151D1A',
        surface: {
          DEFAULT: '#0D1311',
          muted: '#1C2622',
          card: '#151D1A',
        },
        ink: {
          DEFAULT: '#ECF2EE',
          muted: '#9AA8A1',
          faint: '#6F7D76',
        },
        accent: {
          DEFAULT: '#3DD68C',
          soft: '#13261C',
          dark: '#3DD68C',
        },
        dsurface: {
          DEFAULT: '#0D1311',
          muted: '#111816',
          card: '#151D1A',
        },
        dink: {
          DEFAULT: '#ECF2EE',
          muted: '#9AA8A1',
          faint: '#6F7D76',
        },
        danger: {
          DEFAULT: '#FF7A6B',
          soft: '#2A1C12',
        },
        /** Night Garden (v2 design) — dark-only palette. Mirrors `src/theme/nightGarden.ts`. */
        ng: {
          bg: '#0D1311',
          card: '#151D1A',
          raised: '#1C2622',
          line: '#26322D',
          'line-strong': '#3A4842',
          nav: '#111816',
          'nav-line': '#222D29',
          ink: '#ECF2EE',
          muted: '#9AA8A1',
          faint: '#6F7D76',
          emerald: '#3DD68C',
          'emerald-soft': '#13261C',
          'emerald-line': '#1F4430',
          amber: '#F2B544',
          'amber-ink': '#1A1406',
          'amber-soft': '#F2D597',
          'amber-line': '#3A3320',
          danger: '#FF7A6B',
          /** Bedtime (indigo) and month-grid partial day. */
          night: '#A9B4FF',
          'night-line': '#2A3045',
          'night-box': '#3A4260',
          partial: '#1F6B47',
        },
      },
      fontFamily: {
        sans: ['System'],
        /** Separate families per weight: Android ignores fontWeight for custom fonts. */
        inter: ['Inter_400Regular'],
        'inter-medium': ['Inter_500Medium'],
        /** No Inter Bold: on Android it mis-measures and clips multi-word labels. */
        'inter-semibold': ['Inter_600SemiBold'],
        display: ['SpaceGrotesk_600SemiBold'],
        'display-medium': ['SpaceGrotesk_500Medium'],
        'display-bold': ['SpaceGrotesk_700Bold'],
        arabic: ['NotoNaskhArabic_500Medium'],
      },
    },
  },
  plugins: [],
};
