import { Router } from 'express';
import workflowRoutes from './workflow.routes';
import healthRoutes from './health.routes';
import emailRoutes from './email.routes';
import gmailWebhookRoutes from './gmail-webhook.routes';
import authRoutes from './auth.routes';
import pipelineRoutes from './pipeline.routes';
import transactionFigureRoutes from './transaction-figures.routes';
import transactionRoutes from './transaction.routes';
import senderRoutes from './sender.routes';
import budgetRoutes from './budget.routes';
import creditCardRoutes from './credit-card.routes';
import alertRoutes from './alert.routes';
import tenantRoutes from './tenant.routes';
import meRoutes from './me.routes';
import chatRoutes from './chat.routes';
import analysisRoutes from './analysis.routes';
import insightsRoutes from './insights.routes';

const router = Router();

router.use('/', healthRoutes);
router.use('/me', meRoutes);
router.use('/chat', chatRoutes);
router.use('/workflows', workflowRoutes);
router.use('/emails', emailRoutes);
router.use('/gmail', gmailWebhookRoutes);
router.use('/auth', authRoutes);
router.use('/pipeline', pipelineRoutes);
// Before the routes that read `/transactions/:id`.
router.use('/transactions', transactionFigureRoutes);
router.use('/transactions', transactionRoutes);
router.use('/senders', senderRoutes);
router.use('/budgets', budgetRoutes);
router.use('/credit-cards', creditCardRoutes);
router.use('/alerts', alertRoutes);
router.use('/tenants', tenantRoutes);
router.use('/analyses', analysisRoutes);
router.use('/insights', insightsRoutes);

export default router;
