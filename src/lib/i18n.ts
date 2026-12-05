"use client";

import { useSyncExternalStore, useCallback } from "react";

export type DashboardLocale = "en" | "hi" | "ta";

export const LOCALE_OPTIONS: Array<{ id: DashboardLocale; label: string; short: string }> = [
  { id: "en", label: "English", short: "EN" },
  { id: "hi", label: "हिन्दी", short: "हिं" },
  { id: "ta", label: "தமிழ்", short: "த" },
];

type TranslationKeys = {
  menu: string;
  personal: string;
  navDashboard: string;
  navChannels: string;
  navSettings: string;
  navAdmin: string;
  sarvamUsage: string;
  checkReadiness: string;
  liveViaObs: string;
  statusReady: string;
  statusLive: string;
  statusError: string;
  reconnectingRelay: string;
  overview: string;
  dashboard: string;
  totalUsage: string;
  hoursTranslated: string;
  spent: string;
  exportData: string;
  activePipeline: string;
  realtimeChain: string;
  chunksPerSec: string;
  duration: string;
  apiCost: string;
  chunks: string;
  languages: string;
  latency: string;
  droppedLabel: string;
  streamingLive: string;
  readyToStream: string;
  notConfigured: string;
  analyticsTitle: string;
  analyticsSubtitle: string;
  totalChunks: string;
  languagesUsed: string;
  sessionTimeline: string;
  noSessionsYet: string;
  costSavingsTitle: string;
  costSavingsSubtitle: string;
  humanRateLabel: string;
  estimatedSavings: string;
  sarvamSpend: string;
  humanBaseline: string;
  pastSessions: string;
  noPastSessions: string;
  finalTranscript: string;
  noSpeechDetected: string;
  transcription: string;
  liveOutputBuffer: string;
  transcriptEmpty: string;
};

