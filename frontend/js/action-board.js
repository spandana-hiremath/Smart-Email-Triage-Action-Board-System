"use strict";

const lanes = Array.from(document.querySelectorAll(".board-lane"));
const boardMessage = document.getElementById("boardMessage");
const boardDetails = document.getElementById("boardTicketDetails");
let tickets = [];
let agents = [];
let draggedTicketId = null;
let currentTicketId = null;
const STATUSES = ["New", "In Progress", "Waiting for Customer", "Resolved", "Closed"];

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[char]);
}

function setMessage(text, error = false) {
  boardMessage.textContent = text;
  boardMessage.classList.toggle("error", error);
}

function categoryClass(category) {
  return `category-${String(category || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}`;
}

function statusClass(status) {
  return `status-${String(status || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}`;
}

function remaining(deadline) {
  const difference = new Date(deadline).getTime() - Date.now();
  if (difference <= 0) return `Overdue ${Math.floor(Math.abs(difference) / 60000)}m`;
  const hours = Math.floor(difference / 3600000);
  const minutes = Math.floor((difference % 3600000) / 60000);
  const seconds = Math.floor((difference % 60000) / 1000);
  return `${hours}h ${minutes}m ${seconds}s`;
}

function updateCountdowns() {
  document.querySelectorAll("[data-sla-deadline]").forEach((element) => {
    element.textContent = remaining(element.dataset.slaDeadline);
  });
}

function renderBoard() {
  lanes.forEach((lane) => {
    const stage = lane.dataset.stage;
    const matching = tickets.filter((ticket) => ticket.workflowStage === stage);
    lane.querySelector(".lane-count").textContent = String(matching.length);
    lane.querySelector(".lane-tickets").innerHTML = matching.map((ticket) => `
      <article class="ticket-card" draggable="true" data-ticket-card="${escapeHTML(ticket.publicId)}">
        <p>${escapeHTML(ticket.publicId)} · <span class="category-tag ${escapeHTML(categoryClass(ticket.category))}">${escapeHTML(ticket.category)}</span></p>
        <h3>${escapeHTML(ticket.subject)}</h3>
        <p>${escapeHTML(ticket.customerName || ticket.customerEmail)}</p>
        <p><strong>Status:</strong> ${escapeHTML(ticket.status)} · <strong>Agent:</strong> ${escapeHTML(ticket.assignedAgent || "Unassigned")}</p>
        <p><span class="tag ${escapeHTML(ticket.priority)}">${escapeHTML(ticket.priority)}</span>
          ${escapeHTML(ticket.sentiment)} ${ticket.isDemo ? '<span class="sample-badge">SAMPLE</span>' : ""}</p>
        <p><span class="sla-state ${escapeHTML(ticket.sla.status)}">${escapeHTML(ticket.sla.status)}</span>
          ${ticket.sla.escalated ? " · Escalated" : ""}
          <span data-sla-deadline="${escapeHTML(ticket.sla.deadline)}"></span></p>
        <label>Assigned agent
          <select data-assignment-select="${escapeHTML(ticket.publicId)}">
            <option value="">Unassigned</option>
            ${agents.map((agent) => `<option value="${escapeHTML(agent)}"${ticket.assignedAgent === agent ? " selected" : ""}>${escapeHTML(agent)}</option>`).join("")}
          </select>
        </label>
        <label>Ticket status
          <select class="status-control ${escapeHTML(statusClass(ticket.status))}" data-status-select="${escapeHTML(ticket.publicId)}">
            ${STATUSES.map((status) => `<option${ticket.status === status ? " selected" : ""}>${status}</option>`).join("")}
          </select>
        </label>
        <label>Move to
          <select data-stage-select="${escapeHTML(ticket.publicId)}" aria-label="Move ${escapeHTML(ticket.publicId)} to stage">
            ${["New", "Draft Ready", "Ticket Created", "Resolved"].map((value) => `<option${value === stage ? " selected" : ""}>${value}</option>`).join("")}
          </select>
        </label>
        <button type="button" data-view-ticket="${escapeHTML(ticket.publicId)}">Details</button>
      </article>
    `).join("") || '<p class="muted">No tickets in this stage.</p>';
  });
  updateCountdowns();
}

async function loadBoard() {
  try {
    const [result, agentResult] = await Promise.all([
      window.TriageApi.tickets(),
      window.TriageApi.agents()
    ]);
    tickets = result.tickets;
    agents = agentResult.agents;
    renderBoard();
  } catch (error) {
    setMessage(`Could not load action board: ${error.message}`, true);
  }
}

