import { PipelineStep } from '../../../../models/pipeline-step.model';
import {
  PipelineStepRepositoryInterface,
  PipelineStepNotFoundError,
  PipelineStepInactiveError
} from '../../../../application/interfaces/repositories/pipeline-step-repository.interface';
import { PipelineStepConfig } from '../../../../shared/types';

export class MongoDBPipelineStepRepository implements PipelineStepRepositoryInterface {
  async getActiveStep(stepKey: string): Promise<PipelineStepConfig> {
    const doc = await PipelineStep.findOne({ stepKey }).lean();

    if (!doc) {
      throw new PipelineStepNotFoundError(stepKey);
    }

    if (!doc.isActive) {
      throw new PipelineStepInactiveError(stepKey);
    }

    const { name, order, systemPrompt, userPromptTemplate, model, temperature, maxTokens, isActive, version } = doc;
    return { stepKey, name, order, systemPrompt, userPromptTemplate, model, temperature, maxTokens, isActive, version };
  }
}
