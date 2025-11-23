import { Client, LocalAuth, Message as WAMessage } from 'whatsapp-web.js';
import qrcode from 'qrcode-terminal';
import { CRMService } from './CRMService';
import { logger } from '../utils/logger';

export class WhatsAppService {
  private client: Client;
  private crmService: CRMService;
  private isReady: boolean = false;

  constructor(crmService: CRMService) {
    this.crmService = crmService;

    this.client = new Client({
      authStrategy: new LocalAuth({
        dataPath: './.wwebjs_auth',
      }),
      puppeteer: {
        headless: true,
        args: ['--no-sandbox', '--disable-setuid-sandbox'],
      },
    });

    this.setupEventHandlers();
  }

  private setupEventHandlers(): void {
    this.client.on('qr', (qr) => {
      logger.info('QR Code received. Scan it with WhatsApp:');
      qrcode.generate(qr, { small: true });
    });

    this.client.on('authenticated', () => {
      logger.info('WhatsApp authenticated successfully');
    });

    this.client.on('ready', () => {
      logger.info('WhatsApp client is ready!');
      this.isReady = true;
    });

    this.client.on('message', async (message) => {
      await this.handleIncomingMessage(message);
    });

    this.client.on('disconnected', (reason) => {
      logger.warn('WhatsApp client disconnected', { reason });
      this.isReady = false;
    });

    this.client.on('auth_failure', (message) => {
      logger.error('WhatsApp authentication failed', { message });
    });
  }

  async initialize(): Promise<void> {
    logger.info('Initializing WhatsApp client...');
    await this.client.initialize();
  }

  private async handleIncomingMessage(message: WAMessage): Promise<void> {
    try {
      // Игнорируем сообщения от себя
      if (message.fromMe) {
        return;
      }

      // Игнорируем групповые чаты (опционально)
      const chat = await message.getChat();
      if (chat.isGroup) {
        logger.info('Ignoring group message');
        return;
      }

      const contact = await message.getContact();
      const phone = contact.number;
      const messageText = message.body;

      logger.info('Incoming message', {
        from: phone,
        message: messageText,
      });

      // Получаем или создаем лида
      const lead = await this.crmService.getOrCreateLead(phone, 'whatsapp');

      // Обрабатываем сообщение через CRM
      const response = await this.crmService.handleLeadMessage(lead.id, messageText);

      // Отправляем ответ
      await this.sendMessage(phone, response);

      logger.info('Response sent', {
        to: phone,
        leadId: lead.id,
      });
    } catch (error) {
      logger.error('Error handling incoming message', { error });

      // Отправляем сообщение об ошибке (опционально)
      try {
        const contact = await message.getContact();
        await this.sendMessage(
          contact.number,
          'Извините, произошла ошибка при обработке вашего сообщения. Пожалуйста, попробуйте позже или свяжитесь с нашей поддержкой.'
        );
      } catch (sendError) {
        logger.error('Error sending error message', { sendError });
      }
    }
  }

  async sendMessage(phone: string, message: string): Promise<void> {
    if (!this.isReady) {
      throw new Error('WhatsApp client is not ready');
    }

    try {
      // Форматируем номер для WhatsApp (добавляем @c.us если нужно)
      const chatId = phone.includes('@') ? phone : `${phone}@c.us`;

      await this.client.sendMessage(chatId, message);

      logger.info('Message sent via WhatsApp', {
        to: phone,
        messageLength: message.length,
      });
    } catch (error) {
      logger.error('Error sending WhatsApp message', { error, phone });
      throw error;
    }
  }

  async sendBulkMessage(phones: string[], message: string): Promise<void> {
    logger.info('Sending bulk messages', { count: phones.length });

    for (const phone of phones) {
      try {
        await this.sendMessage(phone, message);
        // Добавляем задержку чтобы избежать блокировки
        await this.sleep(2000);
      } catch (error) {
        logger.error('Error sending bulk message', { error, phone });
      }
    }
  }

  async getClientInfo(): Promise<any> {
    if (!this.isReady) {
      return null;
    }

    const info = this.client.info;
    return {
      pushname: info?.pushname,
      platform: info?.platform,
      phone: info?.wid?.user,
    };
  }

  isClientReady(): boolean {
    return this.isReady;
  }

  async destroy(): Promise<void> {
    logger.info('Destroying WhatsApp client...');
    await this.client.destroy();
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}
