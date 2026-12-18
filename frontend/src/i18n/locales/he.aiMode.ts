/**
 * Hebrew strings of the AI mode switch in the side column.
 */
const aiMode = {
  label: "מצב AI",
  modes: {
    live: "AI חי",
    offline: "הדגמה אופליין",
  },
  noKey: "אין מפתח OPENROUTER_API_KEY בשרת, לכן אפשר לעבוד רק במצב הדגמה אופליין.",
  unavailable: "שירות ה-AI לא זמין כרגע",
} as const;

export default aiMode;
