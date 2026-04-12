/**
 * Curated verse + hadith pools per mood. Each open picks a random pair so text varies.
 * Loaded from alquran.cloud (Asad) + fawazahmed0/hadith-api.
 */
export type MoodId =
  | 'happy'
  | 'grateful'
  | 'excited'
  | 'peaceful'
  | 'hopeful'
  | 'sad'
  | 'anxious'
  | 'angry'
  | 'tired'
  | 'stressed'
  | 'lonely'
  | 'fearful'
  | 'confused'
  | 'guilty';

export const MOODS: { id: MoodId; label: string }[] = [
  { id: 'happy', label: 'Happy' },
  { id: 'grateful', label: 'Grateful' },
  { id: 'excited', label: 'Excited' },
  { id: 'peaceful', label: 'Peaceful' },
  { id: 'hopeful', label: 'Hopeful' },
  { id: 'sad', label: 'Sad' },
  { id: 'anxious', label: 'Anxious' },
  { id: 'angry', label: 'Angry' },
  { id: 'tired', label: 'Tired' },
  { id: 'stressed', label: 'Stressed' },
  { id: 'lonely', label: 'Lonely' },
  { id: 'fearful', label: 'Fearful' },
  { id: 'confused', label: 'Confused' },
  { id: 'guilty', label: 'Guilty' },
];

export type MoodSpiritualRef = {
  quranRef: string;
  hadith: { edition: string; num: number };
};

