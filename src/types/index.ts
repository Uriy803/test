export enum FunnelStage {
  NEW = 'new',
  CONTACTED = 'contacted',
  INTERESTED = 'interested',
  QUALIFIED = 'qualified',
  PROPOSAL = 'proposal',
  NEGOTIATION = 'negotiation',
  CLOSED_WON = 'closed_won',
  CLOSED_LOST = 'closed_lost',
}

export interface Lead {
  id: string;
  phone: string;
  name?: string;
  email?: string;
  funnelStage: FunnelStage;
  source: string;
  createdAt: Date;
  updatedAt: Date;
  lastContactedAt?: Date;
  notes?: string;
  customFields?: Record<string, any>;
}

export interface Message {
  id: string;
  leadId: string;
  content: string;
  sender: 'lead' | 'agent' | 'system';
  timestamp: Date;
  metadata?: Record<string, any>;
}

export interface ConversationContext {
  leadId: string;
  messages: Message[];
  currentStage: FunnelStage;
  leadInfo: Lead;
  summary?: string;
}

export interface AIResponse {
  message: string;
  suggestedStage?: FunnelStage;
  shouldMoveStage: boolean;
  confidence: number;
  metadata?: Record<string, any>;
}

export interface FunnelRule {
  fromStage: FunnelStage;
  toStage: FunnelStage;
  condition: string;
  autoTransition: boolean;
}
