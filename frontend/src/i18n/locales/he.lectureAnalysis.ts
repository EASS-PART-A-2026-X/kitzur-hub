/**
 * Hebrew strings of a lecture's analysis: the Summary & Radar tab, the Analyze button, its live
 * progress and the re-run confirmation, kept apart so `he.ts` stays small.
 */
const lectureAnalysis = {
  tabs: {
    analysis: "סיכום ורדאר",
    transcript: "תמלול",
  },
  tabsLabel: "תצוגת ההרצאה",
  analyze: "נתח הרצאה",
  reanalyze: "ניתוח מחדש",
  ctaTitle: "ההרצאה עוד לא נותחה",
  ctaBody:
    "הניתוח כותב סיכום לפי ציר הזמן, מסמן מה המרצה רמז שיהיה במבחן, יוצר כרטיסיות תרגול ומחלץ משימות.",
  busy: "ההרצאה כבר בניתוח. התוצאות יופיעו כאן כשהוא יסתיים.",
  progressTitle: "מנתחים את ההרצאה",
  failed: "ניתוח ההרצאה נכשל. אפשר לנסות שוב.",
  rerunTitle: "ניתוח מחדש של ההרצאה",
  rerunConfirm:
    "הסיכום, רדאר המבחן, כרטיסיות שעוד לא תורגלו ומשימות שטרם התחלתם יוחלפו בתוצאות חדשות. פריטים שכבר עבדתם עליהם יישארו כפי שהם.",
  cards_one: "נוצרה כרטיסיית תרגול אחת להרצאה זו",
  cards_two: "נוצרו שתי כרטיסיות תרגול להרצאה זו",
  cards_other: "נוצרו {{count}} כרטיסיות תרגול להרצאה זו",
  summary: "סיכום ההרצאה",
  timeline: "ציר הזמן",
  radar: "זה יהיה במבחן",
  radarEmpty: "בהרצאה הזו לא נמצאו רמזים למבחן.",
  tasksTitle: "משימות שזוהו בהרצאה",
  tasksAllLink: "לכל המשימות",
  taskDismiss: "הסרה",
  taskDismissLabel: "הסרת המשימה {{title}}",
  taskDismissed: "המשימה הוסרה מרשימת המשימות.",
  loader: {
    stepsLabel: "שלבי ניתוח ההרצאה",
    queued: "ממתין בתור (מיקום {{position}})",
    retrying: "תקלה זמנית, מנסים שוב...",
    chunksHeading: "התקדמות חלקי ההרצאה ({{done}} מתוך {{total}})",
    chunkRatio: "{{done}} / {{total}}",
    chunkLabel: "חלק {{index}}",
    chunkDone: "הושלם",
    chunkWaiting: "ממתין",
    charsCount: "{{count}} תווים",
    charsShort: "תווים",
    merging: "מאחד את {{total}} החלקים לסיכום רציף...",
    stages: {
      radar: "רדאר מבחנים",
      summary: "קריאה וסיכום",
      cards: "כרטיסיות תרגול",
      tasks: "חילוץ משימות",
    },
    stageActive: {
      radar: "סורק רמזים למבחן בתמלול...",
      summary: "קורא ומסכם את חלקי ההרצאה...",
      cards: "כותב כרטיסיות תרגול אמריקאיות...",
      tasks: "מחפש משימות והגשות שהמרצה הזכיר...",
    },
    stageFacts: {
      radarHits_zero: "לא נמצאו רמזים",
      radarHits_one: "רמז אחד למבחן",
      radarHits_other: "{{count}} רמזים למבחן",
      summaryDone: "הסיכום מוכן",
      cardsDone: "כרטיסיות מוכנות",
      tasksFound_zero: "לא נמצאו משימות",
      tasksFound_one: "משימה אחת נוספה",
      tasksFound_other: "{{count}} משימות נוספו",
      segmentsCount: "{{count}} מקטעים",
    },
    panel: {
      radar: {
        title: "סורקים את ההרצאה לרמזים למבחן",
        body: "מחפשים מה המרצה הדגיש, חזר עליו או אמר שיופיע במבחן.",
        bodySegments: "עוברים על {{segments}} מקטעים ומחפשים מה המרצה הדגיש או אמר שיופיע במבחן.",
      },
      summary: {
        title: "קוראים ומסכמים את ההרצאה",
        body: "כותבים סיכום מסודר לפי ציר הזמן של ההרצאה.",
      },
      merge: {
        title: "כותבים את הסיכום הסופי",
        body: "כל {{total}} החלקים סוכמו. עכשיו מאחדים אותם לסיכום אחד רציף.",
        vessel: "סיכום סופי",
        chunksDone: "חלקים שסוכמו",
      },
      cards: {
        title: "יוצרים כרטיסיות תרגול",
        body: "הופכים את עיקרי ההרצאה לשאלות אמריקאיות, כדי שתוכלו לתרגל מיד.",
      },
      tasks: {
        title: "מחלצים משימות מההרצאה",
        body: "מחפשים תרגילים, הגשות ומועדים שהמרצה הזכיר.",
      },
    },
  },
  signals: {
    explicit_exam: "נאמר שיופיע במבחן",
    emphasis: "הודגש במיוחד",
    common_trap: "טעות נפוצה",
    student_qa: "שאלה מהכיתה",
  },
  jump: "▶ {{time}}",
  jumpLabel: "מעבר לתמלול בדקה {{time}}",
} as const;

export default lectureAnalysis;
