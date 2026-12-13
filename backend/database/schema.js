"use strict";

const CATEGORY_CHECK = "'Payment', 'Shopping', 'Orders', 'Delivery', 'Refunds', 'Account Issues', 'Technical Support', 'General Enquiries', 'Spam'";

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
    is_demo INTEGER NOT NULL DEFAULT 0 CHECK (is_demo IN (0, 1)),
    FOREIGN KEY (ticket_id) REFERENCES tickets(id) ON DELETE SET NULL
  );

  CREATE TABLE IF NOT EXISTS tickets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    public_id TEXT UNIQUE,
    thread_id INTEGER,
    subject TEXT NOT NULL,
    category TEXT NOT NULL CHECK (category IN (${CATEGORY_CHECK})),
    urgency TEXT NOT NULL CHECK (urgency IN ('Critical', 'High', 'Medium', 'Low')),
    priority TEXT NOT NULL CHECK (priority IN ('Critical', 'High', 'Medium', 'Low')),
    sentiment TEXT NOT NULL CHECK (sentiment IN ('Positive', 'Neutral', 'Negative', 'Frustrated')),
    confidence REAL NOT NULL CHECK (confidence >= 0 AND confidence <= 1),
    reasoning_tags_json TEXT NOT NULL,
    issue_summary TEXT NOT NULL,
    suggested_action TEXT NOT NULL DEFAULT '',
    customer_name TEXT,
    customer_email TEXT NOT NULL,
    order_id TEXT,
    status TEXT NOT NULL DEFAULT 'New' CHECK (status IN ('New', 'In Progress', 'Waiting for Customer', 'Resolved', 'Closed')),
    workflow_stage TEXT NOT NULL DEFAULT 'New' CHECK (workflow_stage IN ('New', 'Draft Ready', 'Ticket Created', 'Resolved')),
    resolution_note TEXT,
    assigned_agent TEXT,
    sla_due_at TEXT NOT NULL,
    sla_status TEXT NOT NULL DEFAULT 'on_track' CHECK (sla_status IN ('on_track', 'approaching', 'overdue')),
    escalated INTEGER NOT NULL DEFAULT 0 CHECK (escalated IN (0, 1)),
    is_demo INTEGER NOT NULL DEFAULT 0 CHECK (is_demo IN (0, 1)),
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
    category TEXT NOT NULL CHECK (category IN (${CATEGORY_CHECK})),
    urgency TEXT NOT NULL CHECK (urgency IN ('Critical', 'High', 'Medium', 'Low')),
    sentiment TEXT NOT NULL CHECK (sentiment IN ('Positive', 'Neutral', 'Negative', 'Frustrated')),
    confidence REAL NOT NULL CHECK (confidence >= 0 AND confidence <= 1),
    reasoning_tags_json TEXT NOT NULL,
    issue_summary TEXT NOT NULL,
    suggested_action TEXT NOT NULL DEFAULT '',
    customer_name TEXT,
    order_id TEXT,
    processing_status TEXT NOT NULL DEFAULT 'processed' CHECK (processing_status IN ('processed', 'review_needed', 'spam_filtered')),
    body_hash TEXT NOT NULL,
    created_at TEXT NOT NULL,
    is_demo INTEGER NOT NULL DEFAULT 0 CHECK (is_demo IN (0, 1)),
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
    author TEXT NOT NULL DEFAULT 'system',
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

  CREATE TABLE IF NOT EXISTS demo_batches (
    batch_key TEXT PRIMARY KEY,
    label TEXT NOT NULL,
    seeded_at TEXT NOT NULL,
    email_count INTEGER NOT NULL,
    ticket_count INTEGER NOT NULL
  );
