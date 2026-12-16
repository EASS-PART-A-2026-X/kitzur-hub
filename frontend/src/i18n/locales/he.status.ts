/**
 * Hebrew strings of the system status page, kept apart so `he.ts` stays small.
 */
const status = {
  title: "מצב המערכת",
  intro:
    "הדף בודק את השירותים כל {{seconds}} שניות. כשמשהו נופל רואים כאן מה קרה, ואיך המערכת חוזרת לעצמה.",
  back: "חזרה לדף הבית",
  checkedAt: "נבדק ב-",
  verdict: {
    up: "הכל פועל",
    degraded: "המערכת עמוסה",
    down: "חלק מהמערכת לא זמין",
    unknown: "בודקים את המערכת",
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
  bootedAt: "עלה ב-",
  queue: {
    workers: "עובדים",
    queued: "בתור",
    running: "בריצה",
    oldestWait: "המתנה הכי ארוכה",
    seconds: "{{count}} שנ׳",
  },
  timeline: {
    title: "ציר ההתאוששות",
    empty:
      "הכל שקט. הריצו את תרגילי הכשל (scripts/check_all.sh drills) ותראו כאן כל שלב בנפילה ובחזרה.",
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
