import { Database } from '../database';
import { Lead, FunnelStage, Message, ConversationContext } from '../types';
import { LeadAgent } from '../agents/LeadAgent';
import { logger } from '../utils/logger';

export class CRMService {
  private db: Database;
  private agent: LeadAgent;

  constructor(db: Database, agent: LeadAgent) {
    this.db = db;
    this.agent = agent;
  }

  async getOrCreateLead(phone: string, source: string = 'whatsapp'): Promise<Lead> {
    let lead = await this.db.getLeadByPhone(phone);

    if (!lead) {
      logger.info('Creating new lead', { phone, source });
      lead = await this.db.createLead({
        phone,
        funnelStage: FunnelStage.NEW,
        source,
      });
    }

    return lead;
  }

  async handleLeadMessage(leadId: string, messageContent: string): Promise<string> {
    const lead = await this.db.getLeadById(leadId);
    if (!lead) {
      throw new Error(`Lead not found: ${leadId}`);
    }

    // Сохраняем сообщение от лида
    await this.db.saveMessage({
      leadId,
      content: messageContent,
      sender: 'lead',
      timestamp: new Date(),
    });

    // Обновляем время последнего контакта
    await this.db.updateLead(leadId, {
      lastContactedAt: new Date(),
    });

    // Получаем контекст разговора
    const context = await this.buildConversationContext(leadId);

    // Обрабатываем сообщение через AI агента
    const aiResponse = await this.agent.processMessage(context, messageContent);

    // Сохраняем ответ агента
    await this.db.saveMessage({
      leadId,
      content: aiResponse.message,
      sender: 'agent',
      timestamp: new Date(),
      metadata: {
        confidence: aiResponse.confidence,
        suggestedStage: aiResponse.suggestedStage,
      },
    });

    // Если AI предлагает переместить лида по воронке
    if (aiResponse.shouldMoveStage && aiResponse.suggestedStage) {
      await this.moveLead(leadId, aiResponse.suggestedStage, `AI suggested based on conversation (confidence: ${aiResponse.confidence}%)`);
    }

    logger.info('Processed lead message', {
      leadId,
      currentStage: lead.funnelStage,
      suggestedStage: aiResponse.suggestedStage,
      shouldMove: aiResponse.shouldMoveStage,
    });

    return aiResponse.message;
  }

  async moveLead(leadId: string, newStage: FunnelStage, reason?: string): Promise<void> {
    const lead = await this.db.getLeadById(leadId);
    if (!lead) {
      throw new Error(`Lead not found: ${leadId}`);
    }

    const oldStage = lead.funnelStage;

    if (oldStage === newStage) {
      logger.info('Lead already in stage', { leadId, stage: newStage });
      return;
    }

    await this.db.updateLead(leadId, { funnelStage: newStage });

    // Сохраняем системное сообщение о перемещении
    await this.db.saveMessage({
      leadId,
      content: `Лид перемещен: ${oldStage} → ${newStage}${reason ? `. Причина: ${reason}` : ''}`,
      sender: 'system',
      timestamp: new Date(),
      metadata: { oldStage, newStage, reason },
    });

    logger.info('Lead moved through funnel', {
      leadId,
      from: oldStage,
      to: newStage,
      reason,
    });
  }

  async buildConversationContext(leadId: string): Promise<ConversationContext> {
    const lead = await this.db.getLeadById(leadId);
    if (!lead) {
      throw new Error(`Lead not found: ${leadId}`);
    }

    const messages = await this.db.getMessagesByLeadId(leadId);

    return {
      leadId,
      messages,
      currentStage: lead.funnelStage,
      leadInfo: lead,
    };
  }

  async getLeadStats(): Promise<Record<FunnelStage, number>> {
    const allLeads = await this.db.getAllLeads();
    const stats: Record<string, number> = {};

    for (const stage of Object.values(FunnelStage)) {
      stats[stage] = allLeads.filter((lead) => lead.funnelStage === stage).length;
    }

    return stats as Record<FunnelStage, number>;
  }

  async updateLeadInfo(leadId: string, updates: Partial<Lead>): Promise<void> {
    await this.db.updateLead(leadId, updates);
    logger.info('Lead info updated', { leadId, updates });
  }

  async getAllLeads(): Promise<Lead[]> {
    return this.db.getAllLeads();
  }

  async getLeadsByStage(stage: FunnelStage): Promise<Lead[]> {
    return this.db.getLeadsByStage(stage);
  }

  async getLeadConversation(leadId: string): Promise<Message[]> {
    return this.db.getMessagesByLeadId(leadId);
  }
}
