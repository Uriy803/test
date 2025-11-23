import Anthropic from '@anthropic-ai/sdk';
import { config } from '../config';
import { ConversationContext, AIResponse, FunnelStage, Message } from '../types';
import { logger } from '../utils/logger';

export class LeadAgent {
  private client: Anthropic;

  constructor() {
    this.client = new Anthropic({
      apiKey: config.anthropic.apiKey,
    });
  }

  async processMessage(context: ConversationContext, newMessage: string): Promise<AIResponse> {
    try {
      const systemPrompt = this.buildSystemPrompt(context);
      const conversationHistory = this.buildConversationHistory(context.messages);

      logger.info('Processing message with AI agent', {
        leadId: context.leadId,
        currentStage: context.currentStage,
      });

      const response = await this.client.messages.create({
        model: config.anthropic.model,
        max_tokens: config.anthropic.maxTokens,
        temperature: config.anthropic.temperature,
        system: systemPrompt,
        messages: [
          ...conversationHistory,
          {
            role: 'user',
            content: newMessage,
          },
        ],
      });

      const aiMessage = response.content[0].type === 'text' ? response.content[0].text : '';

      // Анализируем ответ для определения возможного перехода по воронке
      const stageAnalysis = await this.analyzeFunnelStage(context, aiMessage);

      return {
        message: aiMessage,
        suggestedStage: stageAnalysis.suggestedStage,
        shouldMoveStage: stageAnalysis.shouldMove,
        confidence: stageAnalysis.confidence,
        metadata: {
          model: config.anthropic.model,
          usage: response.usage,
        },
      };
    } catch (error) {
      logger.error('Error processing message with AI agent', { error });
      throw error;
    }
  }

  private buildSystemPrompt(context: ConversationContext): string {
    const { leadInfo, currentStage } = context;

    return `Вы - AI ассистент для CRM системы компании "${config.business.name}".

ИНФОРМАЦИЯ О КОМПАНИИ:
${config.business.description}

ПРОДУКТЫ/УСЛУГИ:
${config.business.productInfo}

ИНФОРМАЦИЯ О ЛИДЕ:
- Имя: ${leadInfo.name || 'Не указано'}
- Телефон: ${leadInfo.phone}
- Email: ${leadInfo.email || 'Не указан'}
- Текущий этап воронки: ${currentStage}
- Источник: ${leadInfo.source}
- Заметки: ${leadInfo.notes || 'Нет'}

ЭТАПЫ ВОРОНКИ ПРОДАЖ:
1. new - Новый лид
2. contacted - Первый контакт установлен
3. interested - Проявил интерес
4. qualified - Квалифицирован (подходит как клиент)
5. proposal - Отправлено предложение
6. negotiation - Идут переговоры
7. closed_won - Сделка закрыта успешно
8. closed_lost - Сделка потеряна

ВАШИ ЗАДАЧИ:
1. Общайтесь вежливо и профессионально через WhatsApp
2. Выясняйте потребности лида и отвечайте на вопросы
3. Постепенно ведите лида по воронке продаж
4. Адаптируйте общение под текущий этап воронки
5. Будьте полезным и не будьте навязчивым

ПРАВИЛА:
- Отвечайте кратко и по существу (это WhatsApp)
- Используйте эмодзи умеренно для дружелюбности
- Задавайте открытые вопросы для вовлечения
- Не обещайте того, чего не можете выполнить
- Если не знаете ответ, предложите связаться с менеджером
- Сохраняйте контекст предыдущих сообщений

ТЕКУЩИЙ ЭТАП: ${currentStage}
${this.getStageGuidance(currentStage)}`;
  }

  private getStageGuidance(stage: FunnelStage): string {
    const guidance: Record<FunnelStage, string> = {
      [FunnelStage.NEW]: 'Установите первый контакт, представьтесь, узнайте имя и основную потребность.',
      [FunnelStage.CONTACTED]: 'Выявите проблемы и потребности, определите, подходит ли лид.',
      [FunnelStage.INTERESTED]: 'Детально расскажите о продукте/услуге, покажите ценность.',
      [FunnelStage.QUALIFIED]: 'Подготовьте персональное предложение, обсудите условия.',
      [FunnelStage.PROPOSAL]: 'Ответьте на вопросы о предложении, работайте с возражениями.',
      [FunnelStage.NEGOTIATION]: 'Согласуйте финальные детали, закройте сделку.',
      [FunnelStage.CLOSED_WON]: 'Поздравьте клиента, обсудите следующие шаги.',
      [FunnelStage.CLOSED_LOST]: 'Узнайте причину отказа, оставьте дверь открытой на будущее.',
    };

    return `РЕКОМЕНДАЦИИ ДЛЯ ТЕКУЩЕГО ЭТАПА:\n${guidance[stage]}`;
  }

  private buildConversationHistory(messages: Message[]): Anthropic.MessageParam[] {
    return messages.map((msg) => ({
      role: msg.sender === 'lead' ? ('user' as const) : ('assistant' as const),
      content: msg.content,
    }));
  }

  private async analyzeFunnelStage(
    context: ConversationContext,
    aiResponse: string
  ): Promise<{ suggestedStage?: FunnelStage; shouldMove: boolean; confidence: number }> {
    try {
      const analysisPrompt = `Проанализируй следующий диалог и определи, следует ли переместить лида на следующий этап воронки продаж.

ТЕКУЩИЙ ЭТАП: ${context.currentStage}
ПОСЛЕДНЕЕ СООБЩЕНИЕ ЛИДА: ${context.messages[context.messages.length - 1]?.content || 'N/A'}
ОТВЕТ AI: ${aiResponse}

Определи:
1. Должен ли лид перейти на следующий этап? (да/нет)
2. Если да, на какой этап? (new/contacted/interested/qualified/proposal/negotiation/closed_won/closed_lost)
3. Уровень уверенности (0-100)

Ответь ТОЛЬКО в формате JSON: {"shouldMove": boolean, "suggestedStage": string, "confidence": number}`;

      const response = await this.client.messages.create({
        model: config.anthropic.model,
        max_tokens: 256,
        temperature: 0.3,
        messages: [
          {
            role: 'user',
            content: analysisPrompt,
          },
        ],
      });

      const content = response.content[0].type === 'text' ? response.content[0].text : '{}';
      const analysis = JSON.parse(content);

      return {
        shouldMove: analysis.shouldMove || false,
        suggestedStage: analysis.suggestedStage as FunnelStage,
        confidence: analysis.confidence || 0,
      };
    } catch (error) {
      logger.error('Error analyzing funnel stage', { error });
      return { shouldMove: false, confidence: 0 };
    }
  }

  async summarizeConversation(messages: Message[]): Promise<string> {
    try {
      const conversationText = messages
        .map((msg) => `${msg.sender}: ${msg.content}`)
        .join('\n');

      const response = await this.client.messages.create({
        model: config.anthropic.model,
        max_tokens: 256,
        temperature: 0.5,
        messages: [
          {
            role: 'user',
            content: `Кратко суммируй следующий диалог с лидом (2-3 предложения):\n\n${conversationText}`,
          },
        ],
      });

      return response.content[0].type === 'text' ? response.content[0].text : '';
    } catch (error) {
      logger.error('Error summarizing conversation', { error });
      return 'Ошибка при создании summary';
    }
  }
}
