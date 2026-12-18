import type { Behavior, Classification, Emotion, Lang, Text } from "../../shared/types";

/** UI language. Arabic first; English for judges and testers. */

let current: Lang = (() => {
  try {
    const saved = localStorage.getItem("lc.lang");
    if (saved === "ar" || saved === "en") return saved;
  } catch {
    /* storage may be unavailable */
  }
  return "ar";
})();

const listeners = new Set<(l: Lang) => void>();

export function lang(): Lang {
  return current;
}

export function setLang(l: Lang) {
  current = l;
  try {
    localStorage.setItem("lc.lang", l);
  } catch {
    /* ignore */
  }
  document.documentElement.lang = l;
  document.documentElement.dir = l === "ar" ? "rtl" : "ltr";
  listeners.forEach((fn) => fn(l));
}

export function onLang(fn: (l: Lang) => void) {
  listeners.add(fn);
}

export function tx(t: Text | undefined): string {
  if (!t) return "";
  return t[current] || t.en;
}

const S = {
  newInvestigation: { ar: "تحقيق جديد", en: "New investigation" },
  quickInterrogation: { ar: "جرّب الاستجواب بالذكاء الاصطناعي", en: "Try the AI interrogation" },
  music: { ar: "الموسيقى", en: "Music" },
  archive: { ar: "الأرشيف", en: "The archive" },
  archiveKicker: { ar: "كتاب الجد", en: "The grandfather's book" },
  archiveTitle: { ar: "الأرشيف المصري", en: "The Egyptian Archive" },
  archiveNote: { ar: "سبع قضايا حقيقية. الأولى مفتوحة، والباقي مختوم لحد دلوقتي.", en: "Seven real cases. The first is open; the rest are still sealed." },
  openCase: { ar: "افتح القضية", en: "Open the case" },
  comingSoon: { ar: "قريبًا", en: "Coming soon" },
  caseWord: { ar: "القضية", en: "Case" },
  playable: { ar: "متاحة", en: "Playable" },
  back: { ar: "رجوع", en: "Back" },
  previous: { ar: "السابق", en: "Previous" },
  continue: { ar: "متابعة", en: "Continue" },
  settings: { ar: "الإعدادات", en: "Settings" },
  language: { ar: "English", en: "العربية" },
  caseLabel: { ar: "القضية الأولى", en: "Case 01" },
  tagline: { ar: "التاريخ سايب وراه آثار... والذكاء الاصطناعي بيتتبّعها.", en: "History leaves traces. AI follows them." },
  aiLive: { ar: "الذكاء الاصطناعي: مباشر", en: "AI: live" },
  aiOffline: { ar: "الذكاء الاصطناعي مش متصل دلوقتي، واللعبة شغالة بالردود المسجلة.", en: "AI is offline: the game is using its recorded lines." },
  serverDown: { ar: "الخادم لا يعمل. شغّل npm start", en: "Server not running. Run npm start" },
  clickToPlay: { ar: "اضغط للعب", en: "Click to play" },
  skip: { ar: "تخطي", en: "Skip" },
  next: { ar: "التالي", en: "Next" },
  inspect: { ar: "افحص", en: "Inspect" },
  question: { ar: "استجوب", en: "Question" },
  objectiveFind: { ar: "اعثر على 3 أدلة على الأقل", en: "Find at least 3 pieces of evidence" },
  objectiveQuestion: { ar: "استجوب أمنبانفر عند مدخل القاعة، أو ابحث عن مزيد من الأدلة", en: "Question Amenpanefer at the hall entrance, or keep searching" },
  evidenceCount: { ar: "الأدلة", en: "Evidence" },
  keys: { ar: "W A S D تحرك · الفأرة للنظر · E افحص · Tab الدفتر · F المصباح · Esc إيقاف", en: "WASD move · Mouse look · E inspect · Tab notebook · F lamp · Esc pause" },
  addedToNotebook: { ar: "أُضيف إلى الدفتر", en: "Added to notebook" },
  close: { ar: "إغلاق", en: "Close" },
  backToGame: { ar: "عودة إلى التحقيق", en: "Back to the investigation" },
  reconstruction: { ar: "إعادة بناء", en: "Reconstruction" },
  whyItMatters: { ar: "لماذا يهم", en: "Why it matters" },
  historicalContext: { ar: "السياق التاريخي", en: "Historical context" },
  whatWeSee: { ar: "ما نراه", en: "What we see" },
  sources: { ar: "المصادر", en: "Sources" },
  claims: { ar: "ما تقوله السجلات", en: "What the records say" },
  connections: { ar: "يرتبط بـ", en: "Connects to" },
  notebook: { ar: "دفتر التحقيق", en: "Investigation notebook" },
  notebookEmpty: { ar: "لم تجمع أي دليل بعد.", en: "No evidence collected yet." },
  askThoth: { ar: "اسأل تحوت", en: "Ask Thoth" },
  askThothPlaceholder: { ar: "سؤال عن القضية أو عن عصرها...", en: "A question about the case or its time..." },
  ask: { ar: "اسأل", en: "Ask" },
  legend: { ar: "درجات الثقة في السجل", en: "How strong is the record?" },
  paused: { ar: "متوقف مؤقتًا", en: "Paused" },
  resume: { ar: "استئناف", en: "Resume" },
  quitToMenu: { ar: "القائمة الرئيسية", en: "Main menu" },
  volume: { ar: "الصوت", en: "Volume" },
  voices: { ar: "أصوات الشخصيات (Gemini TTS)", en: "Character voices (Gemini TTS)" },
  sensitivity: { ar: "حساسية الفأرة", en: "Mouse sensitivity" },
  quality: { ar: "جودة الرسوم", en: "Graphics quality" },
  high: { ar: "عالية", en: "High" },
  low: { ar: "منخفضة", en: "Low" },
  interrogationActive: { ar: "استجواب بالذكاء الاصطناعي", en: "AI interrogation active" },
  live: { ar: "مباشر", en: "Live" },
  offlineFallback: { ar: "وضع احتياطي", en: "Offline fallback" },
  dramatized: { ar: "إعادة تمثيل درامية لقضية حقيقية", en: "Dramatised reconstruction of a real case" },
  typeQuestion: { ar: "اكتب سؤالك...", en: "Type your question..." },
  send: { ar: "أرسل", en: "Send" },
  holdToTalk: { ar: "اضغط مطولًا وتكلم", en: "Hold to talk" },
  listening: { ar: "أسمعك...", en: "Listening..." },
  presentEvidence: { ar: "اعرض دليلًا", en: "Present evidence" },
  endExamination: { ar: "إنهاء الاستجواب وكتابة التقرير", en: "End examination and write the report" },
  needMoreTurns: { ar: "اسأله قليلًا قبل أن تنهي", en: "Question him a little more first" },
  mood: { ar: "الحالة", en: "Mood" },
  strategy: { ar: "استراتيجيته الآن", en: "His strategy now" },
  whyThisAnswer: { ar: "لماذا أجاب هكذا؟", en: "Why did he answer this way?" },
  dossier: { ar: "ملف المتهم", en: "Suspect file" },
  kindDocument: { ar: "وثيقة", en: "Document" },
  kindTrace: { ar: "أثر في المكان", en: "Physical trace" },
  record: { ar: "محضر الاستجواب", en: "Examination record" },
  you: { ar: "أنت", en: "You" },
  showing: { ar: "تعرض", en: "Showing" },
  micUnavailable: { ar: "الميكروفون غير متاح. اكتب سؤالك.", en: "Microphone unavailable. Type your question." },
  voiceNeedsLive: { ar: "الأسئلة الصوتية تحتاج الذكاء الاصطناعي المباشر. اكتب سؤالك.", en: "Voice questions need the live AI. Type your question." },
  reportTitle: { ar: "لوحة التحقيق", en: "Investigation board" },
  reportIntro: { ar: "صنّف كل عبارة بحسب ما يستطيع السجل أن يثبته. لا توجد إجابة مفروضة حين لا يكفي الدليل.", en: "Sort each statement by what the record can carry. No verdict is forced where the evidence is thin." },
  unsorted: { ar: "لم تُصنَّف بعد", en: "Not sorted yet" },
  locked: { ar: "خيط لم يُكشف", en: "Lead not uncovered" },
  admissions: { ar: "ما اعترف به", en: "What he admitted" },
  contradictions: { ar: "تناقضات كشفتها", en: "Contradictions you exposed" },
  yourConclusion: { ar: "خلاصتك (اختياري)", en: "Your conclusion (optional)" },
  submitReport: { ar: "سلّم التقرير", en: "Submit the report" },
  sortAllFirst: { ar: "صنّف كل العبارات المكشوفة أولًا", en: "Sort every uncovered statement first" },
  correct: { ar: "يطابق السجل", en: "Matches the record" },
  incorrect: { ar: "السجل يقول غير ذلك", en: "The record says otherwise" },
  continueToEnd: { ar: "إلى الخاتمة", en: "To the ending" },
  backToMenu: { ar: "العودة إلى القائمة", en: "Back to the menu" },
  nextCaseSealed: { ar: "القضية 02 — مختومة", en: "Case 02 — sealed" },
  fictionNote: { ar: "الكاتب الذي تلعب دوره شخصية متخيَّلة. الحوار إعادة تمثيل، والحقائق من مصادر موثقة.", en: "The scribe you play is invented. Dialogue is dramatised; facts come from cited sources." },
  newAdmission: { ar: "اعتراف جديد", en: "New admission" },
  contradictionExposed: { ar: "تناقض مكشوف", en: "Contradiction exposed" },
  unsupportedAccusation: { ar: "اتهام بلا دليل", en: "Accusation without evidence" },
  repetition: { ar: "سؤال مكرر", en: "Repeated question" },
  irrelevantEvidence: { ar: "دليل لا يخص السؤال", en: "Evidence off the point" },
  outOfScope: { ar: "خارج علمه", en: "Outside his knowledge" },
  alreadyShown: { ar: "عرضته من قبل", en: "Already shown" },
  sessionLost: { ar: "انتهت الجلسة على الخادم. استعدنا أدلتك.", en: "The server session ended. Your evidence was restored." },
  lamp: { ar: "المصباح", en: "Lamp" },
  loading: { ar: "جارٍ التحميل...", en: "Loading..." },
} satisfies Record<string, Text>;

