(function (globalScope) {
  "use strict";

  const CATEGORIES = {
    PAYMENT: "Payment",
    SHOPPING: "Shopping",
    ORDERS: "Orders",
    DELIVERY: "Delivery",
    REFUNDS: "Refunds",
    ACCOUNT_ISSUES: "Account Issues",
    TECHNICAL_SUPPORT: "Technical Support",
    GENERAL_ENQUIRIES: "General Enquiries",
    SPAM: "Spam"
  };

  const URGENCIES = {
    CRITICAL: "Critical",
    HIGH: "High",
    MEDIUM: "Medium",
    LOW: "Low"
  };

  const SENTIMENTS = {
    POSITIVE: "Positive",
    NEUTRAL: "Neutral",
    NEGATIVE: "Negative",
    FRUSTRATED: "Frustrated"
  };

  function supportTypeFor(category) {
    if (category === CATEGORIES.TECHNICAL_SUPPORT) return "Bug Reports";
    if (category === CATEGORIES.REFUNDS) return "Refund Requests";
    if (category === CATEGORIES.SPAM) return "Spam";
    return "General Inquiries";
  }

  const SAMPLE_EMAILS = [
    {
      sender: "maya.patel@example.com",
      subject: "Production checkout crashes with a 500 error",
      orderId: "ORD-48291",
      body: "Our entire checkout is down in production. Customers receive a 500 error whenever they try to pay. This is causing lost sales right now. Please investigate immediately."
    },
    {
      sender: "liam.walker@example.com",
      subject: "Refund still missing after 10 days",
      orderId: "ORD-22740",
      body: "I cancelled my order and requested a refund ten days ago. The money has not arrived and I am extremely frustrated. Please process this urgently."
    },
    {
      sender: "priya.singh@example.com",
      subject: "Question about changing my account plan",
      orderId: "ACC-11820",
      body: "Could you tell me whether I can upgrade from the basic plan to the professional plan before my next billing date? Thank you for the help."
    },
    {
      sender: "promo-deals@example.net",
      subject: "WIN a free gift card - act now",
      orderId: "",
      body: "Congratulations! Claim your exclusive prize by sending us payment details and logging in through this link. Limited offer, click now."
    },
    {
      sender: "noah.kim@example.com",
      subject: "Invoice PDF is missing the tax breakdown",
      orderId: "INV-90314",
      body: "I downloaded my invoice today but it does not show the tax breakdown. It is not urgent, but please send a corrected copy when convenient."
    }
  ];

  function normalizeText(value) {
    return String(value ?? "").toLowerCase().replace(/\s+/g, " ").trim();
  }

  function hasAny(text, phrases) {
    return phrases.some((phrase) => {
      if (phrase.includes(" ")) return text.includes(phrase);
      const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      return new RegExp(`\\b${escaped}\\b`).test(text);
    });
  }

  function classifyCategory(text) {
    if (hasAny(text, [
      "unsubscribe", "buy now", "limited offer", "claim your prize",
      "win a", "free gift", "send payment details", "lottery",
      "make money fast", "crypto"
    ])) {
      return { category: CATEGORIES.SPAM, tag: "category: spam indicators" };
    }
    if (hasAny(text, [
      "refund", "money back", "chargeback", "reimbursement",
      "refund pending", "refund not received", "return payment"
    ])) {
      return { category: CATEGORIES.REFUNDS, tag: "category: refund request" };
    }
    if (hasAny(text, [
      "delivery", "tracking", "parcel", "package", "carrier",
      "wrong address", "delivery address", "shipment", "shipped"
    ])) {
      return { category: CATEGORIES.DELIVERY, tag: "category: delivery or tracking" };
    }
    if (hasAny(text, [
      "password reset", "reset my password", "log in", "login",
      "sign in", "account locked", "locked out", "verification code",
      "account access"
    ])) {
      return { category: CATEGORIES.ACCOUNT_ISSUES, tag: "category: account access" };
    }
    if (hasAny(text, [
      "order confirmation", "confirm my order", "cancel my order",
      "cancel this order", "cancel order", "change my order",
      "modify my order", "amend my order", "order status",
      "order number", "order was placed"
    ])) {
      return { category: CATEGORIES.ORDERS, tag: "category: order management" };
    }
    if (hasAny(text, [
      "payment", "paid", "card was", "card payment",
      "transaction", "double charge", "charged twice", "billing error",
      "billing issue", "declined"
    ])) {
      return { category: CATEGORIES.PAYMENT, tag: "category: payment or billing" };
    }
    if (hasAny(text, [
      "website", "web page", "application", "mobile app", "app crashes",
      "crash", "error", "bug", "freeze", "freezes", "not loading", "does not load",
      "technical", "glitch", "outage", "server", "not working", "down",
      "cannot access", "can't access", "failure", "500"
    ])) {
      return { category: CATEGORIES.TECHNICAL_SUPPORT, tag: "category: technical issue" };
    }
    if (hasAny(text, [
      "product", "in stock", "available", "availability", "recommend",
      "recommendation", "specification", "dimensions", "colour", "color",
      "size options", "product details", "catalog", "lamp", "backpack",
      "planter", "carry-on"
    ])) {
      return { category: CATEGORIES.SHOPPING, tag: "category: shopping or product enquiry" };
    }
    return {
      category: CATEGORIES.GENERAL_ENQUIRIES,
      tag: "category: general customer enquiry"
    };
  }

  function classifyUrgency(text, category) {
    if (category === CATEGORIES.SPAM) {
      return { urgency: URGENCIES.LOW, tag: "urgency: promotional or suspicious message" };
    }
    if (hasAny(text, ["not urgent", "no rush", "when convenient", "whenever convenient"])) {
      return { urgency: URGENCIES.LOW, tag: "urgency: explicitly non-urgent" };
    }
    if (hasAny(text, [
      "production is down", "checkout is down", "entire checkout is down", "site is down",
      "security breach", "data loss", "all users are affected",
      "cannot access the account safely", "live operations right now",
      "immediately"
    ])) {
      return { urgency: URGENCIES.CRITICAL, tag: "urgency: critical operational impact" };
    }
    if (hasAny(text, [
      "urgent", "asap", "failed", "declined", "pending", "charged twice",
      "double payment", "transaction is pending", "not received",
      "missing package", "parcel has not arrived", "locked out",
      "blocking", "delayed", "overdue", "lost sales"
    ])) {
      return { urgency: URGENCIES.HIGH, tag: "urgency: time-sensitive customer impact" };
    }
    if ([CATEGORIES.PAYMENT, CATEGORIES.REFUNDS, CATEGORIES.DELIVERY,
      CATEGORIES.ACCOUNT_ISSUES, CATEGORIES.TECHNICAL_SUPPORT].includes(category)) {
      return { urgency: URGENCIES.MEDIUM, tag: "urgency: support issue needs review" };
    }
    return { urgency: URGENCIES.LOW, tag: "urgency: routine request" };
  }

  function classifySentiment(text) {
    if (hasAny(text, [
      "furious", "unacceptable", "extremely frustrated", "ridiculous",
      "waste of time", "angry", "appalling", "disgusted", "terrible",
      "third time", "still no update", "sick of"
    ])) {
      return { sentiment: SENTIMENTS.FRUSTRATED, tag: "sentiment: explicit frustration" };
    }
    if (hasAny(text, [
      "disappointed", "not happy", "upset", "poor", "bad experience",
      "not working", "broken", "does not", "doesn't", "never received",
      "missing", "problem", "error", "refund", "down", "crash",
      "failure", "failed", "declined", "charged twice", "locked out"
    ])) {
      return { sentiment: SENTIMENTS.NEGATIVE, tag: "sentiment: negative customer experience" };
    }
    if (hasAny(text, [
      "thank you", "thanks", "appreciate", "great", "happy",
      "excellent", "helpful", "pleased", "love"
    ])) {
      return { sentiment: SENTIMENTS.POSITIVE, tag: "sentiment: positive customer language" };
    }
    return { sentiment: SENTIMENTS.NEUTRAL, tag: "sentiment: neutral wording" };
  }

  function suggestedAction(category, urgency) {
    const actions = {
      [CATEGORIES.PAYMENT]: "Verify the transaction with the payment provider and confirm the payment or retry steps.",
      [CATEGORIES.SHOPPING]: "Answer the product question and check current inventory or suitable alternatives.",
      [CATEGORIES.ORDERS]: "Verify the order and apply the requested confirmation, cancellation, or modification.",
      [CATEGORIES.DELIVERY]: "Check carrier tracking and delivery details, then provide a verified delivery update.",
      [CATEGORIES.REFUNDS]: "Review the return and refund record, confirm its processing status, and share the expected timeline.",
      [CATEGORIES.ACCOUNT_ISSUES]: "Verify the customer securely and help restore account access.",
      [CATEGORIES.TECHNICAL_SUPPORT]: "Reproduce the reported issue, check service health, and provide troubleshooting or an escalation.",
      [CATEGORIES.GENERAL_ENQUIRIES]: "Review the customer question and provide a clear, relevant response.",
      [CATEGORIES.SPAM]: "Do not reply; keep the message flagged for spam review."
    };
    const action = actions[category] || actions[CATEGORIES.GENERAL_ENQUIRIES];
    return urgency === URGENCIES.CRITICAL
      ? `Escalate immediately. ${action}`
      : action;
  }

  function classifyEmail(email) {
    if (typeof email === "string") email = { subject: "", body: email };
    const subject = normalizeText(email?.subject);
    const body = normalizeText(email?.body);
    const text = `${subject} ${body}`.trim();
    const categoryResult = text
      ? classifyCategory(text)
      : { category: CATEGORIES.GENERAL_ENQUIRIES, tag: "category: empty message" };
    const urgencyResult = classifyUrgency(text, categoryResult.category);
    const sentimentResult = classifySentiment(text);

    return {
      category: categoryResult.category,
      supportType: supportTypeFor(categoryResult.category),
      urgency: urgencyResult.urgency,
      sentiment: sentimentResult.sentiment,
      suggestedAction: suggestedAction(categoryResult.category, urgencyResult.urgency),
      reasoningTags: [categoryResult.tag, urgencyResult.tag, sentimentResult.tag]
    };
  }

  const api = { CATEGORIES, URGENCIES, SENTIMENTS, SAMPLE_EMAILS, classifyEmail, supportTypeFor };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  globalScope.EmailClassifier = api;
})(typeof window !== "undefined" ? window : globalThis);
