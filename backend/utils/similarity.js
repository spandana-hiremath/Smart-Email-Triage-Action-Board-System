"use strict";

const STOP_WORDS = new Set([
  "a", "an", "and", "are", "as", "at", "be", "but", "by", "can", "could",
  "for", "from", "have", "i", "in", "is", "it", "me", "my", "of", "on",
  "or", "our", "please", "the", "this", "to", "was", "we", "with", "you",
  "your", "re", "fw", "fwd"
]);

const SEMANTIC_SYNONYMS = new Map([
  ["reimbursement", "refund"],
  ["reimburse", "refund"],
  ["refunded", "refund"],
  ["chargeback", "refund"],
  ["moneyback", "refund"],
  ["repayment", "refund"],
  ["payment", "payment"],
  ["transaction", "payment"],
  ["charge", "payment"],
  ["charged", "payment"],
  ["billing", "payment"],
  ["missing", "missing"],
  ["notreceived", "missing"],
  ["notarrived", "missing"],
  ["unreceived", "missing"],
  ["absent", "missing"],
  ["delayed", "delayed"],
  ["late", "delayed"],
  ["overdue", "delayed"],
  ["pending", "pending"],
  ["processing", "pending"],
  ["package", "package"],
  ["parcel", "package"],
  ["shipment", "package"],
  ["delivery", "package"],
  ["returned", "returned"],
  ["return", "returned"],
  ["rejected", "returned"],
  ["bank", "account"],
  ["account", "account"],
  ["purchase", "order"],
  ["order", "order"],
  ["cancelled", "cancelled"],
  ["canceled", "cancelled"],
  ["cancel", "cancelled"],
  ["confirmation", "confirmation"],
  ["confirmed", "confirmation"],
  ["confirm", "confirmation"],
  ["modified", "modified"],
  ["modify", "modified"],
  ["change", "modified"],
  ["changed", "modified"],
  ["crash", "failure"],
  ["crashed", "failure"],
  ["error", "failure"],
  ["failed", "failure"],
  ["failure", "failure"],
  ["bug", "failure"],
  ["login", "login"],
  ["signin", "login"],
  ["logon", "login"],
  ["access", "login"],
  ["password", "password"],
  ["reset", "password"],
  ["locked", "login"],
  ["twice", "duplicate"],
  ["double", "duplicate"],
  ["duplicated", "duplicate"],
  ["duplicate", "duplicate"],
  ["check", "check"],
  ["verify", "check"],
  ["investigate", "check"],
  ["review", "check"],
  ["status", "status"],
  ["update", "status"],
  ["help", "support"],
  ["support", "support"],
  ["assist", "support"]
]);

const SEMANTIC_PHRASES = [
  [/money\s+(?:has\s+)?not\s+(?:arrived|reached|been received)/g, "missing money"],
  [/not\s+(?:received|arrived|reached)/g, "missing"],
  [/still\s+(?:missing|pending|not received)/g, "missing pending"],
  [/charged\s+(?:two|twice|double)/g, "duplicate payment"],
  [/two\s+(?:payments|charges)/g, "duplicate payment"],
  [/refund\s+(?:is\s+)?still\s+(?:pending|missing)/g, "refund missing"],
  [/money\s+back/g, "refund"],
  [/log\s*in/g, "login"],
  [/sign\s*in/g, "login"],
  [/reset\s+(?:my\s+)?password/g, "password reset"],
  [/application\s+(?:crashes|failed|fails)/g, "failure"],
  [/not\s+working/g, "failure"]
];

function normalizeSubject(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/^\s*(?:(?:re|fw|fwd)\s*:\s*)+/i, "")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function tokenize(value) {
  return new Set(
    normalizeSubject(value)
      .split(" ")
      .filter((token) => token.length > 1 && !STOP_WORDS.has(token))
  );
}

function semanticTokens(value) {
  let normalized = normalizeSubject(value);
  SEMANTIC_PHRASES.forEach(([pattern, replacement]) => {
    normalized = normalized.replace(pattern, replacement);
  });
  return new Set(
    normalized
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter((token) => token.length > 1 && !STOP_WORDS.has(token))
      .map((token) => SEMANTIC_SYNONYMS.get(token) || token)
  );
}

function jaccardSimilarity(left, right) {
  const leftTokens = tokenize(left);
  const rightTokens = tokenize(right);
  if (!leftTokens.size || !rightTokens.size) return 0;

  let intersection = 0;
  leftTokens.forEach((token) => {
    if (rightTokens.has(token)) intersection += 1;
  });

  const union = leftTokens.size + rightTokens.size - intersection;
  return union ? intersection / union : 0;
}

function semanticSimilarity(left, right) {
  const leftTokens = semanticTokens(left);
  const rightTokens = semanticTokens(right);
  if (!leftTokens.size || !rightTokens.size) return 0;

  let intersection = 0;
  leftTokens.forEach((token) => {
    if (rightTokens.has(token)) intersection += 1;
  });
  const union = leftTokens.size + rightTokens.size - intersection;
  return union ? intersection / union : 0;
}

function findComplaintMatch(email, candidates) {
  let best = null;
  for (const candidate of candidates) {
    if (candidate.category !== email.category) continue;

    const subjectSimilarity = jaccardSimilarity(email.subject, candidate.subject);
    const bodySimilarity = jaccardSimilarity(email.body, candidate.body);
    const semanticSubjectSimilarity = semanticSimilarity(email.subject, candidate.subject);
    const semanticBodySimilarity = semanticSimilarity(email.body, candidate.body);
    const sameOrder = Boolean(email.orderId && candidate.order_id &&
      email.orderId.toLowerCase() === candidate.order_id.toLowerCase());
    const exactBody = email.bodyHash === candidate.body_hash;

    const semanticMatch = (
      semanticBodySimilarity >= 0.45 &&
      (sameOrder || semanticSubjectSimilarity >= 0.35)
    ) || (
      semanticSubjectSimilarity >= 0.7 &&
      semanticBodySimilarity >= 0.25
    );

    if (exactBody || subjectSimilarity >= 0.7 ||
        (sameOrder && subjectSimilarity >= 0.35) ||
        (subjectSimilarity >= 0.45 && bodySimilarity >= 0.25) ||
        semanticMatch) {
      const score = exactBody ? 1 : Math.max(
        subjectSimilarity,
        sameOrder ? subjectSimilarity + 0.2 : 0,
        (subjectSimilarity + bodySimilarity) / 2,
        semanticSubjectSimilarity,
        semanticBodySimilarity
      );
      if (!best || score > best.score) {
        best = {
          ...candidate,
          score,
          exactBody,
          semanticMatch,
          duplicateType: exactBody ? "exact" : semanticMatch ? "semantic" : "follow-up"
        };
      }
    }
  }
  return best;
}

module.exports = {
  normalizeSubject,
  jaccardSimilarity,
  semanticSimilarity,
  findComplaintMatch
};