export type StringKey = keyof typeof S;
export function t(key: StringKey): string {
  return tx(S[key]);
}

export const CLASS_LABEL: Record<Classification, Text> = {
  DOCUMENTED: { ar: "موثّق", en: "Documented" },
  INFERRED: { ar: "مُستنتَج", en: "Inferred" },
  DISPUTED: { ar: "مُختلَف عليه", en: "Disputed" },
  UNKNOWN: { ar: "غير معروف", en: "Unknown" },
};

export const CLASS_HELP: Record<Classification, Text> = {
  DOCUMENTED: { ar: "مذكور مباشرة في وثيقة أو مرجع موثوق.", en: "Stated directly in a document or reliable reference." },
  INFERRED: { ar: "تفسير معقول مبني على الأدلة المتاحة.", en: "A reasonable reading of the available evidence." },
  DISPUTED: { ar: "رأي أو اتهام تتعارض حوله الآراء.", en: "A claim or reading with competing views." },
  UNKNOWN: { ar: "المصادر المتاحة لا تحسم الإجابة.", en: "The available sources do not settle it." },
};

export const BEHAVIOR_LABEL: Record<Behavior, Text> = {
  denial: { ar: "إنكار", en: "Denial" },
  deflection: { ar: "مراوغة", en: "Deflection" },
  partial_cooperation: { ar: "تعاون جزئي", en: "Partial cooperation" },
  plea: { ar: "استعطاف", en: "Plea" },
  contradiction: { ar: "اعتراض", en: "Pushback" },
  partial_confession: { ar: "اعتراف جزئي", en: "Partial confession" },
  full_admission: { ar: "اعتراف كامل", en: "Full admission" },
  uncertain: { ar: "لا يعرف", en: "Does not know" },
};

export const EMOTION_LABEL: Record<Emotion, Text> = {
  calm: { ar: "هادئ", en: "Calm" },
  guarded: { ar: "متحفّظ", en: "Guarded" },
  defensive: { ar: "دفاعي", en: "Defensive" },
  afraid: { ar: "خائف", en: "Afraid" },
  angry: { ar: "غاضب", en: "Angry" },
  pleading: { ar: "يتوسّل", en: "Pleading" },
  broken: { ar: "منهار", en: "Broken" },
  relieved: { ar: "مرتاح قليلًا", en: "Relieved" },
};

export const STATE_LABEL: Record<string, Text> = {
  fear: { ar: "الخوف", en: "Fear" },
  trust: { ar: "الثقة بك", en: "Trust" },
  resolve: { ar: "العناد", en: "Resolve" },
  suspicion: { ar: "الريبة", en: "Suspicion" },
  cooperation: { ar: "التعاون", en: "Cooperation" },
};
