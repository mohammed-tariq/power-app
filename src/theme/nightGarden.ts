/**
 * Night Garden (v2 design) tokens for places that need raw values (SVG strokes, nav theme,
 * inline styles). Keep in sync with the `ng` palette in tailwind.config.js.
 */
export const ng = {
  bg: '#0D1311',
  card: '#151D1A',
  raised: '#1C2622',
  line: '#26322D',
  lineStrong: '#3A4842',
  nav: '#111816',
  navLine: '#222D29',
  ink: '#ECF2EE',
  muted: '#9AA8A1',
  faint: '#6F7D76',
  emerald: '#3DD68C',
  emeraldSoft: '#13261C',
  emeraldLine: '#1F4430',
  amber: '#F2B544',
  amberInk: '#1A1406',
  amberSoft: '#F2D597',
  amberLine: '#3A3320',
  danger: '#FF7A6B',
  night: '#A9B4FF',
  nightLine: '#2A3045',
  nightBox: '#3A4260',
  partial: '#1F6B47',
  amberMuted: '#B8B2A3',
} as const;

export const fonts = {
  inter: 'Inter_400Regular',
  interMedium: 'Inter_500Medium',
  interSemibold: 'Inter_600SemiBold',
  display: 'SpaceGrotesk_600SemiBold',
  displayMedium: 'SpaceGrotesk_500Medium',
  displayBold: 'SpaceGrotesk_700Bold',
  arabic: 'NotoNaskhArabic_500Medium',
} as const;

/** Height of the custom bottom nav (excluding the bottom safe-area inset). */
export const NAV_HEIGHT = 64;
