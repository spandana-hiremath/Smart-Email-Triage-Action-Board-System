"use strict";

const classifier = require("../../frontend/js/email-classifier");

const URGENCY_RANK = { Low: 1, Medium: 2, High: 3, Critical: 4 };

function summarizeIssue(subject, body) {
  const text = String(body || "").replace(/\s+/g, " ").trim();
  if (!text) return String(subject || "Customer request").slice(0, 180);
  const firstSentence = text.split(/(?<=[.!?])\s+/)[0];
  return (firstSentence || text).slice(0, 180);
}

function classifyEmail(email) {
  const result = classifier.classifyEmail({ subject: email.subject, body: email.body });
  const tags = result.reasoningTags;
  let confidence = 0.62;
  if (tags.some((tag) => tag.includes("spam indicators") ||
      tag.includes("refund terminology") || tag.includes("bug or failure"))) confidence = 0.88;
  if (result.urgency === "Critical") confidence = Math.max(confidence, 0.91);
  if (result.sentiment === "Frustrated") confidence = Math.max(confidence, 0.86);

  return {
    ...result,
    confidence,
    issueSummary: summarizeIssue(email.subject, email.body)
  };
}

function maxUrgency(current, incoming) {
  return URGENCY_RANK[incoming] > URGENCY_RANK[current] ? incoming : current;
}

module.exports = {
  classifyEmail,
  summarizeIssue,
  maxUrgency,
  supportTypeFor: classifier.supportTypeFor,
  URGENCY_RANK
};
