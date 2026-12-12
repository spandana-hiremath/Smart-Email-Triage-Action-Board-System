"use strict";

const { classifyEmail } = require("./classification.service");
const { createIngestEmail } = require("./email.service");
const { getSlaConfig, refreshSlaStatuses } = require("./sla.service");
const { HttpError } = require("../utils/errors");

const BATCH_KEY = "judge-demo-v2";
const BATCH_LABEL = "30 Fictional Customer Email Demo";
const AGENTS = ["Alex Johnson", "Sarah Williams", "David Miller", "Emma Wilson", "Alex Johnson"];

const TICKETS = [
  {
    key: "payment-failed",
    customerName: "Audrey Lawson",
    senderEmail: "audrey.lawson@example.test",
    subject: "Card payment failed but my bank shows a pending charge",
    body: "Hello, my payment failed at checkout and the payment service is down for all users. My bank app shows a pending charge for order ORD-51031. Please investigate immediately and confirm whether the order went through.",
    orderId: "ORD-51031",
    status: "Open",
    agent: AGENTS[0],
    slaScenario: "approaching"
  },
  {
    key: "double-payment",
    customerName: "Nolan Pierce",
    senderEmail: "nolan.pierce@example.test",
    subject: "I was charged twice for one order",
    body: "My statement shows two card payments of $84.50 for order ORD-62408, but I only placed the order once. Please check the duplicate payment and let me know when the extra charge will be reversed.",
    orderId: "ORD-62408",
    status: "In Progress",
    agent: AGENTS[1],
    slaScenario: "healthy"
  },
  {
    key: "transaction-pending",
    customerName: "Simone Carter",
    senderEmail: "simone.carter@example.test",
    subject: "Online transaction has been pending since yesterday",
    body: "I submitted a payment for order ORD-19357 yesterday and the transaction is still pending in my account. Could you check the payment status and advise whether I should wait or try again?",
    orderId: "ORD-19357",
    status: "New",
    agent: AGENTS[2],
    slaScenario: "healthy"
  },
  {
    key: "payment-confirmation",
    customerName: "Gabriel Stone",
    senderEmail: "gabriel.stone@example.test",
    subject: "Please confirm payment was received for my order",
    body: "I completed the card payment for ORD-84126 and received a bank notification, but the order page has not updated yet. Could you confirm that the payment was received? Thanks for checking.",
    orderId: "ORD-84126",
    status: "Closed",
    agent: AGENTS[3],
    slaScenario: "healthy",
    resolutionNote: "Matched the bank authorization to the order and sent the customer confirmation."
  },
  {
    key: "shopping-product-enquiry",
    customerName: "Lydia Monroe",
    senderEmail: "lydia.monroe@example.test",
    subject: "Is the Alder reading lamp compatible with LED bulbs?",
    body: "I am considering the Alder desk lamp and would like to know whether it works with standard dimmable LED bulbs. Please share the recommended bulb type before I place an order.",
    orderId: "",
    status: "New",
    agent: AGENTS[4],
    slaScenario: "healthy"
  },
  {
    key: "shopping-availability",
    customerName: "Rafael Ortiz",
    senderEmail: "rafael.ortiz@example.test",
    subject: "Availability of the navy commuter backpack",
    body: "Will the navy commuter backpack be back in stock in the medium size soon? I would be happy to sign up for an availability notification if that is an option.",
    orderId: "",
    status: "Open",
    agent: AGENTS[0],
    slaScenario: "healthy"
  },
  {
    key: "shopping-product-details",
    customerName: "Mei Lin",
    senderEmail: "mei.lin@example.test",
    subject: "Could you share the dimensions of the ceramic planter?",
    body: "I am looking at the large ceramic planter. Could you confirm its dimensions, weight, and whether a drainage tray is included? I could not find those product details on the listing.",
    orderId: "",
    status: "Pending",
    agent: AGENTS[1],
    slaScenario: "healthy"
  },
  {
    key: "shopping-recommendations",
    customerName: "Jonah Ellis",
    senderEmail: "jonah.ellis@example.test",
    subject: "Recommendation for a lightweight carry-on",
    body: "I travel for work every month and am looking for a lightweight carry-on with a laptop sleeve. Which of your travel bags would you recommend for a 15-inch laptop?",
    orderId: "",
    status: "In Progress",
    agent: AGENTS[2],
    slaScenario: "healthy"
  },
  {
    key: "order-confirmation",
    customerName: "Camila Reyes",
    senderEmail: "camila.reyes@example.test",
    subject: "Order confirmation email did not arrive",
    body: "I placed order ORD-73215 about an hour ago and the payment was accepted, but I have not received an order confirmation email. Could you confirm the order was created?",
    orderId: "ORD-73215",
    status: "Open",
    agent: AGENTS[3],
    slaScenario: "healthy"
  },
  {
    key: "order-cancellation",
    customerName: "Peter Novak",
    senderEmail: "peter.novak@example.test",
    subject: "Please cancel order ORD-46802 before it ships",
    body: "I ordered the wrong colour by mistake. Please cancel order ORD-46802 before it ships and confirm once the cancellation has been recorded.",
    orderId: "ORD-46802",
    status: "New",
    agent: AGENTS[4],
    slaScenario: "approaching"
  },
  {
    key: "order-modification",
    customerName: "Talia Brooks",
    senderEmail: "talia.brooks@example.test",
    subject: "Can I change the size on my order?",
    body: "Please change my order ORD-20579 from size medium to size large. The order is still being prepared. Please confirm whether you can make the change.",
    orderId: "ORD-20579",
    status: "Resolved",
    agent: AGENTS[0],
    slaScenario: "healthy",
    resolutionNote: "Updated the order to size large before fulfillment and confirmed the change."
  },
  {
    key: "delivery-delay",
    customerName: "Beatrice Hall",
    senderEmail: "beatrice.hall@example.test",
    subject: "Delivery is three days later than the promised date",
    body: "The delivery for ORD-93540 is delayed by three days and the parcel has still not arrived. I need it for an event this weekend. Could you check with the carrier?",
    orderId: "ORD-93540",
    status: "In Progress",
    agent: AGENTS[1],
    slaScenario: "breached"
  },
  {
    key: "delivery-tracking",
    customerName: "Darius Cole",
    senderEmail: "darius.cole@example.test",
    subject: "Tracking link has not updated since dispatch",
    body: "The tracking page for shipment ORD-37618 has shown the same dispatch scan for four days. Please check whether the parcel is still moving and share an updated delivery estimate.",
    orderId: "ORD-37618",
    status: "Open",
    agent: AGENTS[2],
    slaScenario: "healthy"
  },
  {
    key: "delivery-missing-package",
    customerName: "Elena Fischer",
    senderEmail: "elena.fischer@example.test",
    subject: "Marked delivered but package is missing",
    body: "The carrier marked parcel ORD-69013 as delivered this morning, but there is no package at my door or reception. I have checked with my neighbours. Please help locate the missing package.",
    orderId: "ORD-69013",
    status: "Escalated",
    agent: AGENTS[3],
    slaScenario: "escalated"
  },
  {
    key: "delivery-wrong-address",
    customerName: "Micah Turner",
    senderEmail: "micah.turner@example.test",
    subject: "My delivery address is incorrect on the tracking page",
    body: "The tracking page for ORD-14862 shows an old delivery address. The correct address is 18 Juniper Lane, Portland. Please update the delivery address or tell me how to redirect the shipment.",
    orderId: "ORD-14862",
    status: "Pending",
    agent: AGENTS[4],
    slaScenario: "healthy"
  },
  {
    key: "refund-request",
    customerName: "Sofia Bennett",
    senderEmail: "sofia.bennett@example.test",
    subject: "Requesting a refund for the returned jacket",
    body: "I returned the jacket from order ORD-55817 last week because it did not fit. The return tracking says it was received. Please start the refund and let me know if you need anything else.",
    orderId: "ORD-55817",
    status: "Open",
    agent: AGENTS[0],
    slaScenario: "healthy"
  },
  {
    key: "refund-pending",
    customerName: "Andre Wallace",
    senderEmail: "andre.wallace@example.test",
    subject: "Refund is still pending after return approval",
    body: "My return was approved for order ORD-82046, but the refund status has been pending for six business days. Could you review the refund and tell me when it should be completed?",
    orderId: "ORD-82046",
    status: "In Progress",
    agent: AGENTS[1],
    slaScenario: "approaching"
  },
  {
    key: "refund-not-received",
    customerName: "Yasmin Ahmed",
    senderEmail: "yasmin.ahmed@example.test",
    subject: "Refund not received on my original payment method",
    body: "I received an email confirming a refund for ORD-40971 two weeks ago, but the money has not appeared on my card. Please investigate this missing refund. I am very disappointed by the wait.",
    orderId: "ORD-40971",
    status: "Open",
    agent: AGENTS[2],
    slaScenario: "breached"
  },
  {
    key: "refund-status",
    customerName: "Malcolm Price",
    senderEmail: "malcolm.price@example.test",
    subject: "Could you check the status of my refund?",
    body: "I returned the headphones from order ORD-91503 and requested a refund on Friday. I have not seen an update yet. Please check the refund status when you have a moment.",
    orderId: "ORD-91503",
    status: "Resolved",
    agent: AGENTS[3],
    slaScenario: "healthy",
    resolutionNote: "Confirmed the refund was issued to the original payment method and shared the bank processing window."
  },
  {
    key: "account-login",
    customerName: "Devon Price",
    senderEmail: "devon.price@example.test",
    subject: "Cannot log in after resetting my password",
    body: "I reset my password this morning but still cannot log in to my account. The reset email arrived and the new password was accepted. Could you check whether my account access is locked?",
    orderId: "ACC-1904",
    status: "Pending",
    agent: AGENTS[3],
    slaScenario: "healthy"
  },
  {
    key: "account-password-reset",
    customerName: "Rhea Kapoor",
    senderEmail: "rhea.kapoor@example.test",
    subject: "Password reset link expires before it opens",
    body: "I requested a password reset twice, but each link says it has expired when I open it. Please help me reset my account password so I can sign in again.",
    orderId: "ACC-6217",
    status: "New",
    agent: AGENTS[4],
    slaScenario: "healthy"
  },
  {
    key: "account-locked",
    customerName: "Victor Huang",
    senderEmail: "victor.huang@example.test",
    subject: "My account is locked after several sign-in attempts",
    body: "I entered the wrong password a few times while travelling and now my account is locked. The password reset email has not arrived. Please help me restore access as soon as possible.",
    orderId: "ACC-3841",
    status: "Open",
    agent: AGENTS[0],
    slaScenario: "approaching"
  },
  {
    key: "technical-website-error",
    customerName: "Noelle Fraser",
    senderEmail: "noelle.fraser@example.test",
    subject: "Website shows an error when I open my order history",
    body: "Every time I open order history on the website, I get an error page and cannot see any previous purchases. It has happened in two browsers. Could your technical team investigate?",
    orderId: "",
    status: "In Progress",
    agent: AGENTS[0],
    slaScenario: "healthy"
  },
  {
    key: "technical-app-crash",
    customerName: "Isaac Romero",
    senderEmail: "isaac.romero@example.test",
    subject: "Mobile application crashes when I open the saved items page",
    body: "The mobile app crashes as soon as I tap saved items on my Pixel phone. I installed the latest version and restarted the device, but the problem continues.",
    orderId: "",
    status: "Open",
    agent: AGENTS[1],
    slaScenario: "healthy"
  },
  {
    key: "technical-checkout",
    customerName: "Fatima Noor",
    senderEmail: "fatima.noor@example.test",
    subject: "Checkout page freezes after I select a shipping option",
    body: "The checkout page freezes after I select a shipping method and will not let me continue. I tried again on another browser with the same result. Please let me know if there is a workaround.",
    orderId: "",
    status: "New",
    agent: AGENTS[2],
    slaScenario: "healthy"
  },
  {
    key: "technical-site-loading",
    customerName: "Wesley Grant",
    senderEmail: "wesley.grant@example.test",
    subject: "Product pages are not loading on the website",
    body: "The website product pages have been loading indefinitely since this afternoon. I cleared my browser cache and tried a different network, but the technical problem is still there.",
    orderId: "",
    status: "Open",
    agent: AGENTS[3],
    slaScenario: "healthy"
  },
  {
    key: "general-partnership",
    customerName: "Sanjay Mehta",
    senderEmail: "sanjay.mehta@example.test",
    subject: "Business partnership enquiry for the holiday season",
    body: "I manage a small gift shop and would like to discuss whether you offer a wholesale or business partnership programme. Could someone share the right contact and an overview of the process?",
    orderId: "",
    status: "New",
    agent: AGENTS[4],
    slaScenario: "healthy"
  },
  {
    key: "general-membership",
    customerName: "Olivia Kent",
    senderEmail: "olivia.kent@example.test",
    subject: "How do I use my rewards membership?",
    body: "I joined the rewards programme last month and would like to understand how points are earned and where I can view my balance. Could you direct me to the relevant support article?",
    orderId: "",
    status: "Open",
    agent: AGENTS[0],
    slaScenario: "healthy"
  },
  {
    key: "general-store-hours",
    customerName: "Callum White",
    senderEmail: "callum.white@example.test",
    subject: "Are you open on the public holiday next Monday?",
    body: "I plan to visit your downtown shop next Monday and wanted to check your holiday opening hours. I could not find the updated schedule on the store information page.",
    orderId: "",
    status: "Resolved",
    agent: AGENTS[1],
    slaScenario: "healthy",
    resolutionNote: "Shared the confirmed holiday opening hours and store contact details."
  },
  {
    key: "general-gift-receipt",
    customerName: "Erin Doyle",
    senderEmail: "erin.doyle@example.test",
    subject: "Can I request a gift receipt for an online purchase?",
    body: "I am buying a present for a family member and would like to include a gift receipt without showing the price. Could you tell me whether that option is available for online orders?",
    orderId: "",
    status: "New",
    agent: AGENTS[2],
    slaScenario: "healthy"
  }
];

