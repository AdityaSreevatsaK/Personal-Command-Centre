// How many tasks, and how many goals, the planner holds. Completed ones count, deleted ones do not.
export const PLANNER_LIMIT=200;
// Sent in X-PCC-Reason beside a 409, so that a page of an earlier release still reads an ordinary refusal.
export const PLANNER_FULL='PLANNER_FULL';
