import { isNonEmptyWhereExpr } from '@hyperdx/common-utils/dist/core/renderChartConfig';
import type {
  BaseOnboardingTaskId,
  OnboardingTaskId,
} from '@hyperdx/common-utils/dist/types';

import {
  CHECKLIST_TASK_ORDER,
  EXTENSION_TASKS,
} from '@/extensions/onboardingTasks';

export interface OnboardingStep {
  id: string;
  title: string;
  description: string;
  isComplete: boolean;
  isLoading?: boolean;
  href?: string;
  onClick?: () => void;
}

export interface OnboardingTaskCopy {
  title: string;
  description: string;
  href: string;
}

/** A change an extension applies to one task when the checklist renders. */
export interface OnboardingTaskOverride {
  hidden?: boolean;
  href?: string;
  /** Replaces the task's link. */
  onClick?: () => void;
  isLoading?: boolean;
}

export interface OnboardingTaskOverrides {
  /** False while the overrides still depend on loading data. */
  isReady: boolean;
  overrides: Partial<Record<OnboardingTaskId, OnboardingTaskOverride>>;
}

// Exhaustive Records so a new ONBOARDING_TASK_IDS entry is a compile error here
// until given copy + a link.
const BASE_TASKS: Record<BaseOnboardingTaskId, OnboardingTaskCopy> = {
  advancedQuery: {
    title: 'Explore your data',
    description: 'Run a search with a filter or query condition',
    href: '/search',
  },
  dashboard: {
    title: 'Build a dashboard',
    description: 'Add a chart tile to a dashboard',
    href: '/dashboards',
  },
  alert: {
    title: 'Set up an alert',
    description: 'Get notified when something looks off',
    href: '/alerts',
  },
  mcp: {
    title: 'Connect the MCP server',
    description: 'Query your data from an AI agent',
    href: '/team?tab=mcp',
  },
};

export const PRODUCT_TASKS: Record<OnboardingTaskId, OnboardingTaskCopy> = {
  ...BASE_TASKS,
  ...EXTENSION_TASKS,
};

export const PRODUCT_TASK_ORDER: readonly OnboardingTaskId[] =
  CHECKLIST_TASK_ORDER;

// A blank default search must not count; a non-empty where (either language) or
// any applied filter does. Pure so it's testable without the search page.
export function isNonTrivialSearch(
  where: string,
  filters: unknown[] | undefined,
): boolean {
  return isNonEmptyWhereExpr(where) || (filters?.length ?? 0) > 0;
}
