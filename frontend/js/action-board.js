"use strict";

const lanes = Array.from(document.querySelectorAll(".board-lane"));
const boardMessage = document.getElementById("boardMessage");
const boardDetails = document.getElementById("boardTicketDetails");
let tickets = [];
let draggedTicketId = null;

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
    const result = await window.TriageApi.tickets();
    tickets = result.tickets;
    renderBoard();
  } catch (error) {
    setMessage(`Could not load action board: ${error.message}`, true);
  }
}

async function showTicket(id) {
  boardDetails.innerHTML = "<h2>Ticket details</h2><p>Loading…</p>";
  try {
    const { ticket } = await window.TriageApi.ticket(id);
    boardDetails.innerHTML = `
      <h2>${escapeHTML(ticket.publicId)} — ${escapeHTML(ticket.subject)}</h2>
      <div class="workflow-detail-grid">
        <div><strong>Customer</strong>${escapeHTML(ticket.customerName || ticket.customerEmail)}</div>
        <div><strong>Assigned agent</strong>${escapeHTML(ticket.assignedAgent || "Unassigned")}</div>
        <div><strong>Category / priority</strong>${escapeHTML(ticket.category)} / ${escapeHTML(ticket.priority)}</div>
          <div><strong>Suggested action</strong>${escapeHTML(ticket.suggestedAction || "Review the customer request.")}</div>
        <div><strong>Status / record</strong>${escapeHTML(ticket.status)} / ${ticket.isDemo ? '<span class="sample-badge">FICTIONAL SAMPLE</span>' : "Live"}</div>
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
      <p><strong>Conversation messages:</strong> ${ticket.emails.length}</p>
      <h3>Ticket history</h3>
      <ol>${ticket.history.map((item) => `<li>${escapeHTML(item.description)} — ${escapeHTML(new Date(item.createdAt).toLocaleString())}</li>`).join("") || "<li>No ticket history recorded.</li>"}</ol>
      <h3>Workflow history</h3>
      <ol>${ticket.workflowHistory.map((item) => `<li>${escapeHTML(item.fromStage || "Created")} to ${escapeHTML(item.toStage)} by ${escapeHTML(item.actor)} — ${escapeHTML(new Date(item.createdAt).toLocaleString())}</li>`).join("") || "<li>No workflow changes recorded.</li>"}</ol>
    `;
    updateCountdowns();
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
  } catch (error) {
    setMessage(`Could not move ticket: ${error.message}`, true);
  }
}

document.querySelector(".board").addEventListener("change", (event) => {
  const select = event.target.closest("[data-stage-select]");
  if (select) moveTicket(select.dataset.stageSelect, select.value);
});
document.querySelector(".board").addEventListener("click", (event) => {
  const button = event.target.closest("[data-view-ticket]");
  if (button) showTicket(button.dataset.viewTicket);
});
window.setInterval(updateCountdowns, 1000);

loadBoard();