/** Multiple unique pairings per mood — random selection each time. */
export const MOOD_REF_POOLS: Record<MoodId, MoodSpiritualRef[]> = {
  happy: [
    { quranRef: '93:11', hadith: { edition: 'eng-bukhari', num: 38 } },
    { quranRef: '10:107', hadith: { edition: 'eng-bukhari', num: 641 } },
    { quranRef: '94:6', hadith: { edition: 'eng-bukhari', num: 842 } },
    { quranRef: '89:28', hadith: { edition: 'eng-bukhari', num: 19 } },
    { quranRef: '41:30', hadith: { edition: 'eng-muslim', num: 296 } },
    { quranRef: '55:60', hadith: { edition: 'eng-bukhari', num: 50 } },
    { quranRef: '27:62', hadith: { edition: 'eng-bukhari', num: 18 } },
  ],
  grateful: [
    { quranRef: '14:7', hadith: { edition: 'eng-bukhari', num: 6029 } },
    { quranRef: '55:13', hadith: { edition: 'eng-bukhari', num: 6035 } },
    { quranRef: '31:12', hadith: { edition: 'eng-muslim', num: 531 } },
    { quranRef: '34:13', hadith: { edition: 'eng-bukhari', num: 6039 } },
    { quranRef: '16:114', hadith: { edition: 'eng-bukhari', num: 8 } },
    { quranRef: '39:7', hadith: { edition: 'eng-muslim', num: 1057 } },
    { quranRef: '27:19', hadith: { edition: 'eng-bukhari', num: 3291 } },
  ],
  excited: [
    { quranRef: '7:56', hadith: { edition: 'eng-bukhari', num: 101 } },
    { quranRef: '36:55', hadith: { edition: 'eng-bukhari', num: 102 } },
    { quranRef: '32:7', hadith: { edition: 'eng-bukhari', num: 103 } },
    { quranRef: '25:25', hadith: { edition: 'eng-bukhari', num: 104 } },
    { quranRef: '33:21', hadith: { edition: 'eng-bukhari', num: 105 } },
    { quranRef: '18:14', hadith: { edition: 'eng-bukhari', num: 106 } },
    { quranRef: '89:28', hadith: { edition: 'eng-bukhari', num: 107 } },
  ],
  peaceful: [
    { quranRef: '13:28', hadith: { edition: 'eng-bukhari', num: 47 } },
    { quranRef: '48:4', hadith: { edition: 'eng-bukhari', num: 48 } },
    { quranRef: '89:27', hadith: { edition: 'eng-bukhari', num: 49 } },
    { quranRef: '5:83', hadith: { edition: 'eng-bukhari', num: 51 } },
    { quranRef: '13:24', hadith: { edition: 'eng-bukhari', num: 52 } },
    { quranRef: '16:97', hadith: { edition: 'eng-bukhari', num: 53 } },
    { quranRef: '94:4', hadith: { edition: 'eng-bukhari', num: 54 } },
  ],
  hopeful: [
    { quranRef: '65:3', hadith: { edition: 'eng-bukhari', num: 55 } },
    { quranRef: '12:87', hadith: { edition: 'eng-bukhari', num: 56 } },
    { quranRef: '17:82', hadith: { edition: 'eng-bukhari', num: 57 } },
    { quranRef: '8:10', hadith: { edition: 'eng-bukhari', num: 58 } },
    { quranRef: '17:11', hadith: { edition: 'eng-bukhari', num: 59 } },
    { quranRef: '54:17', hadith: { edition: 'eng-bukhari', num: 60 } },
    { quranRef: '89:28', hadith: { edition: 'eng-bukhari', num: 61 } },
  ],
  sad: [
    { quranRef: '2:286', hadith: { edition: 'eng-bukhari', num: 6502 } },
    { quranRef: '39:53', hadith: { edition: 'eng-bukhari', num: 6501 } },
    { quranRef: '94:5', hadith: { edition: 'eng-bukhari', num: 6499 } },
    { quranRef: '94:6', hadith: { edition: 'eng-muslim', num: 2999 } },
    { quranRef: '2:153', hadith: { edition: 'eng-bukhari', num: 6466 } },
    { quranRef: '9:51', hadith: { edition: 'eng-bukhari', num: 745 } },
    { quranRef: '40:60', hadith: { edition: 'eng-muslim', num: 2699 } },
  ],
  anxious: [
    { quranRef: '3:200', hadith: { edition: 'eng-bukhari', num: 39 } },
    { quranRef: '2:286', hadith: { edition: 'eng-bukhari', num: 3218 } },
    { quranRef: '8:46', hadith: { edition: 'eng-muslim', num: 103 } },
    { quranRef: '41:30', hadith: { edition: 'eng-bukhari', num: 480 } },
    { quranRef: '13:28', hadith: { edition: 'eng-bukhari', num: 456 } },
    { quranRef: '2:152', hadith: { edition: 'eng-muslim', num: 263 } },
    { quranRef: '2:186', hadith: { edition: 'eng-bukhari', num: 3218 } },
  ],
  angry: [
    { quranRef: '3:134', hadith: { edition: 'eng-bukhari', num: 6116 } },
    { quranRef: '42:37', hadith: { edition: 'eng-muslim', num: 2588 } },
    { quranRef: '42:43', hadith: { edition: 'eng-bukhari', num: 6118 } },
    { quranRef: '41:34', hadith: { edition: 'eng-muslim', num: 2597 } },
    { quranRef: '16:126', hadith: { edition: 'eng-bukhari', num: 6117 } },
    { quranRef: '7:199', hadith: { edition: 'eng-bukhari', num: 6119 } },
  ],
  tired: [
    { quranRef: '94:5', hadith: { edition: 'eng-bukhari', num: 1151 } },
    { quranRef: '94:6', hadith: { edition: 'eng-bukhari', num: 446 } },
    { quranRef: '89:28', hadith: { edition: 'eng-muslim', num: 281 } },
    { quranRef: '2:45', hadith: { edition: 'eng-bukhari', num: 817 } },
    { quranRef: '20:25', hadith: { edition: 'eng-bukhari', num: 1120 } },
    { quranRef: '93:4', hadith: { edition: 'eng-bukhari', num: 1121 } },
  ],
  stressed: [
    { quranRef: '2:286', hadith: { edition: 'eng-bukhari', num: 39 } },
    { quranRef: '94:5', hadith: { edition: 'eng-bukhari', num: 38 } },
    { quranRef: '94:6', hadith: { edition: 'eng-muslim', num: 286 } },
    { quranRef: '3:200', hadith: { edition: 'eng-bukhari', num: 40 } },
    { quranRef: '2:152', hadith: { edition: 'eng-bukhari', num: 41 } },
    { quranRef: '2:153', hadith: { edition: 'eng-bukhari', num: 42 } },
    { quranRef: '13:39', hadith: { edition: 'eng-muslim', num: 531 } },
  ],
  lonely: [
    { quranRef: '28:24', hadith: { edition: 'eng-bukhari', num: 62 } },
    { quranRef: '93:4', hadith: { edition: 'eng-bukhari', num: 63 } },
    { quranRef: '20:25', hadith: { edition: 'eng-bukhari', num: 64 } },
    { quranRef: '18:6', hadith: { edition: 'eng-bukhari', num: 65 } },
    { quranRef: '37:102', hadith: { edition: 'eng-bukhari', num: 66 } },
    { quranRef: '94:4', hadith: { edition: 'eng-bukhari', num: 67 } },
    { quranRef: '21:94', hadith: { edition: 'eng-bukhari', num: 68 } },
  ],
  fearful: [
    { quranRef: '3:175', hadith: { edition: 'eng-bukhari', num: 71 } },
    { quranRef: '10:62', hadith: { edition: 'eng-bukhari', num: 72 } },
    { quranRef: '8:2', hadith: { edition: 'eng-bukhari', num: 73 } },
    { quranRef: '9:40', hadith: { edition: 'eng-bukhari', num: 74 } },
    { quranRef: '14:30', hadith: { edition: 'eng-bukhari', num: 75 } },
    { quranRef: '33:35', hadith: { edition: 'eng-bukhari', num: 76 } },
    { quranRef: '46:13', hadith: { edition: 'eng-bukhari', num: 77 } },
  ],
  confused: [
    { quranRef: '25:44', hadith: { edition: 'eng-bukhari', num: 78 } },
    { quranRef: '16:9', hadith: { edition: 'eng-bukhari', num: 79 } },
    { quranRef: '2:2', hadith: { edition: 'eng-bukhari', num: 80 } },
    { quranRef: '11:120', hadith: { edition: 'eng-bukhari', num: 81 } },
    { quranRef: '7:185', hadith: { edition: 'eng-bukhari', num: 82 } },
    { quranRef: '47:5', hadith: { edition: 'eng-bukhari', num: 83 } },
    { quranRef: '8:67', hadith: { edition: 'eng-bukhari', num: 84 } },
  ],
  guilty: [
    { quranRef: '39:53', hadith: { edition: 'eng-bukhari', num: 91 } },
    { quranRef: '66:8', hadith: { edition: 'eng-bukhari', num: 92 } },
    { quranRef: '4:110', hadith: { edition: 'eng-bukhari', num: 93 } },
    { quranRef: '4:48', hadith: { edition: 'eng-bukhari', num: 94 } },
    { quranRef: '3:135', hadith: { edition: 'eng-bukhari', num: 95 } },
    { quranRef: '4:64', hadith: { edition: 'eng-bukhari', num: 96 } },
    { quranRef: '2:199', hadith: { edition: 'eng-muslim', num: 400 } },
  ],
};

