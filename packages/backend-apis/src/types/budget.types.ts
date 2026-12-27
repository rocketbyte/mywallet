import { z } from 'zod';
import { isTransactionCategoryKey } from '../../../temporal-workflows/src/shared/categories';
import { MAX_AMOUNT, instant } from '../http/schemas';
import type { BalanceBasis } from '../../../temporal-workflows/src/shared/money';

export interface BudgetCategoryDTO {
  category: string;
  /** Null when budget values are hidden from the requesting member. */
  budget: number | null;
  spent: number;
  transactionCount: number;
  /** Spent ÷ budget (0–100); present only when the budget value is hidden. */
  progressPercent?: number;
}

export interface BudgetDTO {
  id: string;
  userId: string;
  /** Calendar month the effective budget applies to. */
  year: number;
  month: number;
  periodStart: string;
  periodEnd: string;
  /** True when the limits were carried forward from an earlier month. */
  isCarriedForward: boolean;
  /** Null when budget values are hidden from the requesting member. */
  totalBudget: number | null;
  totalSpent: number;
  /**
   * Estimated card interest, penalties and loan interest of the month. Not in
   * `totalSpent` or a category. Interest that can still be avoided is left out.
   */
  cardCosts: number;
  /**
   * Money left = max(month's income, totalBudget) − totalSpent − cardCosts. May be negative
   * when overspent. Null when budget values are hidden (it would reveal them).
   */
  balance: number | null;
  /** Which figure `balance` starts from; null when budget values are hidden. */
  balanceBasis: BalanceBasis | null;
  /** @deprecated Alias of totalBudget kept for back-compat. */
  limitAmount: number | null;
  /** When true, the cap and category limits are locked from edits in the UI. */
  locked: boolean;
  categories: BudgetCategoryDTO[];
  /** True when budget values were masked for a member of this wallet. */
  budgetHidden?: boolean;
  /** Spent ÷ budget (0–100); present only when the budget value is hidden. */
  progressPercent?: number;
}

const limit = z.number().min(0).max(MAX_AMOUNT);

const budgetFields = z.object({
  /** Preferred: explicit month. `periodStart` accepted for back-compat. */
  year: z.number().int().min(2000).max(2100).optional(),
  month: z.number().int().min(1).max(12).optional(),
  periodStart: instant.optional(),
  /** Optional explicit total cap; defaults to the sum of category budgets. */
  limitAmount: limit.optional(),
  /** Lock state for the budget cap and category limits. */
  locked: z.boolean().optional(),
  categories: z
    .array(
      z.object({
        category: z.string().refine(isTransactionCategoryKey, 'must be one of the supported category keys'),
        budget: limit,
      }),
    )
    .max(50)
    .optional(),
});

export const UpsertBudgetSchema = budgetFields.refine(
  (budget) => {
    const hasMonth = (budget.year && budget.month) || budget.periodStart;
    return hasMonth && (budget.limitAmount !== undefined || budget.categories?.length);
  },
  { message: 'Provide year+month (or periodStart) and either limitAmount or categories' },
);

export const UpdateBudgetSchema = budgetFields.pick({ limitAmount: true, locked: true, categories: true });

export type UpsertBudgetInput = z.output<typeof UpsertBudgetSchema>;
export type UpdateBudgetInput = z.output<typeof UpdateBudgetSchema>;
