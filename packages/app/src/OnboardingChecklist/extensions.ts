import type {
  ExtensionOnboardingTaskId,
  OnboardingTaskId,
} from '@hyperdx/common-utils/dist/types';
import { ONBOARDING_TASK_IDS } from '@hyperdx/common-utils/dist/types';

import type {
  OnboardingTaskCopy,
  OnboardingTaskOverrides,
} from './onboardingTasks';

// Extension point for builds that add or change checklist tasks. Those builds
// replace this file, so their tasks don't touch the shared checklist code. This
// build adds and changes nothing.

/** Copy for the ids in EXTENSION_ONBOARDING_TASK_IDS (common-utils). */
export const EXTENSION_TASKS: Record<
  ExtensionOnboardingTaskId,
  OnboardingTaskCopy
> = {};

/** Display order. Ids left out are still recorded, just never shown. */
export const CHECKLIST_TASK_ORDER: readonly OnboardingTaskId[] =
  ONBOARDING_TASK_IDS;

const NO_OVERRIDES: OnboardingTaskOverrides = { isReady: true, overrides: {} };

/** Per-task changes computed at render time, such as hiding a task. */
// A hook so a replacement can read state; this build returns a constant.
// eslint-disable-next-line @eslint-react/no-unnecessary-use-prefix
export function useOnboardingTaskOverrides(): OnboardingTaskOverrides {
  return NO_OVERRIDES;
}
