import dotenv from 'dotenv';
import { FunnelStage } from '../types';

dotenv.config();

export const config = {
  anthropic: {
    apiKey: process.env.ANTHROPIC_API_KEY || '',
    model: process.env.AI_MODEL || 'claude-3-5-sonnet-20241022',
    maxTokens: parseInt(process.env.AI_MAX_TOKENS || '1024'),
    temperature: parseFloat(process.env.AI_TEMPERATURE || '0.7'),
  },
  database: {
    path: process.env.DATABASE_PATH || './data/crm.db',
  },
  funnel: {
    stages: (process.env.FUNNEL_STAGES?.split(',') || [
      'new',
      'contacted',
      'interested',
      'qualified',
      'proposal',
      'negotiation',
      'closed_won',
      'closed_lost',
    ]) as FunnelStage[],
  },
  business: {
    name: process.env.BUSINESS_NAME || 'My Business',
    description: process.env.BUSINESS_DESCRIPTION || 'We provide excellent products and services',
    productInfo: process.env.PRODUCT_INFO || 'Our products help customers achieve their goals',
  },
  logging: {
    level: process.env.LOG_LEVEL || 'info',
  },
};

export function validateConfig(): boolean {
  if (!config.anthropic.apiKey) {
    console.error('ANTHROPIC_API_KEY is required');
    return false;
  }
  return true;
}
