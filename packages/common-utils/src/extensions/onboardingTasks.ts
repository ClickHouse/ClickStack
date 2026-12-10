// Onboarding task ids that types.ts appends to ONBOARDING_TASK_IDS. Builds that
// add their own checklist tasks replace this file, so their ids don't touch
// types.ts; this build adds none. types.ts imports this file, so it must not
// import from types.ts.
export const EXTENSION_ONBOARDING_TASK_IDS = [] as const;