const STAGE_BY_STATUS = {
  New: "New",
  "In Progress": "Ticket Created",
  "Waiting for Customer": "Draft Ready",
  Resolved: "Resolved",
  Closed: "Resolved"
};
const NORMALIZED_STATUS = {
  New: "New",
  Open: "New",
  "In Progress": "In Progress",
  Pending: "Waiting for Customer",
  "Waiting for Customer": "Waiting for Customer",
  Resolved: "Resolved",
  Closed: "Closed",
  Escalated: "In Progress"
};

function getDemoDataStatus(db) {
  const batch = db.prepare("SELECT * FROM demo_batches WHERE batch_key = ?").get(BATCH_KEY);
  const batchCount = db.prepare("SELECT COUNT(*) AS count FROM demo_batches").get().count;
  return {
    active: Boolean(batch),
    label: batch?.label || BATCH_LABEL,
    seededAt: batch?.seeded_at || null,
    batchCount,
    emailCount: db.prepare("SELECT COUNT(*) AS count FROM emails WHERE is_demo = 1").get().count,
    ticketCount: db.prepare("SELECT COUNT(*) AS count FROM tickets WHERE is_demo = 1").get().count
  };
}

function remainingMinutesFor(scenario, config) {
  if (scenario === "approaching") return Math.max(1, Math.floor(config.warning_minutes / 2));
  if (scenario === "breached") return -Math.max(5, Math.min(15, Math.floor(config.escalation_minutes / 2)));
  if (scenario === "escalated") return -(config.escalation_minutes + 15);
  return Math.max(30, Math.floor(config.response_minutes * 0.75));
}