`;

const DEFAULT_SLA_CONFIG = [
  ["Critical", 60, 15, 30],
  ["High", 240, 60, 60],
  ["Medium", 1440, 240, 240],
  ["Low", 4320, 720, 720]
];

function initializeSchema(db) {
  db.exec(SCHEMA);
  db.exec(`
    DROP TABLE IF EXISTS personal_tasks;
    DROP TABLE IF EXISTS personal_emails;
    DROP TABLE IF EXISTS gmail_connections;
    DROP TABLE IF EXISTS gmail_oauth_states;
    DROP TABLE IF EXISTS app_sessions;
    DROP TABLE IF EXISTS ticket_drafts;
  `);
  ensureColumn(db, "tickets", "resolution_note", "TEXT");
  ensureColumn(db, "tickets", "assigned_agent", "TEXT");
  ensureColumn(db, "tickets", "suggested_action", "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, "tickets", "is_demo", "INTEGER NOT NULL DEFAULT 0 CHECK (is_demo IN (0, 1))");
  ensureColumn(db, "emails", "processing_status", "TEXT NOT NULL DEFAULT 'processed' CHECK (processing_status IN ('processed', 'review_needed', 'spam_filtered'))");
  ensureColumn(db, "emails", "suggested_action", "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, "emails", "is_demo", "INTEGER NOT NULL DEFAULT 0 CHECK (is_demo IN (0, 1))");
  ensureColumn(db, "email_threads", "is_demo", "INTEGER NOT NULL DEFAULT 0 CHECK (is_demo IN (0, 1))");
  ensureColumn(db, "ticket_history", "author", "TEXT NOT NULL DEFAULT 'system'");
  migrateTicketStatuses(db);
  migrateCategories(db);
  migrateTicketManagement(db);
  tagRecognizedLegacyDemoRecords(db);
  normalizeDemoAssignments(db);
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_emails_ticket_id ON emails(ticket_id);
    CREATE INDEX IF NOT EXISTS idx_emails_thread_id ON emails(thread_id);
    CREATE INDEX IF NOT EXISTS idx_emails_sender_received ON emails(sender_email, received_at);
    CREATE INDEX IF NOT EXISTS idx_tickets_stage ON tickets(workflow_stage);
    CREATE INDEX IF NOT EXISTS idx_tickets_sla ON tickets(sla_due_at, status);
    CREATE INDEX IF NOT EXISTS idx_threads_sender ON email_threads(sender_email, updated_at);
  `);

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