async function showTicket(id) {
  currentTicketId = id;
  boardDetails.innerHTML = "<h2>Ticket details</h2><p>Loading…</p>";
  try {
    const { ticket } = await window.TriageApi.ticket(id);
    boardDetails.innerHTML = `
      <h2>${escapeHTML(ticket.publicId)} — ${escapeHTML(ticket.subject)}</h2>
      <div class="workflow-detail-grid">
        <div><strong>Customer</strong>${escapeHTML(ticket.customerName || ticket.customerEmail)}</div>
        <div><strong>Customer email</strong>${escapeHTML(ticket.customerEmail)}</div>
        <div><strong>Assigned agent</strong>
          <select data-detail-agent aria-label="Assigned support agent">
            <option value="">Unassigned</option>
            ${agents.map((agent) => `<option value="${escapeHTML(agent)}"${ticket.assignedAgent === agent ? " selected" : ""}>${escapeHTML(agent)}</option>`).join("")}
          </select>
        </div>
        <div><strong>Category / priority</strong>${escapeHTML(ticket.category)} / ${escapeHTML(ticket.priority)}</div>
        <div><strong>Suggested action</strong>${escapeHTML(ticket.suggestedAction || "Review the customer request.")}</div>
        <div><strong>Status</strong>
          <select data-detail-status aria-label="Ticket status">${STATUSES.map((status) => `<option${ticket.status === status ? " selected" : ""}>${status}</option>`).join("")}</select>
        </div>
        <div><strong>Record / order ID</strong>${ticket.isDemo ? '<span class="sample-badge">FICTIONAL SAMPLE</span>' : "Live"} · ${escapeHTML(ticket.orderId || "Not provided")}</div>
        <div><strong>Sentiment / frustration risk</strong>${escapeHTML(ticket.sentiment)} / ${escapeHTML(ticket.frustrationRisk.level)}</div>
        <div><strong>SLA</strong><span class="sla-state ${escapeHTML(ticket.sla.status)}">${escapeHTML(ticket.sla.status)}</span>
          ${ticket.sla.escalated ? '<strong class="escalated-label">Escalated</strong>' : ""}
          <span data-sla-deadline="${escapeHTML(ticket.sla.deadline)}"></span></div>
      </div>
      <p><strong>Issue summary:</strong> ${escapeHTML(ticket.issueSummary)}</p>
      <p><strong>Suggested action:</strong> ${escapeHTML(ticket.suggestedAction || "Review the customer request.")}</p>
      <p><strong>Reasoning:</strong> ${escapeHTML(ticket.reasoningTags.join("; "))}</p>
      <p><strong>Frustration signal:</strong> ${escapeHTML(ticket.frustrationRisk.reason)}</p>
      <p class="warning-message"><strong>Rule-based escalation recommendation (${escapeHTML(ticket.escalationRecommendation.level)}):</strong> ${escapeHTML(ticket.escalationRecommendation.recommendation)}</p>
      <h3>Customer email conversation</h3>
      <ol class="email-conversation">${ticket.emails.map((email) => `
        <li><strong>${escapeHTML(email.sender || email.senderEmail)} · ${escapeHTML(email.subject)}</strong>
          <time>${escapeHTML(new Date(email.receivedAt).toLocaleString())}</time>
          <p>${escapeHTML(email.body)}</p>
        </li>`).join("") || "<li>No email history recorded.</li>"}</ol>
      <h3>Internal note</h3>
      <label for="boardNoteAuthor">Author</label>
      <select id="boardNoteAuthor">
        ${agents.map((agent) => `<option value="${escapeHTML(agent)}"${ticket.assignedAgent === agent ? " selected" : ""}>${escapeHTML(agent)}</option>`).join("")}
      </select>
      <textarea id="boardInternalNote" maxlength="5000" placeholder="Add a private note for the support team"></textarea>
      <button type="button" id="boardSaveNote">Add internal note</button>
      <h3>Activity timeline</h3>
      <ol class="activity-timeline">${ticket.history.map((item) => `
        <li class="${item.eventType === "internal_note" ? "internal-note" : ""}">
          <span class="activity-kind">${item.eventType === "internal_note" ? "INTERNAL NOTE" : escapeHTML(item.eventType.replaceAll("_", " "))}</span>
          <p>${escapeHTML(item.description)}</p>
          <small>${escapeHTML(item.author || "System")} · ${escapeHTML(new Date(item.createdAt).toLocaleString())}</small>
        </li>`).join("") || "<li>No activity recorded.</li>"}</ol>
      <h3>Workflow history</h3>
      <ol>${ticket.workflowHistory.map((item) => `<li>${escapeHTML(item.fromStage || "Created")} to ${escapeHTML(item.toStage)} by ${escapeHTML(item.actor)} — ${escapeHTML(new Date(item.createdAt).toLocaleString())}</li>`).join("") || "<li>No workflow changes recorded.</li>"}</ol>
    `;
    updateCountdowns();
    document.getElementById("boardSaveNote").addEventListener("click", async () => {
      try {
        await window.TriageApi.addInternalNote(
          id,
          document.getElementById("boardInternalNote").value,
          document.getElementById("boardNoteAuthor").value
        );
        setMessage("Internal note saved.");
        await loadBoard();
        await showTicket(id);
      } catch (error) {
        setMessage(`Could not save internal note: ${error.message}`, true);
      }
    });
  } catch (error) {
    boardDetails.innerHTML = `<h2>Ticket details</h2><p class="page-message error">${escapeHTML(error.message)}</p>`;
  }
}

