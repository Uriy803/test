import { Database } from './database';
import { LeadAgent } from './agents/LeadAgent';
import { CRMService } from './services/CRMService';
import { WhatsAppService } from './services/WhatsAppService';
import { config, validateConfig } from './config';
import { logger } from './utils/logger';
import * as readline from 'readline';
import { FunnelStage } from './types';

class Application {
  private db!: Database;
  private agent!: LeadAgent;
  private crmService!: CRMService;
  private whatsappService!: WhatsAppService;

  async start(): Promise<void> {
    try {
      logger.info('Starting AI CRM Lead Agent...');

      // Проверка конфигурации
      if (!validateConfig()) {
        logger.error('Invalid configuration. Please check your .env file');
        process.exit(1);
      }

      // Инициализация компонентов
      this.db = new Database();
      await this.db.initialize();

      this.agent = new LeadAgent();
      this.crmService = new CRMService(this.db, this.agent);
      this.whatsappService = new WhatsAppService(this.crmService);

      // Запуск WhatsApp клиента
      await this.whatsappService.initialize();

      logger.info('Application started successfully');

      // Ждем готовности WhatsApp клиента
      await this.waitForWhatsApp();

      // Показываем статистику
      await this.showStats();

      // Запуск CLI
      this.startCLI();
    } catch (error) {
      logger.error('Error starting application', { error });
      process.exit(1);
    }
  }

  private async waitForWhatsApp(): Promise<void> {
    return new Promise((resolve) => {
      const interval = setInterval(() => {
        if (this.whatsappService.isClientReady()) {
          clearInterval(interval);
          logger.info('WhatsApp client is ready!');
          resolve();
        }
      }, 1000);
    });
  }

  private async showStats(): Promise<void> {
    const stats = await this.crmService.getLeadStats();
    const clientInfo = await this.whatsappService.getClientInfo();

    console.log('\n=== AI CRM Lead Agent ===');
    console.log(`WhatsApp: ${clientInfo?.pushname || 'Connected'} (${clientInfo?.phone || 'N/A'})`);
    console.log('\n📊 Lead Statistics:');
    for (const [stage, count] of Object.entries(stats)) {
      console.log(`  ${stage}: ${count}`);
    }
    console.log('\n');
  }

  private startCLI(): void {
    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
      prompt: 'CRM> ',
    });

    console.log('CLI Commands:');
    console.log('  stats                    - Show lead statistics');
    console.log('  leads [stage]           - List all leads (optionally filter by stage)');
    console.log('  lead <id>               - Show lead details');
    console.log('  move <id> <stage>       - Move lead to a different stage');
    console.log('  send <phone> <message>  - Send manual message');
    console.log('  help                    - Show this help');
    console.log('  exit                    - Exit application');
    console.log('');

    rl.prompt();

    rl.on('line', async (line) => {
      const [command, ...args] = line.trim().split(' ');

      try {
        switch (command) {
          case 'stats':
            await this.showStats();
            break;

          case 'leads':
            const stage = args[0] as FunnelStage | undefined;
            const leads = stage
              ? await this.crmService.getLeadsByStage(stage)
              : await this.crmService.getAllLeads();
            console.log(`\nTotal leads: ${leads.length}`);
            leads.forEach((lead) => {
              console.log(
                `  ${lead.id} | ${lead.name || lead.phone} | ${lead.funnelStage} | ${lead.source}`
              );
            });
            console.log('');
            break;

          case 'lead':
            const leadId = args[0];
            if (!leadId) {
              console.log('Usage: lead <id>');
              break;
            }
            const lead = await this.db.getLeadById(leadId);
            if (!lead) {
              console.log('Lead not found');
              break;
            }
            console.log('\nLead Details:');
            console.log(JSON.stringify(lead, null, 2));
            const messages = await this.crmService.getLeadConversation(leadId);
            console.log(`\nConversation (${messages.length} messages):`);
            messages.slice(-10).forEach((msg) => {
              console.log(
                `  [${msg.timestamp.toLocaleString()}] ${msg.sender}: ${msg.content.substring(0, 100)}`
              );
            });
            console.log('');
            break;

          case 'move':
            const [moveLeadId, newStage] = args;
            if (!moveLeadId || !newStage) {
              console.log('Usage: move <id> <stage>');
              break;
            }
            await this.crmService.moveLead(moveLeadId, newStage as FunnelStage, 'Manual move via CLI');
            console.log(`Lead ${moveLeadId} moved to ${newStage}\n`);
            break;

          case 'send':
            const phone = args[0];
            const message = args.slice(1).join(' ');
            if (!phone || !message) {
              console.log('Usage: send <phone> <message>');
              break;
            }
            await this.whatsappService.sendMessage(phone, message);
            console.log(`Message sent to ${phone}\n`);
            break;

          case 'help':
            console.log('\nCLI Commands:');
            console.log('  stats                    - Show lead statistics');
            console.log('  leads [stage]           - List all leads (optionally filter by stage)');
            console.log('  lead <id>               - Show lead details');
            console.log('  move <id> <stage>       - Move lead to a different stage');
            console.log('  send <phone> <message>  - Send manual message');
            console.log('  help                    - Show this help');
            console.log('  exit                    - Exit application\n');
            break;

          case 'exit':
            console.log('Shutting down...');
            await this.shutdown();
            process.exit(0);
            break;

          default:
            if (command) {
              console.log(`Unknown command: ${command}. Type 'help' for available commands.\n`);
            }
        }
      } catch (error) {
        console.error('Error executing command:', error);
      }

      rl.prompt();
    });

    rl.on('close', async () => {
      await this.shutdown();
      process.exit(0);
    });
  }

  private async shutdown(): Promise<void> {
    logger.info('Shutting down application...');
    try {
      await this.whatsappService.destroy();
      await this.db.close();
      logger.info('Application shut down successfully');
    } catch (error) {
      logger.error('Error during shutdown', { error });
    }
  }
}

// Запуск приложения
const app = new Application();
app.start().catch((error) => {
  logger.error('Fatal error', { error });
  process.exit(1);
});

// Обработка сигналов завершения
process.on('SIGINT', async () => {
  console.log('\nReceived SIGINT, shutting down gracefully...');
  process.exit(0);
});

process.on('SIGTERM', async () => {
  console.log('\nReceived SIGTERM, shutting down gracefully...');
  process.exit(0);
});
