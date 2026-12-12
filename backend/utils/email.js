"use strict";

const crypto = require("node:crypto");
const { HttpError } = require("./errors");

const MAX_FIELD_LENGTH = 10000;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ORDER_ID_PATTERN = /\b(?:order|account|invoice)\s*(?:id|number|#)?\s*[:#-]?\s*([A-Z0-9][A-Z0-9-]{2,})\b/i;
const EXPLICIT_NAME_PATTERN = /\b(?:my name is|this is|i am|i'm)\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+){0,2})\b/;

function trimField(value, field, required = false) {
  if (value === undefined || value === null) value = "";
  if (typeof value !== "string" && typeof value !== "number") {
    throw new HttpError(400, `${field} must be a string.`);
  }
  const normalized = String(value).trim();
  if (required && !normalized) throw new HttpError(400, `${field} is required.`);
  if (normalized.length > MAX_FIELD_LENGTH) {
    throw new HttpError(400, `${field} must be no longer than ${MAX_FIELD_LENGTH} characters.`);
  }
  return normalized;
}

function normalizeEmailInput(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new HttpError(400, "Each email must be an object.");
  }

  let sender = trimField(input.sender || input.from || input.sender_name, "sender");
  let senderEmail = trimField(
    input.senderEmail || input.senderemail || input.email || input.customerEmail,
    "senderEmail"
  );
  let subject = trimField(input.subject, "subject");
  let body = trimField(input.body || input.message || input.email_body, "body");
  let customerName = trimField(input.customerName || input.customername, "customerName");
  let orderId = trimField(input.orderId || input.orderid || input.order_id || input.order, "orderId");
  let receivedAt = trimField(input.receivedAt || input.date, "receivedAt");

  if (sender && !senderEmail) {
    const address = sender.match(/<([^<>]+)>/);
    if (address && EMAIL_PATTERN.test(address[1])) senderEmail = address[1];
  }

  const headerText = `${sender}\n${subject}\n${body}`;
  if (!senderEmail) {
    const address = headerText.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
    if (address) senderEmail = address[0];
  }
  if (!senderEmail) {
    throw new HttpError(400, "A sender email address is required (senderEmail or an address in From).");
  }
  if (!EMAIL_PATTERN.test(senderEmail)) throw new HttpError(400, "senderEmail must be a valid email address.");

  if (sender.includes("<")) {
    const display = sender.match(/^\s*(.*?)\s*<[^<>]+>\s*$/);
    if (display && display[1]) sender = display[1].replace(/^["']|["']$/g, "").trim();
  }

  if (!subject || !body) {
    const parsed = parsePastedEmail(input.rawEmail || input.pastedEmail || body);
    subject = subject || parsed.subject;
    body = body || parsed.body;
  }
  if (!subject) throw new HttpError(400, "subject is required.");
  if (!body) throw new HttpError(400, "body is required.");

  if (!customerName) {
    const explicit = body.match(EXPLICIT_NAME_PATTERN);
    customerName = explicit ? explicit[1].trim() : "";
  }
  if (!orderId) {
    const match = `${subject}\n${body}`.match(ORDER_ID_PATTERN);
    orderId = match ? match[1].replace(/[.,;:!?)]$/, "") : "";
  }

  const date = receivedAt ? new Date(receivedAt) : new Date();
  if (Number.isNaN(date.getTime())) throw new HttpError(400, "receivedAt must be a valid date.");

  return {
    sender: sender || senderEmail,
    senderEmail: senderEmail.toLowerCase(),
    subject,
    body,
    customerName: customerName || null,
    orderId: orderId || null,
    receivedAt: date.toISOString()
  };
}

function parsePastedEmail(raw) {
  const text = trimField(raw, "email");
  const from = text.match(/^From:\s*(.+)$/im);
  const subject = text.match(/^Subject:\s*(.+)$/im);
  const orderId = text.match(/^(?:Order|Account|Invoice)\s*(?:ID|Number)?\s*:\s*(.+)$/im);
  const body = text
    .replace(/^From:\s*.+$/im, "")
    .replace(/^Subject:\s*.+$/im, "")
    .replace(/^(?:Date|Order|Account|Invoice)\s*(?:ID)?:\s*.+$/im, "")
    .trim();

  return {
    sender: from ? from[1].trim() : "",
    subject: subject ? subject[1].trim() : "",
    orderId: orderId ? orderId[1].trim() : "",
    body
  };
}

function getBodyHash(body) {
  const normalized = body.toLowerCase().replace(/\s+/g, " ").trim();
  return crypto.createHash("sha256").update(normalized).digest("hex");
}

module.exports = { normalizeEmailInput, parsePastedEmail, getBodyHash, EMAIL_PATTERN };