lanes.forEach((lane) => {
  lane.addEventListener("dragstart", (event) => {
    const card = event.target.closest("[data-ticket-card]");
    if (!card) return;
    draggedTicketId = card.dataset.ticketCard;
    event.dataTransfer.setData("text/plain", draggedTicketId);
    event.dataTransfer.effectAllowed = "move";
  });
  lane.addEventListener("dragover", (event) => {
    event.preventDefault();
    lane.classList.add("is-drop-target");
  });
  lane.addEventListener("dragleave", (event) => {
    if (!lane.contains(event.relatedTarget)) lane.classList.remove("is-drop-target");
  });
  lane.addEventListener("drop", async (event) => {
    event.preventDefault();
    lane.classList.remove("is-drop-target");
    const id = event.dataTransfer.getData("text/plain") || draggedTicketId;
    if (id) await moveTicket(id, lane.dataset.stage);
  });
});

async function moveTicket(id, stage) {
  try {
    await window.TriageApi.updateStage(id, stage);
    setMessage(`Ticket ${id} moved to ${stage}.`);
    await loadBoard();
    if (currentTicketId === id) await showTicket(id);
  } catch (error) {
    setMessage(`Could not move ticket: ${error.message}`, true);
  }
}

document.querySelector(".board").addEventListener("change", (event) => {
  const select = event.target.closest("[data-stage-select]");
  if (select) moveTicket(select.dataset.stageSelect, select.value);
  const status = event.target.closest("[data-status-select]");
  if (status) updateTicketStatus(status.dataset.statusSelect, status.value);
  const assignment = event.target.closest("[data-assignment-select]");
  if (assignment) assignTicket(assignment.dataset.assignmentSelect, assignment.value || null);
});
boardDetails.addEventListener("change", async (event) => {
  const status = event.target.closest("[data-detail-status]");
  const assignment = event.target.closest("[data-detail-agent]");
  if (!status && !assignment) return;
  try {
    if (status) {
      await window.TriageApi.updateStatus(currentTicketId, status.value);
    } else {
      await window.TriageApi.assignTicket(currentTicketId, assignment.value || null);
    }
    setMessage("Ticket changes saved.");
    await loadBoard();
    await showTicket(currentTicketId);
  } catch (error) {
    setMessage(`Could not save ticket changes: ${error.message}`, true);
    await showTicket(currentTicketId);
  }
});

async function updateTicketStatus(id, status) {
  try {
    await window.TriageApi.updateStatus(id, status);
    setMessage(`Ticket ${id} status saved as ${status}.`);
    await loadBoard();
  } catch (error) {
    setMessage(`Could not update ticket status: ${error.message}`, true);
    await loadBoard();
  }
}

async function assignTicket(id, agent) {
  try {
    await window.TriageApi.assignTicket(id, agent);
    setMessage(`Ticket ${id} assigned to ${agent || "Unassigned"}.`);
    await loadBoard();
  } catch (error) {
    setMessage(`Could not assign ticket: ${error.message}`, true);
    await loadBoard();
  }
}
document.querySelector(".board").addEventListener("click", (event) => {
  const button = event.target.closest("[data-view-ticket]");
  if (button) showTicket(button.dataset.viewTicket);
});
window.setInterval(updateCountdowns, 1000);

loadBoard();