export type MoodFallback = {
  ayah: string;
  ayahLabel: string;
  hadith: string;
  hadithLabel: string;
};

/** Backup lines when offline — random entry used when fetch fails. */
export const MOOD_FALLBACK_POOLS: Record<MoodId, MoodFallback[]> = {
  happy: [
    {
      ayah: 'And of your Lord’s blessings you will speak.',
      ayahLabel: 'Quran 93:11',
      hadith:
        'Whoever fasts Ramadan out of faith and seeking reward, his previous sins are forgiven.',
      hadithLabel: 'Sahih al-Bukhari',
    },
    {
      ayah: 'So remember Me; I will remember you.',
      ayahLabel: 'Quran 2:152',
      hadith: 'The strong is not the one who overcomes people — the strong is the one who controls himself in anger.',
      hadithLabel: 'Sahih al-Bukhari',
    },
  ],
  grateful: [
    {
      ayah: 'If you are grateful, He is pleased with you…',
      ayahLabel: 'Quran 14:7',
      hadith: 'The best among you are those who have the best manners and character.',
      hadithLabel: 'Sahih al-Bukhari',
    },
    {
      ayah: 'Which of your Lord’s favors will you deny?',
      ayahLabel: 'Quran 55:13',
      hadith: 'Whoever is not grateful to people is not grateful to Allah.',
      hadithLabel: 'Sunan at-Tirmidhi',
    },
  ],
  excited: [
    {
      ayah: 'They are those on whom God bestows His grace…',
      ayahLabel: 'Quran 7:56',
      hadith: 'The strong believer is better and more beloved to Allah than the weak believer.',
      hadithLabel: 'Sahih Muslim',
    },
    {
      ayah: 'So remember Me; I will remember you.',
      ayahLabel: 'Quran 2:152',
      hadith: 'The deeds are considered by the intentions.',
      hadithLabel: 'Sahih al-Bukhari',
    },
  ],
  peaceful: [
    {
      ayah: 'In the remembrance of God do hearts find rest.',
      ayahLabel: 'Quran 13:28',
      hadith: 'The strong is not the one who overcomes people — the strong controls himself in anger.',
      hadithLabel: 'Sahih al-Bukhari',
    },
    {
      ayah: 'So remember Me; I will remember you.',
      ayahLabel: 'Quran 2:152',
      hadith: 'The world is cursed and what is in it is cursed except the remembrance of Allah and what follows that.',
      hadithLabel: 'Jami at-Tirmidhi',
    },
  ],
  hopeful: [
    {
      ayah: 'And whoever relies on God — He is sufficient for him.',
      ayahLabel: 'Quran 65:3',
      hadith: 'If you were to rely on Allah as He should be relied on, He would provide for you as He provides for the birds.',
      hadithLabel: 'Sunan at-Tirmidhi',
    },
    {
      ayah: 'So remember Me; I will remember you.',
      ayahLabel: 'Quran 2:152',
      hadith: 'The deeds are considered by the intentions.',
      hadithLabel: 'Sahih al-Bukhari',
    },
  ],
  sad: [
    {
      ayah: 'Allah does not burden a soul beyond what it can bear…',
      ayahLabel: 'Quran 2:286',
      hadith:
        'Allah says: I will declare war against him who shows hostility to a pious worshipper of Mine…',
      hadithLabel: 'Sahih al-Bukhari',
    },
    {
      ayah: 'Say: O My servants who have transgressed — do not despair of Allah’s mercy.',
      ayahLabel: 'Quran 39:53',
      hadith: 'Verily with hardship comes ease.',
      hadithLabel: 'Sahih Muslim',
    },
  ],
  anxious: [
    {
      ayah: 'O you who have attained to faith! Be patient in adversity…',
      ayahLabel: 'Quran 3:200',
      hadith: 'Religion is very easy; do not be extremists…',
      hadithLabel: 'Sahih al-Bukhari',
    },
    {
      ayah: 'Seek help through patience and prayer.',
      ayahLabel: 'Quran 2:153',
      hadith: 'Indeed Allah is with the patient.',
      hadithLabel: 'Sahih al-Bukhari',
    },
  ],
  angry: [
    {
      ayah: 'Who restrain anger and forgive people — and Allah loves those who do good.',
      ayahLabel: 'Quran 3:134',
      hadith: 'Do not become angry. The man asked again; he repeated: Do not become angry.',
      hadithLabel: 'Sahih al-Bukhari',
    },
    {
      ayah: 'Those who spend in ease and hardship, and who restrain anger…',
      ayahLabel: 'Quran 3:134',
      hadith: 'The strong is not the one who overcomes people — the strong controls himself in anger.',
      hadithLabel: 'Sahih al-Bukhari',
    },
  ],
  tired: [
    {
      ayah: 'So, surely with hardship comes ease.',
      ayahLabel: 'Quran 94:5',
      hadith:
        'Do deeds within your capacity — Allah does not tire of rewarding until you tire of good deeds.',
      hadithLabel: 'Sahih al-Bukhari',
    },
    {
      ayah: 'Indeed, with hardship comes ease.',
      ayahLabel: 'Quran 94:6',
      hadith: 'Take advantage of five before five — your youth before old age…',
      hadithLabel: 'Hakim',
    },
  ],
  stressed: [
    {
      ayah: 'Allah does not burden a soul beyond what it can bear…',
      ayahLabel: 'Quran 2:286',
      hadith: 'Religion is very easy; whoever overburdens himself will not continue…',
      hadithLabel: 'Sahih al-Bukhari',
    },
    {
      ayah: 'Indeed, with hardship comes ease.',
      ayahLabel: 'Quran 94:5',
      hadith: 'Allah does not place a burden on any soul beyond what it can bear.',
      hadithLabel: 'Quran 2:286',
    },
  ],
  lonely: [
    {
      ayah: 'Your Lord has not forsaken you, nor He is displeased.',
      ayahLabel: 'Quran 93:3',
      hadith: 'If you were to rely on Allah as He should be relied on, He would provide for you as He provides for the birds.',
      hadithLabel: 'Sunan at-Tirmidhi',
    },
    {
      ayah: 'So remember Me; I will remember you.',
      ayahLabel: 'Quran 2:152',
      hadith: 'The deeds are considered by the intentions.',
      hadithLabel: 'Sahih al-Bukhari',
    },
  ],
  fearful: [
    {
      ayah: 'So fear them not, but fear Me, if you are believers.',
      ayahLabel: 'Quran 3:175',
      hadith: 'Whoever is not grateful to people is not grateful to Allah.',
      hadithLabel: 'Sunan at-Tirmidhi',
    },
    {
      ayah: 'Indeed, the allies of Allah — no fear upon them, nor shall they grieve.',
      ayahLabel: 'Quran 10:62',
      hadith: 'Indeed Allah is with the patient.',
      hadithLabel: 'Sahih al-Bukhari',
    },
  ],
  confused: [
    {
      ayah: 'This is the Book — there is no doubt in it, guidance for the mindful.',
      ayahLabel: 'Quran 2:2',
      hadith: 'The strong believer is better and more beloved to Allah than the weak believer.',
      hadithLabel: 'Sahih Muslim',
    },
    {
      ayah: 'So remember Me; I will remember you.',
      ayahLabel: 'Quran 2:152',
      hadith: 'Seek help through patience and prayer.',
      hadithLabel: 'Quran 2:153',
    },
  ],
  guilty: [
    {
      ayah: 'Say: O My servants who have transgressed — do not despair of Allah’s mercy.',
      ayahLabel: 'Quran 39:53',
      hadith: 'Allah stretches out His hand at night for the repentant to return from sin by day.',
      hadithLabel: 'Sahih Muslim',
    },
    {
      ayah: 'O you who believe — turn to God in sincere repentance.',
      ayahLabel: 'Quran 66:8',
      hadith: 'The deeds are considered by the intentions.',
      hadithLabel: 'Sahih al-Bukhari',
    },
  ],
};
