CREATE DATABASE IF NOT EXISTS smart_email_triage;
USE smart_email_triage;

-- 1. Users
CREATE TABLE users (
    user_id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(100),
    email VARCHAR(150) UNIQUE,
    password_hash VARCHAR(255),
    role ENUM('Admin','Support') DEFAULT 'Support'
);

-- 2. Categories
CREATE TABLE categories (
    category_id INT AUTO_INCREMENT PRIMARY KEY,
    category_name VARCHAR(100) UNIQUE,
    sla_hours INT NOT NULL
);

INSERT INTO categories (category_name, sla_hours)
VALUES
('Bug Reports', 4),
('Refund Requests', 24),
('General Inquiries', 48),
('Spam', 0);

-- 3. Email Threads
CREATE TABLE email_threads (
    thread_id INT AUTO_INCREMENT PRIMARY KEY,
    customer_email VARCHAR(150),
    subject VARCHAR(255),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 4. Emails
CREATE TABLE emails (
    email_id INT AUTO_INCREMENT PRIMARY KEY,
    thread_id INT,
    sender_name VARCHAR(100),
    sender_email VARCHAR(150),
    subject VARCHAR(255),
    email_body TEXT,
    category_id INT,
    urgency ENUM('Critical','High','Medium','Low'),
    sentiment VARCHAR(50),
    confidence_score DECIMAL(5,2),
    order_id VARCHAR(100),
    issue_summary TEXT,
    requested_action TEXT,
    received_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (thread_id) REFERENCES email_threads(thread_id),
    FOREIGN KEY (category_id) REFERENCES categories(category_id)
);

-- 5. Tickets
CREATE TABLE tickets (
    ticket_id INT AUTO_INCREMENT PRIMARY KEY,
    email_id INT,
    thread_id INT,
    ticket_title VARCHAR(255),
    description TEXT,
    priority ENUM('Critical','High','Medium','Low'),
    status ENUM('New','Draft Ready','Ticket Created','Resolved')
        DEFAULT 'New',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP,
    FOREIGN KEY (email_id) REFERENCES emails(email_id),
    FOREIGN KEY (thread_id) REFERENCES email_threads(thread_id)
);

-- 6. Reply Drafts
CREATE TABLE reply_drafts (
    draft_id INT AUTO_INCREMENT PRIMARY KEY,
    ticket_id INT,
    reply_content TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (ticket_id) REFERENCES tickets(ticket_id)
);

-- 7. SLA Tracking
CREATE TABLE sla_tracking (
    sla_id INT AUTO_INCREMENT PRIMARY KEY,
    ticket_id INT UNIQUE,
    deadline DATETIME,
    sla_status ENUM('On Track','Approaching','Overdue','Completed')
        DEFAULT 'On Track',
    resolved_at DATETIME NULL,
    FOREIGN KEY (ticket_id) REFERENCES tickets(ticket_id)
);

-- 8. Ticket History
CREATE TABLE ticket_history (
    history_id INT AUTO_INCREMENT PRIMARY KEY,
    ticket_id INT,
    old_status VARCHAR(50),
    new_status VARCHAR(50),
    changed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (ticket_id) REFERENCES tickets(ticket_id)
);