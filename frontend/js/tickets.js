"use strict";

const listElement = document.getElementById("ticketsList");
const detailsElement = document.getElementById("ticketDetails");
const messageElement = document.getElementById("ticketMessage");
const searchElement = document.getElementById("ticketSearch");
const filterElements = [
  document.getElementById("ticketStatusFilter"),
  document.getElementById("ticketPriorityFilter"),
  document.getElementById("ticketCategoryFilter")
];

let tickets = [];
let selectedId = null;

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[char]);
}

function setMessage(text, error = false) {
  messageElement.textContent = text;
  messageElement.classList.toggle("error", error);
}

function categoryClass(category) {
  return `category-${String(category || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}`;
}

function countdown(deadline) {
  const difference = new Date(deadline).getTime() - Date.now();
  if (!Number.isFinite(difference)) return "Unavailable";
  const value = Math.abs(difference);
  const hours = Math.floor(value / 3600000);
  const minutes = Math.floor((value % 3600000) / 60000);
  const seconds = Math.floor((value % 60000) / 1000);
  return difference < 0 ? `Overdue ${hours}h ${minutes}m` : `${hours}h ${minutes}m ${seconds}s`;
}

function updateCountdowns() {
  document.querySelectorAll("[data-sla-deadline]").forEach((item) => {
    item.textContent = countdown(item.dataset.slaDeadline);
  });
}

function filteredTickets() {
  const query = searchElement.value.trim().toLowerCase();
  const rank = { Critical: 4, High: 3, Medium: 2, Low: 1 };
  return tickets.filter((ticket) => {
    const matchesText = [
      ticket.publicId, ticket.customerEmail, ticket.customerName,
      ticket.subject, ticket.issueSummary
    ].join(" ").toLowerCase().includes(query);
    return matchesText &&
      (!filterElements[0].value || ticket.status === filterElements[0].value) &&
      (!filterElements[1].value || ticket.priority === filterElements[1].value) &&
      (!filterElements[2].value || ticket.category === filterElements[2].value);
  }).sort((a, b) => (rank[b.priority] || 0) - (rank[a.priority] || 0));
}

function renderTickets() {
  const filtered = filteredTickets();
  listElement.innerHTML = filtered.map((ticket) => `
    <tr>
      <td>${escapeHTML(ticket.publicId)}${ticket.isDemo ? '<br><span class="sample-badge">SAMPLE</span>' : ""}</td>
      <td>${escapeHTML(ticket.customerName || ticket.customerEmail)}</td>
      <td>${escapeHTML(ticket.subject)}</td>
      <td><span class="category-tag ${escapeHTML(categoryClass(ticket.category))}">${escapeHTML(ticket.category)}</span></td>
      <td><span class="tag ${escapeHTML(ticket.priority)}">${escapeHTML(ticket.priority)}</span></td>
      <td>${escapeHTML(ticket.sentiment)}</td>
      <td><span class="sla-state ${escapeHTML(ticket.sla.status)}">${escapeHTML(ticket.sla.status)}</span>
        ${ticket.sla.escalated ? '<strong class="escalated-label">Escalated</strong>' : ""}
        <span data-sla-deadline="${escapeHTML(ticket.sla.deadline)}"></span></td>
      <td>${escapeHTML(ticket.assignedAgent || "Unassigned")}</td>
      <td>
        <select class="status-select" data-status-id="${escapeHTML(ticket.publicId)}" aria-label="Status for ${escapeHTML(ticket.publicId)}">
          ${["New", "Open", "In Progress", "Pending", ...(ticket.sla.escalated || ticket.status === "Escalated" ? ["Escalated"] : []), "Resolved"].map((status) => `<option${ticket.status === status ? " selected" : ""}>${status}</option>`).join("")}
        </select>
      </td>
      <td><button type="button" data-ticket-id="${escapeHTML(ticket.publicId)}">View</button></td>
    </tr>
  `).join("") || '<tr><td colspan="10">No tickets match these filters.</td></tr>';
  updateCountdowns();
}

async function loadTickets() {
  listElement.innerHTML = '<tr><td colspan="10">Loading tickets…</td></tr>';
  try {
    const result = await window.TriageApi.tickets();
    tickets = result.tickets;
    renderTickets();
  } catch (error) {
    listElement.innerHTML = `<tr><td colspan="9">Could not load tickets: ${escapeHTML(error.message)}</td></tr>`;
  }
}

