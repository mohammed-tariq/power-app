/**
 * Reboot streak milestones (clean days in current streak).
 * tier / phase group progress for UI (badges, filters, styling).
 */
export type StreakTier = 'Bronze' | 'Silver' | 'Gold' | 'Mythic';
export type StreakPhase = 'Survival' | 'Control' | 'Identity' | 'Rare';

export type StreakMilestone = {
  days: number;
  badge: string;
  tier: StreakTier;
  phase: StreakPhase;
  line: string;
};

/** Ordered from smallest to largest. */
export const STREAK_MILESTONES: StreakMilestone[] = [
  { days: 1, badge: 'Reboot', tier: 'Bronze', phase: 'Survival', line: 'You started. Now protect the reset.' },
  { days: 2, badge: 'Survivor', tier: 'Bronze', phase: 'Survival', line: 'The first urges hit. You stayed standing.' },
  { days: 3, badge: 'Warrior', tier: 'Bronze', phase: 'Survival', line: 'This is where many slip. You held the line.' },
  { days: 5, badge: 'Fighter', tier: 'Bronze', phase: 'Survival', line: 'You pushed through the noise instead of obeying it.' },
  { days: 7, badge: 'Steady', tier: 'Bronze', phase: 'Survival', line: 'One full week. Control is starting to show.' },
  { days: 10, badge: 'Focused', tier: 'Bronze', phase: 'Survival', line: 'You are proving discipline can beat impulse.' },
  { days: 14, badge: 'Resilient', tier: 'Bronze', phase: 'Survival', line: 'Two weeks in. The weak version of you is losing ground.' },

  { days: 15, badge: 'Unshaken', tier: 'Silver', phase: 'Control', line: 'You are no longer just resisting. You are stabilizing.' },
  { days: 21, badge: 'Rewired', tier: 'Silver', phase: 'Control', line: 'Old patterns are weakening. New control is forming.' },
  { days: 30, badge: 'Elite', tier: 'Silver', phase: 'Control', line: 'A full month. This is not talk anymore.' },
  { days: 45, badge: 'Iron Will', tier: 'Silver', phase: 'Control', line: 'Low motivation came. You did not collapse with it.' },
  { days: 60, badge: 'Relentless', tier: 'Silver', phase: 'Control', line: 'Two months strong. Urges still exist, but they do not run you.' },

  { days: 90, badge: 'Reborn', tier: 'Gold', phase: 'Identity', line: 'This is where discipline starts becoming identity.' },
  { days: 100, badge: 'Centurion', tier: 'Gold', phase: 'Identity', line: 'Triple digits. That is not luck. That is structure.' },
  { days: 120, badge: 'Dominant', tier: 'Gold', phase: 'Identity', line: 'You are building a life with less escape and more control.' },
  { days: 180, badge: 'Master', tier: 'Gold', phase: 'Identity', line: 'Six months in. This version of you is harder to break.' },

  { days: 270, badge: 'Legend', tier: 'Mythic', phase: 'Rare', line: 'You are far beyond impulse-led living now.' },
  { days: 365, badge: 'Mythic', tier: 'Mythic', phase: 'Rare', line: 'One full year. You did what most quit trying to do.' },
];

export function getUnlockedMilestones(streakDays: number): StreakMilestone[] {
  return STREAK_MILESTONES.filter((m) => streakDays >= m.days);
}

export function getNextMilestone(streakDays: number): StreakMilestone | null {
  return STREAK_MILESTONES.find((m) => streakDays < m.days) ?? null;
}