function seedDemoData(db) {
  const currentStatus = getDemoDataStatus(db);
  if (currentStatus.active) return { ...currentStatus, seeded: false };

  const senderEmails = TICKETS.map((ticket) => ticket.senderEmail);
  const existingSenders = db.prepare(`
    SELECT DISTINCT sender_email FROM emails
    WHERE is_demo = 0 AND lower(sender_email) IN (${senderEmails.map(() => "?").join(",")})
  `).all(...senderEmails.map((email) => email.toLowerCase()));
  if (existingSenders.length) {
    throw new HttpError(409, "Demo seed stopped because reserved fictional demo addresses already exist in non-demo records.");
  }
  if (currentStatus.emailCount || currentStatus.ticketCount || currentStatus.batchCount) {
    removeDemoData(db);
  }

  const nowMs = Date.now();
  const now = new Date(nowMs).toISOString();
  const ingest = createIngestEmail(db, { isDemo: true });

  const seed = db.transaction(() => {
    const ticketIds = new Map();
    const initialReceivedAt = new Map();

    TICKETS.forEach((ticket) => {
      const classification = classifyEmail({ subject: ticket.subject, body: ticket.body });
      const config = getSlaConfig(db, classification.urgency);
      const remainingMinutes = remainingMinutesFor(ticket.slaScenario, config);
      const receivedAt = new Date(
        nowMs - (config.response_minutes - remainingMinutes) * 60000
      ).toISOString();
      initialReceivedAt.set(ticket.key, receivedAt);
      const created = ingest({
        sender: ticket.customerName,
        senderEmail: ticket.senderEmail,
        customerName: ticket.customerName,
        subject: ticket.subject,
        body: ticket.body,
        orderId: ticket.orderId,
        receivedAt
      });
      if (!created.created) {
        throw new Error(`Demo email ${ticket.key} unexpectedly merged into an existing ticket.`);
      }
      ticketIds.set(ticket.key, created.ticket.id);
    });

    const updateTicket = db.prepare(`
      UPDATE tickets
      SET status = ?, workflow_stage = ?, assigned_agent = ?, resolution_note = ?,
          created_at = ?, updated_at = ?, sla_due_at = ?, resolved_at = ?,
          sla_status = 'on_track', escalated = 0, is_demo = 1
      WHERE id = ?
    `);
    const addHistory = db.prepare(`
      INSERT INTO ticket_history (ticket_id, event_type, description, created_at)
      VALUES (?, 'demo_state_set', ?, ?)
    `);
    const addWorkflow = db.prepare(`
      INSERT INTO workflow_history (ticket_id, from_stage, to_stage, actor, created_at)
      VALUES (?, 'New', ?, 'demo-seed', ?)
    `);

    TICKETS.forEach((ticket) => {
      const ticketId = ticketIds.get(ticket.key);
      const row = db.prepare("SELECT priority, status, workflow_stage FROM tickets WHERE id = ?").get(ticketId);
      const config = getSlaConfig(db, row.priority);
      const receivedAt = initialReceivedAt.get(ticket.key);
      const dueAt = new Date(new Date(receivedAt).getTime() + config.response_minutes * 60000).toISOString();
      const status = NORMALIZED_STATUS[ticket.status];
      const resolvedAt = ["Resolved", "Closed"].includes(status)
        ? new Date(Math.min(nowMs - 60000, new Date(dueAt).getTime() - 60000)).toISOString()
        : null;
      const stage = STAGE_BY_STATUS[status];

      updateTicket.run(
        status, stage, ticket.agent, ticket.resolutionNote || null,
        receivedAt, now, dueAt, resolvedAt, ticketId
      );
      addHistory.run(ticketId, `Judge demo state: ${status}; assigned to ${ticket.agent}.`, now);
      if (stage !== "New") addWorkflow.run(ticketId, stage, now);
    });

    db.prepare(`
      INSERT INTO demo_batches (batch_key, label, seeded_at, email_count, ticket_count)
      VALUES (?, ?, ?, ?, ?)
    `).run(BATCH_KEY, BATCH_LABEL, now, TICKETS.length, TICKETS.length);
    refreshSlaStatuses(db, nowMs);
    return { emailCount: TICKETS.length, ticketCount: TICKETS.length, seededAt: now };
  });
  const result = seed();

  return {
    active: true,
    label: BATCH_LABEL,
    seeded: true,
    seededAt: result.seededAt,
    emailCount: result.emailCount,
    ticketCount: result.ticketCount
  };
}

