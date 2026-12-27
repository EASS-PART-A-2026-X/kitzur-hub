/**
 * Hebrew strings of the AI mode switch in the side column.
 */
const aiMode = {
  label: "מצב AI",
  modes: {
    live: "AI חי",
    offline: "הדגמה אופליין",
  },
  demoOnly: "מצב הדגמה: התשובות הן דוגמאות.",
  unavailable: "שירות ה-AI לא זמין כרגע",
} as const;

export default aiMode;
