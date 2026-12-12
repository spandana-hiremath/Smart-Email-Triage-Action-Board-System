"use strict";

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS email_threads (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    subject_normalized TEXT NOT NULL,
    sender_email TEXT NOT NULL,
    order_id TEXT,
    category TEXT NOT NULL,
    ticket_id INTEGER,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (ticket_id) REFERENCES tickets(id) ON DELETE SET NULL
  );

  CREATE TABLE IF NOT EXISTS tickets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    public_id TEXT UNIQUE,
    thread_id INTEGER,
    subject TEXT NOT NULL,
    category TEXT NOT NULL CHECK (category IN ('Bug Report', 'Refund Request', 'General Inquiry', 'Spam')),
    urgency TEXT NOT NULL CHECK (urgency IN ('Critical', 'High', 'Medium', 'Low')),
    priority TEXT NOT NULL CHECK (priority IN ('Critical', 'High', 'Medium', 'Low')),
    sentiment TEXT NOT NULL CHECK (sentiment IN ('Positive', 'Neutral', 'Negative', 'Frustrated')),
    confidence REAL NOT NULL CHECK (confidence >= 0 AND confidence <= 1),
    reasoning_tags_json TEXT NOT NULL,
    issue_summary TEXT NOT NULL,
    customer_name TEXT,
    customer_email TEXT NOT NULL,
    order_id TEXT,
    status TEXT NOT NULL DEFAULT 'Open' CHECK (status IN ('Open', 'In Progress', 'Resolved')),
    workflow_stage TEXT NOT NULL DEFAULT 'New' CHECK (workflow_stage IN ('New', 'Draft Ready', 'Ticket Created', 'Resolved')),
    sla_due_at TEXT NOT NULL,
    sla_status TEXT NOT NULL DEFAULT 'on_track' CHECK (sla_status IN ('on_track', 'approaching', 'overdue')),
    escalated INTEGER NOT NULL DEFAULT 0 CHECK (escalated IN (0, 1)),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    resolved_at TEXT,
    FOREIGN KEY (thread_id) REFERENCES email_threads(id) ON DELETE SET NULL
  );

  CREATE TABLE IF NOT EXISTS emails (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    thread_id INTEGER NOT NULL,
    ticket_id INTEGER,
    sender TEXT NOT NULL,
    sender_email TEXT NOT NULL,
    subject TEXT NOT NULL,
    body TEXT NOT NULL,
    received_at TEXT NOT NULL,
    category TEXT NOT NULL CHECK (category IN ('Bug Report', 'Refund Request', 'General Inquiry', 'Spam')),
    urgency TEXT NOT NULL CHECK (urgency IN ('Critical', 'High', 'Medium', 'Low')),
    sentiment TEXT NOT NULL CHECK (sentiment IN ('Positive', 'Neutral', 'Negative', 'Frustrated')),
    confidence REAL NOT NULL CHECK (confidence >= 0 AND confidence <= 1),
    reasoning_tags_json TEXT NOT NULL,
    issue_summary TEXT NOT NULL,
    customer_name TEXT,
    order_id TEXT,
    body_hash TEXT NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY (thread_id) REFERENCES email_threads(id) ON DELETE CASCADE,
    FOREIGN KEY (ticket_id) REFERENCES tickets(id) ON DELETE SET NULL
  );

  CREATE TABLE IF NOT EXISTS ticket_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ticket_id INTEGER NOT NULL,
    event_type TEXT NOT NULL,
    field_name TEXT,
    old_value TEXT,
    new_value TEXT,
    description TEXT NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY (ticket_id) REFERENCES tickets(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS sla_config (
    urgency TEXT PRIMARY KEY CHECK (urgency IN ('Critical', 'High', 'Medium', 'Low')),
    response_minutes INTEGER NOT NULL CHECK (response_minutes > 0),
    warning_minutes INTEGER NOT NULL CHECK (warning_minutes >= 0),
    escalation_minutes INTEGER NOT NULL CHECK (escalation_minutes >= 0),
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS workflow_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ticket_id INTEGER NOT NULL,
    from_stage TEXT,
    to_stage TEXT NOT NULL,
    actor TEXT NOT NULL DEFAULT 'system',
    created_at TEXT NOT NULL,
    FOREIGN KEY (ticket_id) REFERENCES tickets(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_emails_ticket_id ON emails(ticket_id);
  CREATE INDEX IF NOT EXISTS idx_emails_thread_id ON emails(thread_id);
  CREATE INDEX IF NOT EXISTS idx_emails_sender_received ON emails(sender_email, received_at);
  CREATE INDEX IF NOT EXISTS idx_tickets_stage ON tickets(workflow_stage);
  CREATE INDEX IF NOT EXISTS idx_tickets_sla ON tickets(sla_due_at, status);
  CREATE INDEX IF NOT EXISTS idx_threads_sender ON email_threads(sender_email, updated_at);
`;

const DEFAULT_SLA_CONFIG = [
  ["Critical", 60, 15, 30],
  ["High", 240, 60, 60],
  ["Medium", 1440, 240, 240],
  ["Low", 4320, 720, 720]
];

function initializeSchema(db) {
  db.exec(SCHEMA);
  const insert = db.prepare(`
    INSERT OR IGNORE INTO sla_config
      (urgency, response_minutes, warning_minutes, escalation_minutes, updated_at)
    VALUES (?, ?, ?, ?, ?)
  `);
  const now = new Date().toISOString();
  const seed = db.transaction(() => {
    DEFAULT_SLA_CONFIG.forEach(([urgency, response, warning, escalation]) => {
      insert.run(urgency, response, warning, escalation, now);
    });
  });
  seed();
}

module.exports = { initializeSchema };
