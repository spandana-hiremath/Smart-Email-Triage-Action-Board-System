const STORAGE_KEY = "smartTriageTickets";

const inboxList = document.getElementById("inboxList");
const searchEmail = document.getElementById("searchEmail");
const categoryFilter = document.getElementById("categoryFilter");
const urgencyFilter = document.getElementById("urgencyFilter");

let tickets = [];

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[char]);
}

function loadTickets() {
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
    tickets = Array.isArray(stored) ? stored : [];
  } catch {
    tickets = [];
  }

  updateSummary();
  renderInbox();
}

function updateSummary() {
  document.getElementById("totalEmails").textContent =
    tickets.reduce((sum, t) => sum + (t.history?.length || 1), 0);

  document.getElementById("bugCount").textContent =
    tickets.filter(t => t.category === "Bug Report").length;

  document.getElementById("refundCount").textContent =
    tickets.filter(t => t.category === "Refund Request").length;

  document.getElementById("spamCount").textContent =
    tickets.filter(t => t.category === "Spam").length;
}

function renderInbox() {
  const query = searchEmail.value.toLowerCase();
  const category = categoryFilter.value;
  const urgency = urgencyFilter.value;

  const filtered = tickets.filter(t => {
    const searchable = [
      t.id, t.sender, t.subject, t.summary
    ].join(" ").toLowerCase();

    return searchable.includes(query) &&
      (category === "All" || t.category === category) &&
      (urgency === "All" || t.urgency === urgency);
  });

  filtered.sort((a, b) => {
    const rank = { Critical: 4, High: 3, Medium: 2, Low: 1 };
    return (rank[b.urgency] || 0) - (rank[a.urgency] || 0);
  });

  document.getElementById("emptyMessage").style.display =
    filtered.length ? "none" : "block";

  inboxList.innerHTML = filtered.map(t => `
    <tr>
      <td>${escapeHTML(t.id)}</td>
      <td>${escapeHTML(t.sender)}</td>
      <td>${escapeHTML(t.subject)}</td>
      <td>${escapeHTML(t.category)}</td>
      <td><span class="tag ${escapeHTML(t.urgency)}">
        ${escapeHTML(t.urgency)}
      </span></td>
      <td>${escapeHTML(t.sentiment)}</td>
      <td>${escapeHTML(t.status)}</td>
      <td>
        <button onclick="viewEmail('${escapeHTML(t.id)}')">
          View
        </button>
      </td>
    </tr>
  `).join("");
}

function viewEmail(id) {
  const ticket = tickets.find(t => t.id === id);
  if (!ticket) return;

  const history = Array.isArray(ticket.history)
    ? ticket.history
    : [];

  document.getElementById("emailDetails").innerHTML = `
    <h2>Email Details</h2>

    <div class="details-grid">
      <div class="detail-item">
        <strong>Ticket ID</strong>
        ${escapeHTML(ticket.id)}
      </div>

      <div class="detail-item">
        <strong>Sender</strong>
        ${escapeHTML(ticket.sender)}
      </div>

      <div class="detail-item">
        <strong>Subject</strong>
        ${escapeHTML(ticket.subject)}
      </div>

      <div class="detail-item">
        <strong>Category</strong>
        ${escapeHTML(ticket.category)}
      </div>

      <div class="detail-item">
        <strong>Urgency</strong>
        ${escapeHTML(ticket.urgency)}
      </div>

      <div class="detail-item">
        <strong>Sentiment</strong>
        ${escapeHTML(ticket.sentiment)}
      </div>

      <div class="detail-item">
        <strong>Order / Account ID</strong>
        ${escapeHTML(ticket.orderId)}
      </div>

      <div class="detail-item">
        <strong>Status</strong>
        ${escapeHTML(ticket.status)}
      </div>

      <div class="detail-item">
        <strong>Issue Summary</strong>
        ${escapeHTML(ticket.summary)}
      </div>

      <div class="detail-item">
        <strong>Classification Reason</strong>
        ${escapeHTML(ticket.reason)}
      </div>

      <div class="detail-item">
        <strong>Confidence (demo estimate)</strong>
        ${escapeHTML(ticket.confidence)}%
      </div>
    </div>

    <h3 style="margin-top:22px">Email History</h3>

    <div class="history">
      ${history.length
        ? history.map((message, index) => `
          <div class="detail-item" style="margin-top:12px">
            <strong>Message ${index + 1}</strong>
            <p>${escapeHTML(message)}</p>
          </div>
        `).join("")
        : "<p>No message history available.</p>"
      }
    </div>
  `;

  document.getElementById("emailDetails").scrollIntoView({
    behavior: "smooth",
    block: "start"
  });
}

searchEmail.addEventListener("input", renderInbox);
categoryFilter.addEventListener("change", renderInbox);
urgencyFilter.addEventListener("change", renderInbox);

// Refresh when another page updates localStorage.
window.addEventListener("storage", event => {
  if (event.key === STORAGE_KEY) {
    loadTickets();
  }
});

loadTickets();