const DICTIONARY: Record<DashboardLocale, TranslationKeys> = {
  en: {
    menu: "Menu",
    personal: "Personal",
    navDashboard: "Dashboard",
    navChannels: "Channels",
    navSettings: "Settings",
    navAdmin: "Admin Portal",
    sarvamUsage: "Sarvam Usage",
    checkReadiness: "Check Readiness",
    liveViaObs: "Live via OBS",
    statusReady: "Ready",
    statusLive: "Live",
    statusError: "Error",
    reconnectingRelay: "Reconnecting relay…",
    overview: "Overview",
    dashboard: "Dashboard",
    totalUsage: "Total usage",
    hoursTranslated: "translated",
    spent: "spent",
    exportData: "Export Data",
    activePipeline: "Active Pipeline",
    realtimeChain: "Real-time processing chain",
    chunksPerSec: "chunks/sec",
    duration: "Duration",
    apiCost: "API Cost",
    chunks: "Chunks",
    languages: "Languages",
    latency: "Latency",
    droppedLabel: "dropped",
    streamingLive: "Streaming live",
    readyToStream: "Ready to stream",
    notConfigured: "Not configured",
    analyticsTitle: "Usage & Savings",
    analyticsSubtitle: "Computed from your recorded streaming sessions",
    totalChunks: "Total Chunks",
    languagesUsed: "Languages Used",
    sessionTimeline: "Recent Session Timeline",
    noSessionsYet: "Complete your first stream to populate session analytics.",
    costSavingsTitle: "Cost-Savings Estimator",
    costSavingsSubtitle: "Compare Sarvam pipeline spend against a live human interpreter rate",
    humanRateLabel: "Human interpreter rate (₹/hr)",
    estimatedSavings: "Estimated Savings",
    sarvamSpend: "Sarvam API Spend",
    humanBaseline: "Human Interpreter Baseline",
    pastSessions: "Past Sessions",
    noPastSessions: "No past sessions yet. Start streaming to see history.",
    finalTranscript: "Final Transcript",
    noSpeechDetected: "No speech detected during this session.",
    transcription: "Transcription",
    liveOutputBuffer: "Live output buffer",
    transcriptEmpty: "Transcript will appear here when you go live",
  },
  hi: {
    menu: "मेनू",
    personal: "व्यक्तिगत",
    navDashboard: "डैशबोर्ड",
    navChannels: "चैनल",
    navSettings: "सेटिंग्स",
    navAdmin: "एडमिन पोर्टल",
    sarvamUsage: "सर्वम उपयोग",
    checkReadiness: "तैयारी जांचें",
    liveViaObs: "OBS द्वारा लाइव",
    statusReady: "तैयार",
    statusLive: "लाइव",
    statusError: "त्रुटि",
    reconnectingRelay: "रिले पुनः जुड़ रहा है…",
    overview: "अवलोकन",
    dashboard: "डैशबोर्ड",
    totalUsage: "कुल उपयोग",
    hoursTranslated: "अनुवादित",
    spent: "खर्च",
    exportData: "डेटा निर्यात",
    activePipeline: "सक्रिय पाइपलाइन",
    realtimeChain: "रियल-टाइम प्रोसेसिंग श्रृंखला",
    chunksPerSec: "चंक्स/सेकंड",
    duration: "अवधि",
    apiCost: "एपीआई लागत",
    chunks: "चंक्स",
    languages: "भाषाएँ",
    latency: "विलंब",
    droppedLabel: "ड्रॉप",
    streamingLive: "लाइव स्ट्रीमिंग",
    readyToStream: "स्ट्रीम के लिए तैयार",
    notConfigured: "कॉन्फ़िगर नहीं",
    analyticsTitle: "उपयोग और बचत",
    analyticsSubtitle: "आपके रिकॉर्ड किए गए स्ट्रीमिंग सत्रों से गणना",
    totalChunks: "कुल चंक्स",
    languagesUsed: "उपयोग की गई भाषाएँ",
    sessionTimeline: "हालिया सत्र टाइमलाइन",
    noSessionsYet: "सत्र विश्लेषण देखने के लिए अपनी पहली स्ट्रीम पूरी करें।",
    costSavingsTitle: "लागत बचत कैलकुलेटर",
    costSavingsSubtitle: "लाइव मानव अनुवादक दर की तुलना में सर्वम एपीआई खर्च",
    humanRateLabel: "मानव अनुवादक दर (₹/घंटा)",
    estimatedSavings: "अनुमानित बचत",
    sarvamSpend: "सर्वम एपीआई खर्च",
    humanBaseline: "मानव अनुवादक आधार",
    pastSessions: "पिछले सत्र",
    noPastSessions: "अभी तक कोई पिछला सत्र नहीं है। इतिहास देखने के लिए स्ट्रीम शुरू करें।",
    finalTranscript: "अंतिम प्रतिलेख",
    noSpeechDetected: "इस सत्र के दौरान कोई वाणी नहीं मिली।",
    transcription: "प्रतिलेखन",
    liveOutputBuffer: "लाइव आउटपुट बफ़र",
    transcriptEmpty: "लाइव जाने पर प्रतिलेख यहाँ दिखाई देगा",
  },
  ta: {
    menu: "பட்டியல்",
    personal: "தனிப்பட்டவை",
    navDashboard: "டாஷ்போர்டு",
    navChannels: "சேனல்கள்",
    navSettings: "அமைப்புகள்",
    navAdmin: "நிர்வாக தளம்",
    sarvamUsage: "Sarvam பயன்பாடு",
    checkReadiness: "தயார்நிலை சரிபார்",
    liveViaObs: "OBS வழியாக நேரலை",
    statusReady: "தயார்",
    statusLive: "நேரலை",
    statusError: "பிழை",
    reconnectingRelay: "ரிலே மீண்டும் இணைகிறது…",
    overview: "மேலோட்டம்",
    dashboard: "டாஷ்போர்டு",
    totalUsage: "மொத்த பயன்பாடு",
    hoursTranslated: "மொழிபெயர்ப்பு",
    spent: "செலவு",
    exportData: "தரவை ஏற்றுமதி செய்",
    activePipeline: "செயலில் உள்ள பைப்லைன்",
    realtimeChain: "நேரடி செயலாக்க சங்கிலி",
    chunksPerSec: "பகுதிகள்/வினாடி",
    duration: "கால அளவு",
    apiCost: "API செலவு",
    chunks: "பகுதிகள்",
    languages: "மொழிகள்",
    latency: "தாமதம்",
    droppedLabel: "கைவிடப்பட்டது",
    streamingLive: "நேரலை ஸ்ட்ரீமிங்",
    readyToStream: "ஸ்ட்ரீமிற்கு தயார்",
    notConfigured: "அமைக்கப்படவில்லை",
    analyticsTitle: "பயன்பாடு & சேமிப்பு",
    analyticsSubtitle: "பதிவுசெய்யப்பட்ட ஸ்ட்ரீமிங் அமர்வுகளிலிருந்து கணக்கிடப்பட்டது",
    totalChunks: "மொத்த பகுதிகள்",
    languagesUsed: "பயன்படுத்திய மொழிகள்",
    sessionTimeline: "சமீபத்திய அமர்வு காலவரிசை",
    noSessionsYet: "பகுப்பாய்வைக் காண உங்கள் முதல் ஸ்ட்ரீமை முடிக்கவும்.",
    costSavingsTitle: "செலவு சேமிப்பு கணிப்பான்",
    costSavingsSubtitle: "மனித மொழிபெயர்ப்பாளர் கட்டணத்துடன் Sarvam செலவை ஒப்பிடுக",
    humanRateLabel: "மனித மொழிபெயர்ப்பாளர் கட்டணம் (₹/மணி)",
    estimatedSavings: "மதிப்பிடப்பட்ட சேமிப்பு",
    sarvamSpend: "Sarvam API செலவு",
    humanBaseline: "மனித மொழிபெயர்ப்பாளர் மதிப்பீடு",
    pastSessions: "முந்தைய அமர்வுகள்",
    noPastSessions: "முந்தைய அமர்வுகள் இல்லை. வரலாற்றைக் காண ஸ்ட்ரீம் செய்யவும்.",
    finalTranscript: "இறுதி உரை",
    noSpeechDetected: "இந்த அமர்வில் பேச்சு எதுவும் கண்டறியப்படவில்லை.",
    transcription: "உரை மாற்றம்",
    liveOutputBuffer: "நேரலை வெளியீட்டு இடையகம்",
    transcriptEmpty: "நீங்கள் நேரலை செல்லும்போது உரை இங்கே தோன்றும்",
  },
};

const STORAGE_KEY = "vaani_ui_locale";
const listeners = new Set<() => void>();

function readLocale(): DashboardLocale {
  if (typeof window === "undefined") return "en";
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === "en" || saved === "hi" || saved === "ta") return saved;
  } catch {
    // ignore
  }
  return "en";
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function setDashboardLocale(locale: DashboardLocale): void {
  try {
    localStorage.setItem(STORAGE_KEY, locale);
  } catch {
    // ignore
  }
  listeners.forEach((l) => l());
}

export function useDashboardLocale() {
  const locale = useSyncExternalStore(subscribe, readLocale, () => "en" as DashboardLocale);
  const setLocale = useCallback((next: DashboardLocale) => {
    setDashboardLocale(next);
  }, []);
  return {
    locale,
    setLocale,
    t: DICTIONARY[locale],
  };
}
