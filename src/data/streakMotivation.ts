/** Short quotes for reboot / streak / relapse (NoFap-style counter app tone). */
export const STREAK_MOTIVATION: string[] = [
  'Relapse resets the counter, not your worth — reboot and go again.',
  'Urges are temporary; your streak is proof you can outlast them.',
  'PMO-free time is rewiring — boredom and flatline are part of the reboot, not excuses.',
  'Progress isn’t linear. What matters is you keep choosing to return.',
  'Every hour clean is votes for the brain you’re building.',
  'Shame fades; the next right choice is always available.',
  'You’re not starting from zero — you’re starting with experience.',
  'Chaser effect lies: one slip doesn’t have to become a binge.',
  'Recovery is built from many quiet “not today” moments.',
  'The gap between relapse and restart is where self-compassion lives.',
  'Track the comeback, not only the fall.',
  'Your value isn’t your streak number — it’s your willingness to try again.',
  'One day at a time is how reboots actually get done.',
  'Urge surfing: notice the wave, don’t act — it peaks and falls.',
  'Hard mode is hard because it’s honest — stay in the fight.',
];

export function pickMotivation(seed: string): string {
  let h = 0;
  for (let i = 0; i < seed.length; i += 1) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return STREAK_MOTIVATION[h % STREAK_MOTIVATION.length];
}
