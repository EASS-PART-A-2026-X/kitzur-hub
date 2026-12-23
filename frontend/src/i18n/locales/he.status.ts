/**
 * Hebrew strings of the system status page, kept apart so `he.ts` stays small.
 */
const status = {
  title: "מצב המערכת",
  intro:
    "הדף בודק את השירותים כל {{seconds}} שניות. כשמשהו נופל, רואים כאן מה קרה ואיך המערכת מתאוששת.",
  back: "חזרה לדף הבית",
  checkedAt: "נבדק ב-",
  verdict: {
    up: "הכל עובד",
    degraded: "המערכת עמוסה",
    down: "חלק מהמערכת לא זמין כרגע",
    unknown: "בודקים את המערכת",
  },
  guide: {
    up: "כל השירותים פועלים כרגיל. אפשר להעלות הרצאות, לשאול שאלות, לתרגל ולהיבחן.",
    degraded:
      "המערכת מטפלת בהרבה בקשות במקביל, אז שאלות וסיכומים עשויים להמתין בתור. אפשר להמשיך ללמוד כרגיל או לנסות שוב בעוד כמה שניות.",
    aiDown:
      "אפשר לצפות בהרצאות, במשימות ובחומרים כרגיל, אבל שאלות, סיכומים ויצירת תרגול לא זמינים כרגע. נסו שוב עוד מעט.",
    down: "השרת לא עונה כרגע, ולכן הדפים לא נטענים. המתינו כמה שניות ונסו לרענן את הדף.",
    unknown: "בודקים את מצב השירותים. אם ההודעה לא נעלמת, נסו לרענן את הדף בעוד כמה שניות.",
  },
  navLink: "מצב המערכת",
  tiles: {
    backend: "שרת",
    ai: "שירות AI",
    jobs: "תור העבודות",
  },
  state: {
    up: "פועל",
    degraded: "עמוס",
    down: "לא זמין",
    unknown: "לא ידוע",
  },
  bootedAt: "הופעל ב-",
  queue: {
    workers: "תהליכים",
    queued: "בתור",
    running: "רצים",
    oldestWait: "ההמתנה הארוכה",
    seconds: "{{count}} שנ׳",
  },
  timeline: {
    title: "ציר ההתאוששות",
    empty: "הכל שקט. לא נרשמו תקלות מאז שהדף נפתח.",
    live: "קורה עכשיו",
    closed: "נסגר",
    label: "תקלה {{id}}",
  },
  step: {
    backend_down: "השרת לא עונה",
    backend_restarted: "השרת הופעל מחדש",
    backend_back: "השרת חזר",
    jobs_recovered_one: "עבודה אחת שוחזרה",
    jobs_recovered_two: "שתי עבודות שוחזרו",
    jobs_recovered_other: "{{count}} עבודות שוחזרו",
    ai_down: "שירות ה-AI לא עונה",
    ai_back: "שירות ה-AI חזר",
    queue_full: "התור מלא",
    queue_drained: "התור התפנה",
    all_healthy: "הכל תקין",
  },
} as const;

export default status;
