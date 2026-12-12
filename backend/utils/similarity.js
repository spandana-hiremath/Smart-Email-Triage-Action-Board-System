"use strict";

const STOP_WORDS = new Set([
  "a", "an", "and", "are", "as", "at", "be", "but", "by", "can", "could",
  "for", "from", "have", "i", "in", "is", "it", "me", "my", "of", "on",
  "or", "our", "please", "the", "this", "to", "was", "we", "with", "you",
  "your", "re", "fw", "fwd"
]);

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

function findComplaintMatch(email, candidates) {
  let best = null;
  for (const candidate of candidates) {
    if (candidate.category !== email.category) continue;

    const subjectSimilarity = jaccardSimilarity(email.subject, candidate.subject);
    const bodySimilarity = jaccardSimilarity(email.body, candidate.body);
    const sameOrder = Boolean(email.orderId && candidate.order_id &&
      email.orderId.toLowerCase() === candidate.order_id.toLowerCase());
    const exactBody = email.bodyHash === candidate.body_hash;

    if (exactBody || subjectSimilarity >= 0.7 ||
        (sameOrder && subjectSimilarity >= 0.35) ||
        (subjectSimilarity >= 0.45 && bodySimilarity >= 0.25)) {
      const score = exactBody ? 1 : Math.max(
        subjectSimilarity,
        sameOrder ? subjectSimilarity + 0.2 : 0,
        (subjectSimilarity + bodySimilarity) / 2
      );
      if (!best || score > best.score) best = { ...candidate, score, exactBody };
    }
  }
  return best;
}

module.exports = { normalizeSubject, jaccardSimilarity, findComplaintMatch };
