/**
 * Validated Sarvam TTS (bulbul:v3) speaker registry and helpers.
 *
 * bulbul:v1/v2 voices (e.g. arjun, arvind, amol, amartya, anushka, manisha,
 * vidya) are retired on bulbul:v3 and MUST NOT appear in UI selectors or
 * fallback chains.
 */

export type SpeakerGender = "Male" | "Female";

export type SpeakerOption = {
  id: string;
  label: string;
  gender: SpeakerGender;
  tone: string;
};

export const BULBUL_V3_SPEAKER_IDS = [
  "shubh",
  "aditya",
  "ritu",
  "priya",
  "neha",
  "rahul",
  "pooja",
  "rohan",
  "simran",
  "kavya",
  "amit",
  "dev",
  "ishita",
  "shreya",
  "ratan",
  "varun",
  "manan",
  "sumit",
  "roopa",
  "kabir",
  "aayan",
  "ashutosh",
  "advait",
  "anand",
  "tanya",
  "tarun",
  "sunny",
  "mani",
  "gokul",
  "vijay",
  "shruti",
  "suhani",
  "mohit",
  "kavitha",
  "rehan",
  "soham",
  "rupali",
] as const;

export type BulbulV3Speaker = (typeof BULBUL_V3_SPEAKER_IDS)[number];

export const BULBUL_V3_SPEAKERS: ReadonlySet<string> = new Set(BULBUL_V3_SPEAKER_IDS);

export const FEMALE_SPEAKERS: ReadonlySet<string> = new Set([
  "ritu",
  "priya",
  "neha",
  "pooja",
  "simran",
  "kavya",
  "ishita",
  "shreya",
  "roopa",
  "tanya",
  "shruti",
  "suhani",
  "kavitha",
  "rupali",
]);

/** Curated bulbul:v3 speaker list for Settings, Test Mode, and Per-Channel UI. */
export const SPEAKER_OPTIONS: SpeakerOption[] = [
  { id: "shubh", label: "Shubh — Male (Default)", gender: "Male", tone: "Balanced" },
  { id: "ritu", label: "Ritu — Female (Clear)", gender: "Female", tone: "Clear" },
  { id: "kavya", label: "Kavya — Female (Warm)", gender: "Female", tone: "Warm" },
  { id: "aditya", label: "Aditya — Male (Crisp)", gender: "Male", tone: "Crisp" },
  { id: "priya", label: "Priya — Female (Expressive)", gender: "Female", tone: "Expressive" },
  { id: "rahul", label: "Rahul — Male (Steady)", gender: "Male", tone: "Steady" },
  { id: "tanya", label: "Tanya — Female (Conversational)", gender: "Female", tone: "Conversational" },
  { id: "tarun", label: "Tarun — Male (Energetic)", gender: "Male", tone: "Energetic" },
  { id: "rohan", label: "Rohan — Male (Broadcast)", gender: "Male", tone: "Broadcast" },
  { id: "shreya", label: "Shreya — Female (Soft)", gender: "Female", tone: "Soft" },
  { id: "mani", label: "Mani — Male (Tamil/South)", gender: "Male", tone: "Regional" },
  { id: "vijay", label: "Vijay — Male (Telugu/South)", gender: "Male", tone: "Regional" },
  { id: "soham", label: "Soham — Male (Bengali/East)", gender: "Male", tone: "Regional" },
  { id: "gokul", label: "Gokul — Male (Kannada)", gender: "Male", tone: "Regional" },
  { id: "sunny", label: "Sunny — Male (Malayalam)", gender: "Male", tone: "Regional" },
  { id: "amit", label: "Amit — Male (Gujarati)", gender: "Male", tone: "Regional" },
  { id: "kabir", label: "Kabir — Male (Punjabi)", gender: "Male", tone: "Regional" },
  { id: "kavitha", label: "Kavitha — Female (South)", gender: "Female", tone: "Regional" },
  { id: "rupali", label: "Rupali — Female (Calm)", gender: "Female", tone: "Calm" },
];

export const DEFAULT_SPEAKER: BulbulV3Speaker = "shubh";
export const MIN_PACE = 0.5;
export const MAX_PACE = 2.0;
export const DEFAULT_PACE = 1.0;

export function isValidSpeaker(speaker: unknown): speaker is BulbulV3Speaker {
  return typeof speaker === "string" && BULBUL_V3_SPEAKERS.has(speaker.toLowerCase());
}

export function normalizeSpeaker(speaker: unknown): BulbulV3Speaker | null {
  if (typeof speaker !== "string") return null;
  const trimmed = speaker.trim().toLowerCase();
  return BULBUL_V3_SPEAKERS.has(trimmed) ? (trimmed as BulbulV3Speaker) : null;
}

export function clampPace(pace: number): number {
  if (!Number.isFinite(pace)) return DEFAULT_PACE;
  return Math.round(Math.min(MAX_PACE, Math.max(MIN_PACE, pace)) * 10) / 10;
}

export function isValidPace(pace: unknown): pace is number {
  return typeof pace === "number" && Number.isFinite(pace) && pace >= MIN_PACE && pace <= MAX_PACE;
}

export function resolveChannelVoiceSettings(
  channelConfig: { speaker?: string | null; pace?: number | null } | undefined,
  globalSettings: { speaker?: string; pace?: number },
  registryDefaultSpeaker?: string
): { speaker: string; pace: number } {
  const channelSpeaker = normalizeSpeaker(channelConfig?.speaker);
  const globalSpeaker = normalizeSpeaker(globalSettings.speaker);
  const fallbackSpeaker = normalizeSpeaker(registryDefaultSpeaker) ?? DEFAULT_SPEAKER;

  const speaker = channelSpeaker ?? globalSpeaker ?? fallbackSpeaker;
  const pace =
    channelConfig?.pace != null && Number.isFinite(channelConfig.pace)
      ? clampPace(channelConfig.pace)
      : clampPace(globalSettings.pace ?? DEFAULT_PACE);

  return { speaker, pace };
}