function migrateCategories(db) {
  const definition = db.prepare(`
    SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'emails'
  `).get()?.sql || "";
  if (definition.includes("'Payment'")) return;

  const foreignKeysEnabled = db.prepare("PRAGMA foreign_keys").get().foreign_keys === 1;
  db.pragma("foreign_keys = OFF");
  try {
    db.exec("BEGIN IMMEDIATE");
    db.exec(`
      CREATE TABLE email_threads_new (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        subject_normalized TEXT NOT NULL,
        sender_email TEXT NOT NULL,
        order_id TEXT,
        category TEXT NOT NULL,
        ticket_id INTEGER,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        is_demo INTEGER NOT NULL DEFAULT 0 CHECK (is_demo IN (0, 1)),
        FOREIGN KEY (ticket_id) REFERENCES tickets_new(id) ON DELETE SET NULL
      );
      CREATE TABLE tickets_new (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        public_id TEXT UNIQUE,
        thread_id INTEGER,
        subject TEXT NOT NULL,
        category TEXT NOT NULL CHECK (category IN (${CATEGORY_CHECK})),
        urgency TEXT NOT NULL CHECK (urgency IN ('Critical', 'High', 'Medium', 'Low')),
        priority TEXT NOT NULL CHECK (priority IN ('Critical', 'High', 'Medium', 'Low')),
        sentiment TEXT NOT NULL CHECK (sentiment IN ('Positive', 'Neutral', 'Negative', 'Frustrated')),
        confidence REAL NOT NULL CHECK (confidence >= 0 AND confidence <= 1),
        reasoning_tags_json TEXT NOT NULL,
        issue_summary TEXT NOT NULL,
        suggested_action TEXT NOT NULL DEFAULT '',
        customer_name TEXT,
        customer_email TEXT NOT NULL,
        order_id TEXT,
        status TEXT NOT NULL DEFAULT 'New' CHECK (status IN ('New', 'In Progress', 'Waiting for Customer', 'Resolved', 'Closed')),
        workflow_stage TEXT NOT NULL DEFAULT 'New' CHECK (workflow_stage IN ('New', 'Draft Ready', 'Ticket Created', 'Resolved')),
        resolution_note TEXT,
        assigned_agent TEXT,
        sla_due_at TEXT NOT NULL,
        sla_status TEXT NOT NULL DEFAULT 'on_track' CHECK (sla_status IN ('on_track', 'approaching', 'overdue')),
        escalated INTEGER NOT NULL DEFAULT 0 CHECK (escalated IN (0, 1)),
        is_demo INTEGER NOT NULL DEFAULT 0 CHECK (is_demo IN (0, 1)),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        resolved_at TEXT,
        FOREIGN KEY (thread_id) REFERENCES email_threads_new(id) ON DELETE SET NULL
      );
      CREATE TABLE emails_new (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        thread_id INTEGER NOT NULL,
        ticket_id INTEGER,
        sender TEXT NOT NULL,
        sender_email TEXT NOT NULL,
        subject TEXT NOT NULL,
        body TEXT NOT NULL,
        received_at TEXT NOT NULL,
        category TEXT NOT NULL CHECK (category IN (${CATEGORY_CHECK})),
        urgency TEXT NOT NULL CHECK (urgency IN ('Critical', 'High', 'Medium', 'Low')),
        sentiment TEXT NOT NULL CHECK (sentiment IN ('Positive', 'Neutral', 'Negative', 'Frustrated')),
        confidence REAL NOT NULL CHECK (confidence >= 0 AND confidence <= 1),
        reasoning_tags_json TEXT NOT NULL,
        issue_summary TEXT NOT NULL,
        suggested_action TEXT NOT NULL DEFAULT '',
        customer_name TEXT,
        order_id TEXT,
        processing_status TEXT NOT NULL DEFAULT 'processed' CHECK (processing_status IN ('processed', 'review_needed', 'spam_filtered')),
        body_hash TEXT NOT NULL,
        created_at TEXT NOT NULL,
        is_demo INTEGER NOT NULL DEFAULT 0 CHECK (is_demo IN (0, 1)),
        FOREIGN KEY (thread_id) REFERENCES email_threads_new(id) ON DELETE CASCADE,
        FOREIGN KEY (ticket_id) REFERENCES tickets_new(id) ON DELETE SET NULL
      );
      INSERT INTO email_threads_new
        (id, subject_normalized, sender_email, order_id, category, ticket_id, created_at, updated_at, is_demo)
      SELECT id, subject_normalized, sender_email, order_id,
        CASE category
          WHEN 'Bug Report' THEN 'Technical Support'
          WHEN 'Refund Request' THEN 'Refunds'
          WHEN 'General Inquiry' THEN 'General Enquiries'
          ELSE category
        END, ticket_id, created_at, updated_at, is_demo
      FROM email_threads;
      INSERT INTO tickets_new (
        id, public_id, thread_id, subject, category, urgency, priority, sentiment,
        confidence, reasoning_tags_json, issue_summary, suggested_action, customer_name,
        customer_email, order_id, status, workflow_stage, resolution_note, assigned_agent,
        sla_due_at, sla_status, escalated, is_demo, created_at, updated_at, resolved_at
      )
      SELECT id, public_id, thread_id, subject,
        CASE category
          WHEN 'Bug Report' THEN 'Technical Support'
          WHEN 'Refund Request' THEN 'Refunds'
          WHEN 'General Inquiry' THEN 'General Enquiries'
          ELSE category
        END, urgency, priority, sentiment, confidence, reasoning_tags_json, issue_summary,
        CASE WHEN suggested_action = '' THEN 'Review the customer request and provide an appropriate response.'
          ELSE suggested_action END,
        customer_name, customer_email, order_id,
        CASE status
          WHEN 'Open' THEN 'New'
          WHEN 'Pending' THEN 'Waiting for Customer'
          WHEN 'Escalated' THEN 'In Progress'
          ELSE status
        END, workflow_stage, resolution_note,
        assigned_agent, sla_due_at, sla_status, escalated, is_demo, created_at, updated_at, resolved_at
      FROM tickets;
      INSERT INTO emails_new (
        id, thread_id, ticket_id, sender, sender_email, subject, body, received_at,
        category, urgency, sentiment, confidence, reasoning_tags_json, issue_summary,
        suggested_action, customer_name, order_id, processing_status, body_hash, created_at, is_demo
      )
      SELECT id, thread_id, ticket_id, sender, sender_email, subject, body, received_at,
        CASE category
          WHEN 'Bug Report' THEN 'Technical Support'
          WHEN 'Refund Request' THEN 'Refunds'
          WHEN 'General Inquiry' THEN 'General Enquiries'
          ELSE category
        END, urgency, sentiment, confidence, reasoning_tags_json, issue_summary,
        CASE WHEN suggested_action = '' THEN 'Review the customer request and provide an appropriate response.'
          ELSE suggested_action END,
        customer_name, order_id, processing_status, body_hash, created_at, is_demo
      FROM emails;
      DROP TABLE emails;
      DROP TABLE email_threads;
      DROP TABLE tickets;
      ALTER TABLE email_threads_new RENAME TO email_threads;
      ALTER TABLE tickets_new RENAME TO tickets;
      ALTER TABLE emails_new RENAME TO emails;
      COMMIT;
    `);
  } catch (error) {
    try {
      db.exec("ROLLBACK");
    } catch {
      // The transaction may already have rolled back.
    }
    throw error;
  } finally {
    db.pragma(`foreign_keys = ${foreignKeysEnabled ? "ON" : "OFF"}`);
  }
}

