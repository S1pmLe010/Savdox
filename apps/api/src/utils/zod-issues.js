/** Converts Zod issues into a compact, client-friendly list. */
export function formatZodIssues(issues, location) {
  return issues.map((issue) => ({
    location,
    path: issue.path.join('.'),
    message: issue.message,
  }));
}
