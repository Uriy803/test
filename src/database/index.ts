import sqlite3 from 'sqlite3';
import { promisify } from 'util';
import { config } from '../config';
import { Lead, Message, FunnelStage } from '../types';
import { logger } from '../utils/logger';
import * as fs from 'fs';
import * as path from 'path';

export class Database {
  private db: sqlite3.Database;

  constructor() {
    const dbDir = path.dirname(config.database.path);
    if (!fs.existsSync(dbDir)) {
      fs.mkdirSync(dbDir, { recursive: true });
    }

    this.db = new sqlite3.Database(config.database.path);
  }

  async initialize(): Promise<void> {
    const run = promisify(this.db.run.bind(this.db));

    await run(`
      CREATE TABLE IF NOT EXISTS leads (
        id TEXT PRIMARY KEY,
        phone TEXT UNIQUE NOT NULL,
        name TEXT,
        email TEXT,
        funnel_stage TEXT NOT NULL,
        source TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        last_contacted_at INTEGER,
        notes TEXT,
        custom_fields TEXT
      )
    `);

    await run(`
      CREATE TABLE IF NOT EXISTS messages (
        id TEXT PRIMARY KEY,
        lead_id TEXT NOT NULL,
        content TEXT NOT NULL,
        sender TEXT NOT NULL,
        timestamp INTEGER NOT NULL,
        metadata TEXT,
        FOREIGN KEY (lead_id) REFERENCES leads(id)
      )
    `);

    await run(`
      CREATE INDEX IF NOT EXISTS idx_messages_lead_id ON messages(lead_id)
    `);

    await run(`
      CREATE INDEX IF NOT EXISTS idx_leads_phone ON leads(phone)
    `);

    logger.info('Database initialized successfully');
  }

  async createLead(lead: Omit<Lead, 'id' | 'createdAt' | 'updatedAt'>): Promise<Lead> {
    const run = promisify(this.db.run.bind(this.db));
    const get = promisify(this.db.get.bind(this.db));

    const id = `lead_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    const now = Date.now();

    await run(
      `INSERT INTO leads (id, phone, name, email, funnel_stage, source, created_at, updated_at, last_contacted_at, notes, custom_fields)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        lead.phone,
        lead.name || null,
        lead.email || null,
        lead.funnelStage,
        lead.source,
        now,
        now,
        lead.lastContactedAt?.getTime() || null,
        lead.notes || null,
        lead.customFields ? JSON.stringify(lead.customFields) : null,
      ]
    );

    return this.getLeadById(id) as Promise<Lead>;
  }

  async getLeadByPhone(phone: string): Promise<Lead | null> {
    const get = promisify(this.db.get.bind(this.db));
    const row: any = await get('SELECT * FROM leads WHERE phone = ?', [phone]);

    if (!row) return null;

    return this.rowToLead(row);
  }

  async getLeadById(id: string): Promise<Lead | null> {
    const get = promisify(this.db.get.bind(this.db));
    const row: any = await get('SELECT * FROM leads WHERE id = ?', [id]);

    if (!row) return null;

    return this.rowToLead(row);
  }

  async updateLead(id: string, updates: Partial<Lead>): Promise<void> {
    const run = promisify(this.db.run.bind(this.db));
    const fields: string[] = [];
    const values: any[] = [];

    if (updates.name !== undefined) {
      fields.push('name = ?');
      values.push(updates.name);
    }
    if (updates.email !== undefined) {
      fields.push('email = ?');
      values.push(updates.email);
    }
    if (updates.funnelStage !== undefined) {
      fields.push('funnel_stage = ?');
      values.push(updates.funnelStage);
    }
    if (updates.notes !== undefined) {
      fields.push('notes = ?');
      values.push(updates.notes);
    }
    if (updates.customFields !== undefined) {
      fields.push('custom_fields = ?');
      values.push(JSON.stringify(updates.customFields));
    }
    if (updates.lastContactedAt !== undefined) {
      fields.push('last_contacted_at = ?');
      values.push(updates.lastContactedAt.getTime());
    }

    fields.push('updated_at = ?');
    values.push(Date.now());
    values.push(id);

    await run(`UPDATE leads SET ${fields.join(', ')} WHERE id = ?`, values);
  }

  async saveMessage(message: Omit<Message, 'id'>): Promise<Message> {
    const run = promisify(this.db.run.bind(this.db));

    const id = `msg_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;

    await run(
      `INSERT INTO messages (id, lead_id, content, sender, timestamp, metadata)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        id,
        message.leadId,
        message.content,
        message.sender,
        message.timestamp.getTime(),
        message.metadata ? JSON.stringify(message.metadata) : null,
      ]
    );

    return { id, ...message };
  }

  async getMessagesByLeadId(leadId: string, limit: number = 50): Promise<Message[]> {
    const all = promisify(this.db.all.bind(this.db));
    const rows: any[] = await all(
      'SELECT * FROM messages WHERE lead_id = ? ORDER BY timestamp DESC LIMIT ?',
      [leadId, limit]
    );

    return rows.map((row) => ({
      id: row.id,
      leadId: row.lead_id,
      content: row.content,
      sender: row.sender,
      timestamp: new Date(row.timestamp),
      metadata: row.metadata ? JSON.parse(row.metadata) : undefined,
    })).reverse();
  }

  async getAllLeads(): Promise<Lead[]> {
    const all = promisify(this.db.all.bind(this.db));
    const rows: any[] = await all('SELECT * FROM leads ORDER BY created_at DESC');

    return rows.map((row) => this.rowToLead(row));
  }

  async getLeadsByStage(stage: FunnelStage): Promise<Lead[]> {
    const all = promisify(this.db.all.bind(this.db));
    const rows: any[] = await all(
      'SELECT * FROM leads WHERE funnel_stage = ? ORDER BY created_at DESC',
      [stage]
    );

    return rows.map((row) => this.rowToLead(row));
  }

  private rowToLead(row: any): Lead {
    return {
      id: row.id,
      phone: row.phone,
      name: row.name || undefined,
      email: row.email || undefined,
      funnelStage: row.funnel_stage as FunnelStage,
      source: row.source,
      createdAt: new Date(row.created_at),
      updatedAt: new Date(row.updated_at),
      lastContactedAt: row.last_contacted_at ? new Date(row.last_contacted_at) : undefined,
      notes: row.notes || undefined,
      customFields: row.custom_fields ? JSON.parse(row.custom_fields) : undefined,
    };
  }

  async close(): Promise<void> {
    return new Promise((resolve, reject) => {
      this.db.close((err) => {
        if (err) reject(err);
        else resolve();
      });
    });
  }
}