function tagRecognizedLegacyDemoRecords(db) {
  const knownExamples = [
    ["maya.patel@example.com", "Production checkout crashes with a 500 error"],
    ["liam.walker@example.com", "Refund still missing after 10 days"],
    ["priya.singh@example.com", "Question about changing my account plan"],
    ["promo-deals@example.net", "WIN a free gift card - act now"],
    ["noah.kim@example.com", "Invoice PDF is missing the tax breakdown"],
    ["riley.chen@example.com", "Checkout service unavailable"],
    ["alex.rivera@example.test", "Refund was charged twice"]
  ];
  const markEmail = db.prepare(`
    UPDATE emails SET is_demo = 1
    WHERE lower(sender_email) = lower(?) AND subject = ? AND is_demo = 0
  `);
  const tagged = knownExamples.reduce(
    (count, [sender, subject]) => count + markEmail.run(sender, subject).changes,
    0
  );
  if (!tagged) return;

  db.exec(`
    UPDATE tickets SET is_demo = 1
    WHERE id IN (SELECT ticket_id FROM emails WHERE is_demo = 1 AND ticket_id IS NOT NULL)
      AND NOT EXISTS (
        SELECT 1 FROM emails real_email
        WHERE real_email.ticket_id = tickets.id AND real_email.is_demo = 0
      );
    UPDATE email_threads SET is_demo = 1
    WHERE id IN (SELECT thread_id FROM emails WHERE is_demo = 1)
      AND NOT EXISTS (
        SELECT 1 FROM emails real_email
        WHERE real_email.thread_id = email_threads.id AND real_email.is_demo = 0
      );
  `);
  const ticketCount = db.prepare("SELECT COUNT(*) AS count FROM tickets WHERE is_demo = 1").get().count;
  const seededAt = db.prepare(`
    SELECT MIN(created_at) AS created_at FROM emails WHERE is_demo = 1
  `).get().created_at || new Date().toISOString();
  db.prepare(`
    INSERT OR IGNORE INTO demo_batches (batch_key, label, seeded_at, email_count, ticket_count)
    VALUES ('legacy-demo-v1', 'Previously loaded fictional sample records', ?, ?, ?)
  `).run(seededAt, tagged, ticketCount);
}

