(function (globalScope) {
  "use strict";

  const CATEGORIES = {
    BUG_REPORT: "Bug Report",
    REFUND_REQUEST: "Refund Request",
    GENERAL_INQUIRY: "General Inquiry",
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
    FRUSTATED: "Frustrated"
  };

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
    return phrases.some((phrase) => text.includes(phrase));
  }

  function classifyCategory(text) {
    if (hasAny(text, [
      "unsubscribe", "buy now", "limited offer", "claim your prize",
      "win a", "free gift", "send payment", "lottery", "click this link",
      "make money fast", "verify account", "crypto"
    ])) {
      return {
        category: CATEGORIES.SPAM,
        tags: ["category: spam indicators"]
      };
    }

    if (hasAny(text, [
      "refund", "money back", "chargeback", "cancelled order",
      "cancel my order", "return payment", "reimbursement",
      "charged twice", "billing mistake"
    ])) {
      return {
        category: CATEGORIES.REFUND_REQUEST,
        tags: ["category: refund terminology"]
      };
    }

    if (hasAny(text, [
      "bug", "error", "crash", "broken", "not working", "failure",
      "500", "outage", "down", "cannot log in", "can't log in",
      "login issue", "data loss", "freeze", "glitch"
    ])) {
      return {
        category: CATEGORIES.BUG_REPORT,
        tags: ["category: bug or failure terminology"]
      };
    }

    return {
      category: CATEGORIES.GENERAL_INQUIRY,
      tags: ["category: no strong bug, refund, or spam markers"]
    };
  }

  function classifyUrgency(text, category) {
    if (category === CATEGORIES.SPAM) {
      return {
        urgency: URGENCIES.LOW,
        tags: ["urgency: promotional or suspicious message"]
      };
    }

    if (hasAny(text, ["not urgent", "no rush", "when convenient"])) {
      return {
        urgency: URGENCIES.LOW,
        tags: ["urgency: explicitly marked as non-urgent"]
      };
    }

    if (hasAny(text, [
      "entire", "production is down", "site is down", "security breach",
      "data loss", "all users", "cannot access", "can't access",
      "immediately", "right now", "critical"
    ])) {
      return {
        urgency: URGENCIES.CRITICAL,
        tags: ["urgency: critical operational impact"]
      };
    }

    if (hasAny(text, [
      "asap", "urgent", "immediately", "not received", "missing",
      "charged twice", "cannot log", "can't log", "escalate",
      "blocking", "lost sales"
    ])) {
      return {
        urgency: URGENCIES.HIGH,
        tags: ["urgency: time-sensitive impact"]
      };
    }

    if (category === CATEGORIES.BUG_REPORT ||
        hasAny(text, ["error", "crash", "broken", "not working", "failure", "issue"])) {
      return {
        urgency: URGENCIES.MEDIUM,
        tags: ["urgency: reported issue"]
      };
    }

    return {
      urgency: URGENCIES.LOW,
      tags: ["urgency: routine request"]
    };
  }

  function classifySentiment(text) {
    if (hasAny(text, [
      "furious", "unacceptable", "extremely frustrated", "ridiculous",
      "waste of time", "angry", "appalling", "disgusted", "terrible",
      "again", "sick of"
    ]) || (text.includes("!") && text.includes("urgent"))) {
      return {
        sentiment: SENTIMENTS.FRUSTATED,
        tags: ["sentiment: frustration language"]
      };
    }

    if (hasAny(text, [
      "disappointed", "not happy", "upset", "poor", "bad experience",
      "not working", "broken", "does not", "doesn't", "never received",
      "missing", "problem", "error", "refund"
    ])) {
      return {
        sentiment: SENTIMENTS.NEGATIVE,
        tags: ["sentiment: negative customer language"]
      };
    }

    if (hasAny(text, [
      "thank you", "thanks", "appreciate", "great", "happy",
      "excellent", "helpful", "pleased"
    ])) {
      return {
        sentiment: SENTIMENTS.POSITIVE,
        tags: ["sentiment: positive customer language"]
      };
    }

    return {
      sentiment: SENTIMENTS.NEUTRAL,
      tags: ["sentiment: neutral wording"]
    };
  }

  function classifyEmail(email) {
    if (typeof email === "string") {
      email = { subject: "", body: email };
    }

    const subject = normalizeText(email?.subject);
    const body = normalizeText(email?.body);
    const text = `${subject} ${body}`.trim();

    if (!text) {
      return {
        category: CATEGORIES.GENERAL_INQUIRY,
        urgency: URGENCIES.LOW,
        sentiment: SENTIMENTS.NEUTRAL,
        reasoningTags: ["category: empty message", "urgency: routine request", "sentiment: neutral wording"]
      };
    }

    const categoryResult = classifyCategory(text);
    const urgencyResult = classifyUrgency(text, categoryResult.category);
    const sentimentResult = classifySentiment(text);

    return {
      category: categoryResult.category,
      urgency: urgencyResult.urgency,
      sentiment: sentimentResult.sentiment,
      reasoningTags: [
        ...categoryResult.tags,
        ...urgencyResult.tags,
        ...sentimentResult.tags
      ]
    };
  }

  const api = {
    CATEGORIES,
    URGENCIES,
    SENTIMENTS,
    SAMPLE_EMAILS,
    classifyEmail
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }

  globalScope.EmailClassifier = api;
})(typeof window !== "undefined" ? window : globalThis);
