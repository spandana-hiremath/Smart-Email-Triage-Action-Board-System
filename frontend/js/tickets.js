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
let agents = [];
let selectedId = null;
const STATUSES = ["New", "In Progress", "Waiting for Customer", "Resolved", "Closed"];

function agentOptions(selected, includeUnassigned = true) {
  const options = includeUnassigned
    ? `<option value="">Unassigned</option>${agents.map((agent) => `<option value="${escapeHTML(agent)}"${selected === agent ? " selected" : ""}>${escapeHTML(agent)}</option>`).join("")}`
    : agents.map((agent) => `<option value="${escapeHTML(agent)}"${selected === agent ? " selected" : ""}>${escapeHTML(agent)}</option>`).join("");
  return options;
}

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

function statusClass(status) {
  return `status-${String(status || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}`;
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
      <td><select class="status-select" data-assignment-id="${escapeHTML(ticket.publicId)}" aria-label="Assign ${escapeHTML(ticket.publicId)}">
        ${agentOptions(ticket.assignedAgent)}
      </select></td>
      <td>
        <select class="status-select status-control ${escapeHTML(statusClass(ticket.status))}" data-status-id="${escapeHTML(ticket.publicId)}" aria-label="Status for ${escapeHTML(ticket.publicId)}">
          ${STATUSES.map((status) => `<option${ticket.status === status ? " selected" : ""}>${status}</option>`).join("")}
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
    const [result, agentResult] = await Promise.all([
      window.TriageApi.tickets(),
      window.TriageApi.agents()
    ]);
    tickets = result.tickets;
    agents = agentResult.agents;
    renderTickets();
  } catch (error) {
    listElement.innerHTML = `<tr><td colspan="10">Could not load tickets: ${escapeHTML(error.message)}</td></tr>`;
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
          <div><strong>Customer email</strong>${escapeHTML(ticket.customerEmail)}</div>
          <div><strong>Assigned agent</strong>
            <select data-detail-assignment aria-label="Assigned support agent">${agentOptions(ticket.assignedAgent)}</select>
          </div>
          <div><strong>Order</strong>${escapeHTML(ticket.orderId || "Not provided")}</div>
          <div><strong>Category / priority</strong>${escapeHTML(ticket.category)} / ${escapeHTML(ticket.priority)}</div>
          <div><strong>Sentiment</strong>${escapeHTML(ticket.sentiment)}</div>
          <div><strong>Stage</strong>${escapeHTML(ticket.workflowStage)}</div>
          <div><strong>Status</strong>
            <select class="status-control ${escapeHTML(statusClass(ticket.status))}" data-detail-status aria-label="Ticket status">${STATUSES.map((status) => `<option${ticket.status === status ? " selected" : ""}>${status}</option>`).join("")}</select>
          </div>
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
        <h3>Customer email conversation</h3>
        <ol class="email-conversation">${ticket.emails.map((email) => `
          <li><strong>${escapeHTML(email.sender || email.senderEmail)} · ${escapeHTML(email.subject)}</strong>
            <time>${escapeHTML(new Date(email.receivedAt).toLocaleString())}</time>
            <p>${escapeHTML(email.body)}</p>
          </li>`).join("") || "<li>No email history.</li>"}</ol>
        <h3>Internal note</h3>
        <label for="noteAuthor">Author</label>
        <select id="noteAuthor">${agentOptions(ticket.assignedAgent, false)}</select>
        <textarea id="internalNote" maxlength="5000" placeholder="Add a private note for the support team"></textarea>
        <button type="button" id="saveInternalNote">Add internal note</button>
        <h3>Activity timeline</h3>
        <ol class="activity-timeline">${ticket.history.map((item) => `
          <li class="${item.eventType === "internal_note" ? "internal-note" : ""}">
            <span class="activity-kind">${item.eventType === "internal_note" ? "INTERNAL NOTE" : escapeHTML(item.eventType.replaceAll("_", " "))}</span>
            <p>${escapeHTML(item.description)}</p>
            <small>${escapeHTML(item.author || "System")} · ${escapeHTML(new Date(item.createdAt).toLocaleString())}</small>
          </li>`).join("") || "<li>No activity recorded.</li>"}</ol>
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
    document.getElementById("saveInternalNote").addEventListener("click", async () => {
      try {
        const note = document.getElementById("internalNote").value;
        const author = document.getElementById("noteAuthor").value;
        await window.TriageApi.addInternalNote(id, note, author);
        setMessage("Internal note saved.");
        await loadTickets();
        await showDetails(id);
      } catch (error) {
        setMessage(`Could not save internal note: ${error.message}`, true);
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
  const assignment = event.target.closest("[data-assignment-id]");
  if (!select && !assignment) return;
  try {
    const id = select ? select.dataset.statusId : assignment.dataset.assignmentId;
    if (select) {
      await window.TriageApi.updateStatus(id, select.value);
      setMessage(`Ticket ${id} status saved.`);
    } else {
      await window.TriageApi.assignTicket(id, assignment.value || null);
      setMessage(`Ticket ${id} assignment saved.`);
    }
    await loadTickets();
    if (selectedId === id) await showDetails(selectedId);
  } catch (error) {
    setMessage(`Ticket update failed: ${error.message}`, true);
    await loadTickets();
  }
});
detailsElement.addEventListener("change", async (event) => {
  const status = event.target.closest("[data-detail-status]");
  const assignment = event.target.closest("[data-detail-assignment]");
  if (!status && !assignment) return;
  try {
    if (status) {
      await window.TriageApi.updateStatus(selectedId, status.value);
      setMessage(`Ticket status saved as ${status.value}.`);
    } else {
      await window.TriageApi.assignTicket(selectedId, assignment.value || null);
      setMessage(`Ticket assigned to ${assignment.value || "Unassigned"}.`);
    }
    await loadTickets();
    await showDetails(selectedId);
  } catch (error) {
    setMessage(`Ticket update failed: ${error.message}`, true);
    await showDetails(selectedId);
  }
});
searchElement.addEventListener("input", renderTickets);
filterElements.forEach((element) => element.addEventListener("change", renderTickets));
window.setInterval(updateCountdowns, 1000);

loadTickets();