function normalizeDemoAssignments(db) {
  const assignments = [
    ["Avery Brooks", "Alex Johnson"],
    ["Jordan Ellis", "Sarah Williams"],
    ["Morgan Patel", "David Miller"],
    ["Riley Chen", "Emma Wilson"],
    ["Taylor Kim", "Alex Johnson"]
  ];
  const updateAssignment = db.prepare(`
    UPDATE tickets SET assigned_agent = ?, updated_at = ?
    WHERE id = ? AND is_demo = 1
  `);
  const insertHistory = db.prepare(`
    INSERT INTO ticket_history
      (ticket_id, event_type, field_name, old_value, new_value, description, author, created_at)
    VALUES (?, 'ticket_assigned', 'assigned_agent', ?, ?, ?, 'system', ?)
  `);
  const normalize = db.transaction(() => {
    assignments.forEach(([oldAgent, newAgent]) => {
      const rows = db.prepare(`
        SELECT id FROM tickets WHERE is_demo = 1 AND assigned_agent = ?
      `).all(oldAgent);
      rows.forEach(({ id }) => {
        const now = new Date().toISOString();
        updateAssignment.run(newAgent, now, id);
        insertHistory.run(
          id, oldAgent, newAgent,
          `Demo ticket reassigned from ${oldAgent} to ${newAgent} for the current support roster.`,
          now
        );
      });
    });
    db.exec(`
      UPDATE ticket_history
      SET description = (
        SELECT 'Judge demo state: ' || tickets.status || '; assigned to ' ||
          COALESCE(tickets.assigned_agent, 'Unassigned') || '.'
        FROM tickets
        WHERE tickets.id = ticket_history.ticket_id
      )
      WHERE event_type = 'demo_state_set'
        AND ticket_id IN (SELECT id FROM tickets WHERE is_demo = 1)
    `);
  });
  normalize();
}