function removeDemoData(db) {
  const status = getDemoDataStatus(db);
  if (!status.active && status.emailCount === 0 && status.ticketCount === 0 && status.batchCount === 0) {
    return { removed: false, emailCount: 0, ticketCount: 0 };
  }

  const remove = db.transaction(() => {
    const demoTickets = db.prepare(`
      SELECT id FROM tickets WHERE is_demo = 1
    `).all();
    const preserveTicket = db.prepare(`
      UPDATE tickets SET is_demo = 0 WHERE id = ?
    `);
    const deleteTicket = db.prepare("DELETE FROM tickets WHERE id = ?");
    let removedTickets = 0;
    demoTickets.forEach(({ id }) => {
      const realEmailCount = db.prepare(`
        SELECT COUNT(*) AS count FROM emails WHERE ticket_id = ? AND is_demo = 0
      `).get(id).count;
      if (realEmailCount) preserveTicket.run(id);
      else {
        deleteTicket.run(id);
        removedTickets += 1;
      }
    });

    const removedEmails = db.prepare("DELETE FROM emails WHERE is_demo = 1").run().changes;
    db.prepare(`
      DELETE FROM email_threads
      WHERE is_demo = 1
        AND NOT EXISTS (SELECT 1 FROM emails WHERE emails.thread_id = email_threads.id)
    `).run();
    db.prepare("DELETE FROM demo_batches").run();
    refreshSlaStatuses(db);
    return { removedEmails, removedTickets };
  });
  const result = remove();

  return {
    removed: result.removedEmails > 0 || result.removedTickets > 0 || status.batchCount > 0,
    emailCount: result.removedEmails,
    ticketCount: result.removedTickets,
    preservedMixedTickets: status.ticketCount - result.removedTickets
  };
}

module.exports = {
  BATCH_KEY,
  BATCH_LABEL,
  TICKETS,
  getDemoDataStatus,
  seedDemoData,
  removeDemoData
};
