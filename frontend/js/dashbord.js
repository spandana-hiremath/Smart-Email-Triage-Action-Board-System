const STORAGE_KEY = "smartTriageTickets";

const sampleBtn = document.getElementById("sampleBtn");
const processBtn = document.getElementById("processBtn");
const fileInput = document.getElementById("fileInput");
const emailInput = document.getElementById("emailInput");
const searchInput = document.getElementById("searchInput");
const ticketList = document.getElementById("ticketList");
const ticketDetails = document.getElementById("ticketDetails");
const message = document.getElementById("message");

let tickets = [];

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[char]);
}

function nextTicketId() {
  let highest = 0;
  tickets.forEach((ticket) => {
    const number = Number(String(ticket.id).replace(/\D/g, ""));
    if (number > highest) highest = number;
  });
  return `TKT-${String(highest + 1).padStart(4, "0")}`;
}

function readHeaders(text) {
  const fromMatch = text.match(/^From:\s*(.+)$/im);
  const subjectMatch = text.match(/^Subject:\s*(.+)$/im);
  const orderMatch = text.match(/^(?:Order|Account|Invoice)\s*ID:\s*(.+)$/im);

  const body = text
    .replace(/^From:\s*.+$/im, "")
    .replace(/^Subject:\s*.+$/im, "")
    .replace(/^(?:Order|Account|Invoice)\s*ID:\s*.+$/im, "")
    .trim();

  return {
    sender: fromMatch ? fromMatch[1].trim() : "Unknown sender",
    subject: subjectMatch ? subjectMatch[1].trim() : "Untitled email",
    orderId: orderMatch ? orderMatch[1].trim() : "N/A",
    body: body || text
  };
}

function createTicket(email) {
  const parsed = typeof email.body === "string"
    ? email
    : readHeaders(String(email));

  const result = window.EmailClassifier.classifyEmail({
    subject: parsed.subject,
    body: parsed.body
  });

  const body = String(parsed.body || "").trim();

  return {
    id: nextTicketId(),
    sender: parsed.sender || "Unknown sender",
    subject: parsed.subject || "Untitled email",
    category: result.category,
    urgency: result.urgency,
    sentiment: result.sentiment,
    status: "Open",
    sla: result.urgency === "Critical" ? "1 hour"
      : result.urgency === "High" ? "4 hours"
      : result.urgency === "Medium" ? "1 day"
      : "3 days",
    summary: body ? body.slice(0, 180) : "No message body provided.",
    reason: result.reasoningTags.join("; "),
    confidence: 85,
    orderId: parsed.orderId || "N/A",
    history: [body || parsed.subject || "No message body provided."]
  };
}

function saveTickets() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(tickets));
}

function loadTickets() {
  try {
    tickets = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
    if (!Array.isArray(tickets)) tickets = [];
  } catch {
    tickets = [];
  }
  updateStats();
  renderTickets();
}

function updateStats() {
  document.getElementById("total").textContent =
    tickets.reduce((sum, ticket) => sum + (ticket.history?.length || 1), 0);
  document.getElementById("critical").textContent =
    tickets.filter((ticket) => ticket.urgency === "Critical").length;
  document.getElementById("pending").textContent =
    tickets.filter((ticket) => ticket.status !== "Resolved").length;
  document.getElementById("resolved").textContent =
    tickets.filter((ticket) => ticket.status === "Resolved").length;
}

function renderTickets() {
  const query = searchInput.value.toLowerCase();
  const rank = { Critical: 4, High: 3, Medium: 2, Low: 1 };
  const filtered = tickets
    .filter((ticket) => [
      ticket.id,
      ticket.sender,
      ticket.subject,
      ticket.category,
      ticket.summary
    ].join(" ").toLowerCase().includes(query))
    .sort((a, b) => (rank[b.urgency] || 0) - (rank[a.urgency] || 0));

  ticketList.innerHTML = filtered.map((ticket) => `
    <tr>
      <td>${escapeHTML(ticket.id)}</td>
      <td>${escapeHTML(ticket.sender)}</td>
      <td>${escapeHTML(ticket.category)}</td>
      <td>${escapeHTML(ticket.urgency)}</td>
      <td>${escapeHTML(ticket.sentiment)}</td>
      <td>${escapeHTML(ticket.sla || "N/A")}</td>
      <td>${escapeHTML(ticket.status)}</td>
      <td><button type="button" onclick="showTicketDetails('${escapeHTML(ticket.id)}')">View</button></td>
    </tr>
  `).join("") || `
    <tr><td colspan="8">No tickets match this search.</td></tr>
  `;
}