async function showDetails(id) {
  selectedId = id;
  detailsElement.innerHTML = "<h2>Ticket details</h2><p>Loading…</p>";
  try {
    const { ticket } = await window.TriageApi.ticket(id);
    const reply = await window.TriageApi.replySuggestion(id);
    detailsElement.innerHTML = `
      <h2>${escapeHTML(ticket.publicId)} — ${escapeHTML(ticket.subject)}</h2>
      <div class="workflow-detail">
        <div class="workflow-detail-grid">
          <div><strong>Customer</strong>${escapeHTML(ticket.customerName || ticket.customerEmail)}</div>
          <div><strong>Assigned agent</strong>${escapeHTML(ticket.assignedAgent || "Unassigned")}</div>
          <div><strong>Order</strong>${escapeHTML(ticket.orderId || "Not provided")}</div>
          <div><strong>Category / priority</strong>${escapeHTML(ticket.category)} / ${escapeHTML(ticket.priority)}</div>
          <div><strong>Sentiment</strong>${escapeHTML(ticket.sentiment)}</div>
          <div><strong>Stage</strong>${escapeHTML(ticket.workflowStage)}</div>
          <div><strong>Status</strong>${escapeHTML(ticket.status)}</div>
          <div><strong>Created</strong>${escapeHTML(new Date(ticket.createdAt).toLocaleString())}</div>
          <div><strong>Record</strong>${ticket.isDemo ? '<span class="sample-badge">FICTIONAL SAMPLE</span>' : "Live record"}</div>
          <div><strong>SLA</strong><span class="sla-state ${escapeHTML(ticket.sla.status)}">${escapeHTML(ticket.sla.status)}</span>
            ${ticket.sla.escalated ? '<strong class="escalated-label">Escalated</strong>' : ""}
            <span data-sla-deadline="${escapeHTML(ticket.sla.deadline)}"></span></div>
        </div>
        <p><strong>Issue:</strong> ${escapeHTML(ticket.issueSummary)}</p>
        <p><strong>Suggested action:</strong> ${escapeHTML(ticket.suggestedAction || "Review the customer request.")}</p>
        <p><strong>Classification reasons:</strong> ${escapeHTML(ticket.reasoningTags.join("; "))}</p>
        <p><strong>Customer frustration risk:</strong> ${escapeHTML(ticket.frustrationRisk.level)} — ${escapeHTML(ticket.frustrationRisk.reason)}</p>
        <p class="warning-message"><strong>Rule-based escalation recommendation (${escapeHTML(ticket.escalationRecommendation.level)}):</strong> ${escapeHTML(ticket.escalationRecommendation.recommendation)}</p>
        ${ticket.recommendations.length ? `<div><strong>Similar resolved tickets</strong><ul>${ticket.recommendations.map((item) => `<li>${escapeHTML(item.publicId)} (${Math.round(item.similarity * 100)}% similar): ${escapeHTML(item.resolution)}</li>`).join("")}</ul></div>` : "<p>No similar resolved tickets found yet.</p>"}
        <label for="stageSelect"><strong>Move workflow stage</strong></label>
        <select id="stageSelect">${["New", "Draft Ready", "Ticket Created", "Resolved"].map((stage) => `<option${ticket.workflowStage === stage ? " selected" : ""}>${stage}</option>`).join("")}</select>
        <label for="resolutionNote"><strong>Resolution note (optional)</strong></label>
        <textarea id="resolutionNote" placeholder="Record the verified resolution for future recommendations">${escapeHTML(ticket.resolutionNote || "")}</textarea>
        <button type="button" id="saveTicketStage">Save workflow</button>
        <h3>Rule-based reply suggestion (local fallback; never sent automatically)</h3>
        <textarea id="replySuggestion" rows="6">${escapeHTML(reply.suggestion)}</textarea>
        <p class="muted">${escapeHTML(reply.disclaimer)}</p>
        <h3>Email history</h3>
        <ol>${ticket.emails.map((email) => `<li><strong>${escapeHTML(new Date(email.receivedAt).toLocaleString())}</strong><p>${escapeHTML(email.body)}</p></li>`).join("") || "<li>No email history.</li>"}</ol>
        <h3>Activity history</h3>
        <ol>${ticket.history.map((item) => `<li>${escapeHTML(item.description)} — ${escapeHTML(new Date(item.createdAt).toLocaleString())}</li>`).join("")}</ol>
        <h3>Workflow history</h3>
        <ol>${ticket.workflowHistory.map((item) => `<li>${escapeHTML(item.fromStage || "Created")} → ${escapeHTML(item.toStage)} by ${escapeHTML(item.actor)} — ${escapeHTML(new Date(item.createdAt).toLocaleString())}</li>`).join("") || "<li>No workflow changes recorded.</li>"}</ol>
      </div>
    `;
    updateCountdowns();
    document.getElementById("saveTicketStage").addEventListener("click", async () => {
      try {
        const stage = document.getElementById("stageSelect").value;
        const note = document.getElementById("resolutionNote").value;
        await window.TriageApi.updateStage(id, stage, note);
        setMessage(`Ticket ${ticket.publicId} moved to ${stage}.`);
        await loadTickets();
        await showDetails(id);
      } catch (error) {
        setMessage(`Update failed: ${error.message}`, true);
      }
    });
  } catch (error) {
    detailsElement.innerHTML = `<h2>Ticket details</h2><p class="page-message error">Could not load ticket: ${escapeHTML(error.message)}</p>`;
  }
}

listElement.addEventListener("click", (event) => {
  const button = event.target.closest("[data-ticket-id]");
  if (button) showDetails(button.dataset.ticketId);
});
listElement.addEventListener("change", async (event) => {
  const select = event.target.closest("[data-status-id]");
  if (!select) return;
  try {
    await window.TriageApi.updateStatus(select.dataset.statusId, select.value);
    setMessage(`Ticket ${select.dataset.statusId} status saved.`);
    await loadTickets();
    if (selectedId === select.dataset.statusId) await showDetails(selectedId);
  } catch (error) {
    setMessage(`Status update failed: ${error.message}`, true);
    await loadTickets();
  }
});
searchElement.addEventListener("input", renderTickets);
filterElements.forEach((element) => element.addEventListener("change", renderTickets));
window.setInterval(updateCountdowns, 1000);

loadTickets();