function ensureColumn(db, table, column, definition) {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all();
  if (!columns.some((item) => item.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

function migrateTicketStatuses(db) {
  const definition = db.prepare(`
    SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'tickets'
  `).get()?.sql || "";
  if (definition.includes("'Waiting for Customer'") && definition.includes("'Closed'")) return;
  if (definition.includes("'Pending'")) return;

  const foreignKeysEnabled = db.prepare("PRAGMA foreign_keys").get().foreign_keys === 1;
  db.pragma("foreign_keys = OFF");
  try {
    db.exec("BEGIN IMMEDIATE");
    db.exec(`
      CREATE TABLE tickets_expanded (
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
        suggested_action TEXT NOT NULL DEFAULT '',
        customer_name TEXT,
        customer_email TEXT NOT NULL,
        order_id TEXT,
        status TEXT NOT NULL DEFAULT 'Open' CHECK (status IN ('New', 'Open', 'In Progress', 'Pending', 'Resolved', 'Escalated')),
        workflow_stage TEXT NOT NULL DEFAULT 'New' CHECK (workflow_stage IN ('New', 'Draft Ready', 'Ticket Created', 'Resolved')),
        resolution_note TEXT,
        assigned_agent TEXT,
        sla_due_at TEXT NOT NULL,
        sla_status TEXT NOT NULL DEFAULT 'on_track' CHECK (sla_status IN ('on_track', 'approaching', 'overdue')),
        escalated INTEGER NOT NULL DEFAULT 0 CHECK (escalated IN (0, 1)),
        is_demo INTEGER NOT NULL DEFAULT 0 CHECK (is_demo IN (0, 1)),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        resolved_at TEXT,
        FOREIGN KEY (thread_id) REFERENCES email_threads(id) ON DELETE SET NULL
      );
      INSERT INTO tickets_expanded (
        id, public_id, thread_id, subject, category, urgency, priority, sentiment,
        confidence, reasoning_tags_json, issue_summary, suggested_action, customer_name, customer_email,
        order_id, status, workflow_stage, resolution_note, assigned_agent, sla_due_at,
        sla_status, escalated, is_demo, created_at, updated_at, resolved_at
      )
      SELECT id, public_id, thread_id, subject, category, urgency, priority, sentiment,
        confidence, reasoning_tags_json, issue_summary, suggested_action, customer_name, customer_email,
        order_id, status, workflow_stage, resolution_note, assigned_agent, sla_due_at,
        sla_status, escalated, is_demo, created_at, updated_at, resolved_at
      FROM tickets;
      DROP TABLE tickets;
      ALTER TABLE tickets_expanded RENAME TO tickets;
      COMMIT;
    `);
  } catch (error) {
    try {
      db.exec("ROLLBACK");
    } catch {
      // The transaction may already have rolled back.
    }
    throw error;
  } finally {
    db.pragma(`foreign_keys = ${foreignKeysEnabled ? "ON" : "OFF"}`);
  }
}

function migrateTicketManagement(db) {
  const definition = db.prepare(`
    SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'tickets'
  `).get()?.sql || "";
  if (definition.includes("'Waiting for Customer'") && definition.includes("'Closed'")) return;

  const foreignKeysEnabled = db.prepare("PRAGMA foreign_keys").get().foreign_keys === 1;
  db.pragma("foreign_keys = OFF");
  try {
    db.exec("BEGIN IMMEDIATE");
    db.exec(`
      CREATE TABLE tickets_managed (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        public_id TEXT UNIQUE,
        thread_id INTEGER,
        subject TEXT NOT NULL,
        category TEXT NOT NULL CHECK (category IN (${CATEGORY_CHECK})),
        urgency TEXT NOT NULL CHECK (urgency IN ('Critical', 'High', 'Medium', 'Low')),
        priority TEXT NOT NULL CHECK (priority IN ('Critical', 'High', 'Medium', 'Low')),
        sentiment TEXT NOT NULL CHECK (sentiment IN ('Positive', 'Neutral', 'Negative', 'Frustrated')),
        confidence REAL NOT NULL CHECK (confidence >= 0 AND confidence <= 1),
        reasoning_tags_json TEXT NOT NULL,
        issue_summary TEXT NOT NULL,
        suggested_action TEXT NOT NULL DEFAULT '',
        customer_name TEXT,
        customer_email TEXT NOT NULL,
        order_id TEXT,
        status TEXT NOT NULL DEFAULT 'New' CHECK (status IN ('New', 'In Progress', 'Waiting for Customer', 'Resolved', 'Closed')),
        workflow_stage TEXT NOT NULL DEFAULT 'New' CHECK (workflow_stage IN ('New', 'Draft Ready', 'Ticket Created', 'Resolved')),
        resolution_note TEXT,
        assigned_agent TEXT,
        sla_due_at TEXT NOT NULL,
        sla_status TEXT NOT NULL DEFAULT 'on_track' CHECK (sla_status IN ('on_track', 'approaching', 'overdue')),
        escalated INTEGER NOT NULL DEFAULT 0 CHECK (escalated IN (0, 1)),
        is_demo INTEGER NOT NULL DEFAULT 0 CHECK (is_demo IN (0, 1)),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        resolved_at TEXT,
        FOREIGN KEY (thread_id) REFERENCES email_threads(id) ON DELETE SET NULL
      );
      INSERT INTO tickets_managed (
        id, public_id, thread_id, subject, category, urgency, priority, sentiment,
        confidence, reasoning_tags_json, issue_summary, suggested_action, customer_name,
        customer_email, order_id, status, workflow_stage, resolution_note, assigned_agent,
        sla_due_at, sla_status, escalated, is_demo, created_at, updated_at, resolved_at
      )
      SELECT id, public_id, thread_id, subject, category, urgency, priority, sentiment,
        confidence, reasoning_tags_json, issue_summary, suggested_action, customer_name,
        customer_email, order_id,
        CASE status
          WHEN 'Open' THEN 'New'
          WHEN 'Pending' THEN 'Waiting for Customer'
          WHEN 'Escalated' THEN 'In Progress'
          ELSE status
        END,
        workflow_stage, resolution_note, assigned_agent, sla_due_at, sla_status,
        escalated, is_demo, created_at, updated_at, resolved_at
      FROM tickets;
      DROP TABLE tickets;
      ALTER TABLE tickets_managed RENAME TO tickets;
    `);
    const violations = db.prepare("PRAGMA foreign_key_check").all();
    if (violations.length) {
      throw new Error(`Ticket status migration left ${violations.length} foreign key violation(s)`);
    }
    db.exec("COMMIT");
  } catch (error) {
    try {
      db.exec("ROLLBACK");
    } catch {
      // The transaction may already have rolled back.
    }
    throw error;
  } finally {
    db.pragma(`foreign_keys = ${foreignKeysEnabled ? "ON" : "OFF"}`);
  }
}

module.exports = { initializeSchema };
