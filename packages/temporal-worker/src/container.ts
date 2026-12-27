import { createContainer } from '../../temporal-workflows/src/infrastructure/config/di-container';
import { config } from './config/environment';

export const container = () => createContainer({ gmail: config.gmail, ai: config.litellm });
