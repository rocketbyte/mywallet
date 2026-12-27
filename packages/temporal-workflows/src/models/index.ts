import type { Document, Types } from 'mongoose';

export { User, UserInterface, AlertPreferences, ALERT_PREFERENCE_KEYS } from './user.model';
export {
  Transaction,
  TransactionInterface,
  CardRole,
  CARD_ROLES,
} from './transaction.model';
export {
  CreditCard,
  CreditCardInterface,
  CardNetwork,
  CARD_NETWORKS,
} from './credit-card.model';
export { EmailPattern, EmailPatternInterface } from './email-pattern.model';
export { Budget, BudgetInterface } from './budget.model';
export { Alert, AlertInterface } from './alert.model';
export { Tenant, TenantInterface } from './tenant.model';
export {
  TenantMembership,
  TenantMembershipInterface,
  TenantMembershipRole,
  TenantMembershipStatus,
} from './tenant-membership.model';
export { Email, EmailInterface } from './email.model';
export {
  WatchedSender,
  WatchedSenderInterface,
  WatchedSenderKind,
  WatchedSenderSource,
} from './watched-sender.model';
export { PipelineStep, PipelineStepInterface } from './pipeline-step.model';
export {
  TransactionAnalysis,
  TransactionAnalysisInterface,
  AnalysisStatus,
  AnalysisSuggestion,
  SuggestionUrgency,
  AnalysisInputs,
  AnalysisModelMeta,
} from './transaction-analysis.model';
export {
  MonthlyAnalysis,
  MonthlyAnalysisInterface,
  MonthlyAnalysisBudgetSnapshot,
  MonthlyAnalysisInputs,
  MonthlyAnalysisModelMeta,
} from './monthly-analysis.model';
export { EmailLinkRequest, EmailLinkRequestInterface } from './email-link-request.model';
export { GmailAccount, GmailAccountInterface } from './gmail-account.model';
/** A row as a lean query returns it: its data, without the methods of a document. */
export type Stored<T> = Omit<T, keyof Document> & { _id: Types.ObjectId };

export { AiUsage, AiUsageInterface } from './ai-usage.model';
