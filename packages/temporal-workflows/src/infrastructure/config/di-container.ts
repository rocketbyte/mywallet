/** Wires the application's interfaces to their implementations. */
import 'reflect-metadata';
import { container, DependencyContainer, instanceCachingFactory } from 'tsyringe';
import { OAuth2Client } from 'google-auth-library';

import { FinancialAnalyzerRegistry } from '../../application/interfaces/analysis/financial-analyzer.interface';
import { AIGatewayInterface } from '../../application/interfaces/gateways/ai-gateway.interface';
import { MailSyncGatewayInterface } from '../../application/interfaces/gateways/mail-sync-gateway.interface';
import { EmailRepositoryInterface } from '../../application/interfaces/repositories/email-repository.interface';
import { PipelineStepRepositoryInterface } from '../../application/interfaces/repositories/pipeline-step-repository.interface';
import { TransactionRepositoryInterface } from '../../application/interfaces/repositories/transaction-repository.interface';
import { DailyFinancialAnalyzer } from '../analysis/daily-financial.analyzer';
import { MonthlyFinancialAnalyzer } from '../analysis/monthly-financial.analyzer';
import { OpenAIGateway } from '../external/ai/openai/openai.gateway';
import { GmailSyncGateway } from '../external/email/gmail/gmail-sync.gateway';
import { mailboxOpener, OpenMailbox } from '../external/email/gmail/mailbox';
import { MongoDBEmailRepository } from '../persistence/mongodb/repositories/email.repository';
import { MongoDBPipelineStepRepository } from '../persistence/mongodb/repositories/pipeline-step.repository';
import { MongoDBTransactionRepository } from '../persistence/mongodb/repositories/transaction.repository';

export interface ContainerConfig {
  /** The Google OAuth application. Each user's own credential comes from their account. */
  gmail: { clientId: string; clientSecret: string };
  /** The LiteLLM proxy: every AI call goes through it, and it routes to the model. */
  ai: { apiKey: string; model: string; endpoint?: string };
}

export function createContainer(config: ContainerConfig): DependencyContainer {
  const c = container.createChildContainer();

  c.register('OAuth2Client', { useValue: new OAuth2Client(config.gmail.clientId, config.gmail.clientSecret) });
  c.register<MailSyncGatewayInterface>('MailSyncGatewayInterface', { useClass: GmailSyncGateway });
  c.register<OpenMailbox>('OpenMailbox', { useValue: mailboxOpener(config.gmail) });

  c.register<AIGatewayInterface>('AIGatewayInterface', { useValue: new OpenAIGateway(config.ai) });

  c.register<TransactionRepositoryInterface>('TransactionRepositoryInterface', { useClass: MongoDBTransactionRepository });
  c.register<EmailRepositoryInterface>('EmailRepositoryInterface', { useClass: MongoDBEmailRepository });
  c.register<PipelineStepRepositoryInterface>('PipelineStepRepositoryInterface', { useClass: MongoDBPipelineStepRepository });

  // Activities resolve their analyzer by kind, so a new kind only registers here.
  c.register<FinancialAnalyzerRegistry>('FinancialAnalyzerRegistry', {
    useFactory: instanceCachingFactory((scope) => {
      const aiGateway = scope.resolve<AIGatewayInterface>('AIGatewayInterface');
      const stepRepo = scope.resolve<PipelineStepRepositoryInterface>('PipelineStepRepositoryInterface');
      const registry = new FinancialAnalyzerRegistry();
      registry.register(new DailyFinancialAnalyzer(aiGateway, stepRepo));
      registry.register(new MonthlyFinancialAnalyzer(aiGateway, stepRepo));
      return registry;
    }),
  });

  return c;
}