function showTicketDetails(id) {
  const ticket = tickets.find((item) => item.id === id);
  if (!ticket) return;

  ticketDetails.className = "";
  ticketDetails.innerHTML = `
    <div class="detail-item"><strong>Ticket</strong>${escapeHTML(ticket.id)}</div>
    <div class="detail-item"><strong>Customer</strong>${escapeHTML(ticket.sender)}</div>
    <div class="detail-item"><strong>Subject</strong>${escapeHTML(ticket.subject)}</div>
    <div class="detail-item"><strong>Category</strong>${escapeHTML(ticket.category)}</div>
    <div class="detail-item"><strong>Urgency</strong>${escapeHTML(ticket.urgency)}</div>
    <div class="detail-item"><strong>Sentiment</strong>${escapeHTML(ticket.sentiment)}</div>
    <div class="detail-item"><strong>Classification reason</strong>${escapeHTML(ticket.reason)}</div>
    <h3>Reply Draft</h3>
    <textarea id="replyDraft" aria-label="Reply draft">Hello ${escapeHTML(ticket.sender)},\n\nThank you for contacting us. We have recorded this request and assigned it for review.\n\nBest,\nSupport Team</textarea>
  `;
  ticketDetails.scrollIntoView({ behavior: "smooth", block: "start" });
}

function addEmail(email) {
  tickets.push(createTicket(email));
  saveTickets();
  updateStats();
  renderTickets();
  return tickets[tickets.length - 1];
}

sampleBtn?.addEventListener("click", () => {
  const samples = window.EmailClassifier.SAMPLE_EMAILS;
  let added = 0;

  samples.forEach((sample) => {
    const alreadyLoaded = tickets.some((ticket) =>
      ticket.sender === sample.sender && ticket.subject === sample.subject
    );
    if (!alreadyLoaded) {
      addEmail(sample);
      added += 1;
    }
  });

  message.textContent = added
    ? `Loaded ${added} realistic sample emails and classified them.`
    : "The five sample emails are already loaded.";
});

processBtn?.addEventListener("click", () => {
  const text = emailInput.value.trim();
  if (!text) {
    message.textContent = "Paste or type an email before analyzing.";
    return;
  }

  const ticket = addEmail(readHeaders(text));
  emailInput.value = "";
  message.textContent =
    `${ticket.id} classified as ${ticket.category} with ${ticket.urgency} urgency and ${ticket.sentiment} sentiment.`;
  showTicketDetails(ticket.id);
});

fileInput?.addEventListener("change", async () => {
  const file = fileInput.files?.[0];
  if (!file) return;

  try {
    const text = await file.text();
    let emails = [];

    if (file.name.toLowerCase().endsWith(".json")) {
      const parsed = JSON.parse(text);
      emails = Array.isArray(parsed) ? parsed : parsed.emails;
      if (!Array.isArray(emails)) throw new Error("JSON must contain an email array.");
    } else {
      const [headerLine, ...lines] = text.split(/\r?\n/).filter(Boolean);
      const headers = headerLine.split(",").map((header) => header.trim().toLowerCase());
      emails = lines.map((line) => {
        const values = line.split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/)
          .map((value) => value.replace(/^"|"$/g, "").trim());
        return Object.fromEntries(headers.map((header, index) => [header, values[index] || ""]));
      });
    }

    emails.forEach((email) => {
      addEmail({
        sender: email.sender || email.from || "Unknown sender",
        subject: email.subject || "Untitled email",
        orderId: email.orderId || email.order_id || email.order || "N/A",
        body: email.body || email.message || ""
      });
    });

    message.textContent = `Imported and classified ${emails.length} email${emails.length === 1 ? "" : "s"}.`;
  } catch (error) {
    message.textContent = `Could not import file: ${error.message}`;
  } finally {
    fileInput.value = "";
  }
});

searchInput?.addEventListener("input", renderTickets);
window.showTicketDetails = showTicketDetails;
window.addEventListener("storage", (event) => {
  if (event.key === STORAGE_KEY) loadTickets();
});

loadTickets();