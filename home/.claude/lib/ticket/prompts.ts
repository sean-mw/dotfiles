export const TICKET = "Make the check pass without editing it, and keep the suite green. Fix causes, not symptoms: no special cases, hardcoded values or skipped checks. You can read any file, edit or create only the files in scope, and run only the check and the suite, one at a time. If the clean change needs something outside scope, or the check itself looks wrong, stop and say what should change instead of working around it. If earlier attempts' transcripts are linked, read them before repeating an approach.";
export const DENIED = "Outside the ticket: edit only files in scope, and run only the check and the suite.";
export const TICKET_FIELDS = {
  status: "stop: the clean change needs something outside scope, or the check looks wrong.",
  summary: "What you changed, or if you stopped, what should change instead.",
  concerns: "A better approach than the one the ticket asks for, if you see one.",
};

