import {
  EmailRepositoryInterface,
  ProcessingStatus,
  SavedEmail,
} from '../../../../application/interfaces/repositories/email-repository.interface';
import { Email } from '../../../../models/email.model';

export class MongoDBEmailRepository implements EmailRepositoryInterface {
  async findById(userId: string, emailId: string): Promise<SavedEmail | null> {
    return Email.findOne({ userId, emailId }).select('emailId subject from date body').lean();
  }

  async updateProcessingStatus(userId: string, emailId: string, status: ProcessingStatus): Promise<void> {
    const { workflowId, ...fields } = status;
    await Email.updateOne({ userId, emailId }, { $set: { ...fields, ...(workflowId && { processingWorkflowId: workflowId }) } });
  }
}
