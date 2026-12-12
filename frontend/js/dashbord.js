"use strict";

const seedSampleBtn = document.getElementById("seedSampleBtn");
const removeSampleBtn = document.getElementById("removeSampleBtn");
const processBtn = document.getElementById("processBtn");
const fileInput = document.getElementById("fileInput");
const emailInput = document.getElementById("emailInput");
const searchInput = document.getElementById("searchInput");
const ticketList = document.getElementById("ticketList");
const ticketDetails = document.getElementById("ticketDetails");
const message = document.getElementById("message");

let tickets = [];
let currentDetailsId = null;

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[char]);
}

function setMessage(text, isError = false) {
  message.textContent = text;
  message.classList.toggle("error-message", isError);
}

function readEmail(text) {
  const from = text.match(/^From:\s*(.+)$/im);
  const subject = text.match(/^Subject:\s*(.+)$/im);
  const order = text.match(/^(?:Order|Account|Invoice)\s*ID:\s*(.+)$/im);
  const body = text
    .replace(/^From:\s*.+$/im, "")
    .replace(/^Subject:\s*.+$/im, "")
    .replace(/^(?:Order|Account|Invoice)\s*ID:\s*.+$/im, "")
    .trim();

  return {
    sender: from ? from[1].trim() : "",
    subject: subject ? subject[1].trim() : "",
    orderId: order ? order[1].trim() : "",
    body
  };
}

function updateStats(stats) {
  document.getElementById("total").textContent = stats.totalEmails ?? 0;
  document.getElementById("unprocessed").textContent = stats.unprocessedEmails ?? 0;
  document.getElementById("pending").textContent = stats.openTickets ?? 0;
  document.getElementById("highPriorityEmails").textContent = stats.highPriorityEmails ?? 0;
  document.getElementById("resolved").textContent = stats.resolvedTickets ?? 0;
  document.getElementById("slaCompliance").textContent =
    `${stats.slaCompliance?.percentage ?? 100}%`;
  document.getElementById("slaSummary").textContent =
    `${stats.slaCompliance?.compliantTickets ?? 0} on time · ${stats.overdueTickets ?? 0} overdue · ${stats.escalatedTickets ?? 0} escalated`;
}

function renderTicketManagementStats(stats) {
  const statuses = [
    ["Total tickets", stats.totalTickets],
    ["New", stats.newTickets],
    ["In Progress", stats.inProgressTickets],
    ["Waiting for Customer", stats.waitingForCustomerTickets],
    ["Resolved", stats.resolvedTickets],
    ["Closed", stats.closedTickets]
  ];
  document.getElementById("ticketStatusCards").innerHTML = statuses.map(([label, count]) => `
    <div class="category-stat">
      <span>${escapeHTML(label)}</span>
      <strong>${escapeHTML(count ?? 0)}</strong>
    </div>
  `).join("");
  document.getElementById("agentWorkload").innerHTML = (stats.ticketsByAgent || []).map((agent) => `
    <div class="category-stat">
      <span>${escapeHTML(agent.name)}</span>
      <strong>${escapeHTML(agent.count)}</strong>
    </div>
  `).join("");
}

function categoryClass(category) {
  return `category-${String(category || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}`;
}

function renderCategoryCards(counts) {
  const element = document.getElementById("emailCategoryCards");
  element.innerHTML = Object.entries(counts).map(([category, count]) => `
    <div class="category-stat ${escapeHTML(categoryClass(category))}">
      <span>${escapeHTML(category)}</span>
      <strong>${escapeHTML(count)}</strong>
    </div>
  `).join("");
}

function renderMetrics(elementId, rows) {
  const element = document.getElementById(elementId);
  const maximum = Math.max(1, ...rows.map((row) => row.count));
  element.innerHTML = rows.length ? rows.map((row) => `
    <div class="dashboard-metric ${escapeHTML(categoryClass(row.name))}">
      <span>${escapeHTML(row.name)}</span>
      <span class="dashboard-metric-bar"><span style="width:${Math.max(3, row.count / maximum * 100)}%"></span></span>
      <strong>${escapeHTML(row.count)}</strong>
    </div>
  `).join("") : '<p class="muted">No stored records yet.</p>';
}

function renderRecentEmails(items, ticketsById) {
  const list = document.getElementById("recentEmailList");
  list.innerHTML = items.length ? items.slice(0, 8).map((item) => {
    const ticket = ticketsById.get(item.ticketId);
    const priority = ticket?.priority || item.priority || "—";
    return `
    <tr>
      <td>${escapeHTML(item.customerName || item.customerEmail)}</td>
      <td>${escapeHTML(item.subject)}</td>
      <td><span class="category-tag ${escapeHTML(categoryClass(item.category))}">${escapeHTML(item.category)}</span></td>
      <td><span class="tag ${escapeHTML(priority)}">${escapeHTML(priority)}</span></td>
      <td>${escapeHTML(new Date(item.receivedAt).toLocaleString())}</td>
      <td>${item.isDemo ? '<span class="sample-badge">SAMPLE</span>' : '<span class="muted">Live</span>'}</td>
    </tr>
  `;
  }).join("") : '<tr><td colspan="6">No emails received yet.</td></tr>';
}

function renderRecentTicketActivity(items) {
  const activity = document.getElementById("recentTicketActivity");
  activity.innerHTML = items.length ? items.map((item) => `
    <li>
      <div>
        <strong>${escapeHTML(item.customerName || item.customerEmail)}</strong>
        <span>${escapeHTML(item.ticketId)} · ${escapeHTML(item.subject)}</span>
        <small>${escapeHTML(new Date(item.updatedAt).toLocaleString())} · ${escapeHTML(item.priority)} priority</small>
      </div>
      <div class="activity-tags">
        <span class="status-label">${escapeHTML(item.status)}</span>
        ${item.isSample ? '<span class="sample-badge">SAMPLE</span>' : ""}
      </div>
    </li>
  `).join("") : "<li>No recent activity.</li>";
}

function updateSampleControls(sample) {
  const state = document.getElementById("sampleState");
  const counts = document.getElementById("sampleCounts");
  const banner = document.getElementById("sampleBanner");
  const hasSampleRecords = sample.emailCount > 0 || sample.ticketCount > 0;
  state.textContent = sample.active
    ? "SAMPLE RECORDS ACTIVE"
    : hasSampleRecords ? "Existing sample records identified" : "Sample records not loaded";
  state.classList.toggle("sample-active", sample.active);
  counts.textContent = hasSampleRecords
    ? `${sample.emailCount} tagged sample emails · ${sample.ticketCount} tagged sample tickets`
    : "Fictional records can be loaded once; repeated loads do not create duplicates.";
  seedSampleBtn.disabled = sample.active;
  removeSampleBtn.disabled = !hasSampleRecords;
  banner.hidden = !hasSampleRecords;
  banner.textContent = sample.active
    ? `${sample.emailCount} fictional sample emails and ${sample.ticketCount} sample tickets are included in these live database metrics.`
    : hasSampleRecords
      ? `Fictional sample records are tagged separately and can be removed without deleting live records.`
    : "";
}

function formatRemaining(deadline) {
  const remaining = new Date(deadline).getTime() - Date.now();
  if (!Number.isFinite(remaining)) return "SLA unavailable";
  if (remaining <= 0) {
    const overdue = Math.abs(remaining);
    return `Overdue ${Math.floor(overdue / 3600000)}h ${Math.floor((overdue % 3600000) / 60000)}m`;
  }
  const hours = Math.floor(remaining / 3600000);
  const minutes = Math.floor((remaining % 3600000) / 60000);
  const seconds = Math.floor((remaining % 60000) / 1000);
  return `${hours}h ${minutes}m ${seconds}s`;
}

function updateCountdowns() {
  document.querySelectorAll("[data-sla-deadline]").forEach((element) => {
    element.textContent = formatRemaining(element.dataset.slaDeadline);
  });
}

function renderTickets() {
  const query = searchInput.value.trim().toLowerCase();
  const rank = { Critical: 4, High: 3, Medium: 2, Low: 1 };
  const filtered = tickets
    .filter((ticket) => [
      ticket.publicId,
      ticket.customerName,
      ticket.customerEmail,
      ticket.subject,
      ticket.category,
      ticket.issueSummary
    ].join(" ").toLowerCase().includes(query))
    .sort((a, b) => (rank[b.priority] || 0) - (rank[a.priority] || 0));

  ticketList.innerHTML = filtered.map((ticket) => `
    <tr>
      <td>${escapeHTML(ticket.publicId)}</td>
      <td>${escapeHTML(ticket.customerName || ticket.customerEmail)}</td>
      <td><span class="category-tag ${escapeHTML(categoryClass(ticket.category))}">${escapeHTML(ticket.category)}</span></td>
      <td><span class="tag ${escapeHTML(ticket.priority)}">${escapeHTML(ticket.priority)}</span></td>
      <td>${escapeHTML(ticket.sentiment)}</td>
      <td>
        <span class="sla-state ${escapeHTML(ticket.sla.status)}">${escapeHTML(ticket.sla.status)}</span>
        <span data-sla-deadline="${escapeHTML(ticket.sla.deadline)}"></span>
      </td>
      <td>${escapeHTML(ticket.assignedAgent || "Unassigned")}</td>
      <td>${escapeHTML(ticket.status)}</td>
      <td>${ticket.isDemo ? '<span class="sample-badge">SAMPLE</span>' : '<span class="muted">Live</span>'}</td>
      <td><button type="button" class="view-ticket" data-ticket-id="${escapeHTML(ticket.publicId)}">View</button></td>
    </tr>
  `).join("") || '<tr><td colspan="10">No tickets match your search.</td></tr>';

  updateCountdowns();
}

async function refreshDashboard() {
  const [health, dashboard, ticketResult] = await Promise.all([
    window.TriageApi.health(),
    window.TriageApi.dashboard(),
    window.TriageApi.tickets()
  ]);
  const sampleResult = await window.TriageApi.demoStatus();
  document.getElementById("systemStatus").textContent =
    health.status === "ok" ? "● API Connected" : "● API Unavailable";
  updateStats(dashboard.stats);
  renderTicketManagementStats(dashboard.stats);
  renderCategoryCards(dashboard.stats.categoryCounts || {});
  renderMetrics("priorityMetrics", dashboard.stats.priorityDistribution);
  renderMetrics("categoryMetrics", dashboard.stats.emailCategoryDistribution);
  renderMetrics("sentimentMetrics", dashboard.stats.sentimentDistribution);
  tickets = ticketResult.tickets;
  const ticketsById = new Map(tickets.map((ticket) => [ticket.id, ticket]));
  renderRecentEmails(dashboard.stats.recentEmails || dashboard.stats.recentActivity, ticketsById);
  renderRecentTicketActivity(dashboard.stats.recentTicketActivity || []);
  updateSampleControls(sampleResult.demo);
  renderTickets();
}

async function loadTicketDetails(id) {
  currentDetailsId = id;
  ticketDetails.textContent = "Loading ticket details…";
  ticketDetails.className = "details-empty";
  try {
    const { ticket } = await window.TriageApi.ticket(id);
    const reply = await window.TriageApi.replySuggestion(id);
    ticketDetails.className = "ticket-detail-view";
    ticketDetails.innerHTML = `
      <div class="detail-grid">
        <div><strong>Ticket</strong>${escapeHTML(ticket.publicId)}</div>
        <div><strong>Customer</strong>${escapeHTML(ticket.customerName || ticket.customerEmail)}</div>
        <div><strong>Subject</strong>${escapeHTML(ticket.subject)}</div>
        <div><strong>Category / priority</strong>${escapeHTML(ticket.category)} / ${escapeHTML(ticket.priority)}</div>
        <div><strong>Suggested action</strong>${escapeHTML(ticket.suggestedAction || "Review the customer request.")}</div>
        <div><strong>Assigned agent</strong>${escapeHTML(ticket.assignedAgent || "Unassigned")}</div>
        <div><strong>Sentiment</strong>${escapeHTML(ticket.sentiment)}</div>
        <div><strong>Order ID</strong>${escapeHTML(ticket.orderId || "Not provided")}</div>
        <div><strong>SLA</strong><span class="sla-state ${escapeHTML(ticket.sla.status)}">${escapeHTML(ticket.sla.status)}</span>
          <span data-sla-deadline="${escapeHTML(ticket.sla.deadline)}"></span></div>
        <div><strong>Stage</strong>${escapeHTML(ticket.workflowStage)}</div>
        <div><strong>Record type</strong>${ticket.isDemo ? '<span class="sample-badge">FICTIONAL SAMPLE</span>' : "Live record"}</div>
      </div>
      <p><strong>Issue summary:</strong> ${escapeHTML(ticket.issueSummary)}</p>
      <p><strong>Reasoning:</strong> ${escapeHTML((ticket.reasoningTags || []).join("; "))}</p>
      ${ticket.frustrationRisk ? `<p class="warning-message">Customer frustration risk: ${escapeHTML(ticket.frustrationRisk.level)} — ${escapeHTML(ticket.frustrationRisk.reason)}</p>` : ""}
      ${ticket.escalationRecommendation ? `<p class="warning-message"><strong>Rule-based escalation recommendation (${escapeHTML(ticket.escalationRecommendation.level)}):</strong> ${escapeHTML(ticket.escalationRecommendation.recommendation)}</p>` : ""}
      ${ticket.recommendations?.length ? `<div><strong>Similar resolved tickets</strong><ul>${ticket.recommendations.map((item) => `<li>${escapeHTML(item.publicId)} — ${escapeHTML(item.subject)}: ${escapeHTML(item.resolution || "Resolved ticket")}</li>`).join("")}</ul></div>` : ""}
      <label for="statusSelect"><strong>Update status</strong></label>
      <select id="statusSelect">
        ${["New", "In Progress", "Waiting for Customer", "Resolved", "Closed"].map((status) => `<option${ticket.status === status ? " selected" : ""}>${status}</option>`).join("")}
      </select>
      <button type="button" id="saveStatus">Save status</button>
      <h3>Rule-based reply suggestion (local fallback; not AI-generated or sent)</h3>
      <textarea id="replyDraft" rows="6">${escapeHTML(reply.suggestion)}</textarea>
      <p class="muted">${escapeHTML(reply.disclaimer)}</p>
      <h3>Email history</h3>
      <ol>${(ticket.emails || []).map((email) => `<li><strong>${escapeHTML(email.receivedAt)}</strong> — ${escapeHTML(email.body)}</li>`).join("")}</ol>
    `;
    updateCountdowns();
    document.getElementById("saveStatus").addEventListener("click", async () => {
      try {
        const status = document.getElementById("statusSelect").value;
        await window.TriageApi.updateStatus(id, status);
        setMessage(`Ticket ${ticket.publicId} updated to ${status}.`);
        await refreshDashboard();
        await loadTicketDetails(id);
      } catch (error) {
        setMessage(`Could not update ticket: ${error.message}`, true);
      }
    });
  } catch (error) {
    ticketDetails.textContent = `Could not load ticket: ${error.message}`;
    ticketDetails.className = "error-message";
  }
}

ticketList.addEventListener("click", (event) => {
  const button = event.target.closest("[data-ticket-id]");
  if (button) loadTicketDetails(button.dataset.ticketId);
});

seedSampleBtn.addEventListener("click", async () => {
  seedSampleBtn.disabled = true;
  document.getElementById("sampleMessage").textContent = "Adding fictional sample emails and tickets to SQLite…";
  try {
    const result = await window.TriageApi.seedDemo();
    document.getElementById("sampleMessage").textContent = result.demo.seeded
      ? `Loaded ${result.demo.emailCount} fictional sample emails and ${result.demo.ticketCount} tickets.`
      : "Sample records are already loaded; no duplicates were added.";
    await refreshDashboard();
  } catch (error) {
    document.getElementById("sampleMessage").textContent = `Could not load sample records: ${error.message}`;
  } finally {
    if (!document.getElementById("sampleState").classList.contains("sample-active")) {
      seedSampleBtn.disabled = false;
    }
  }
});

removeSampleBtn.addEventListener("click", async () => {
  if (!window.confirm("Remove only fictional sample records? All live records will be preserved.")) return;
  removeSampleBtn.disabled = true;
  document.getElementById("sampleMessage").textContent = "Removing tagged sample records…";
  try {
    const result = await window.TriageApi.removeDemo();
    document.getElementById("sampleMessage").textContent =
      `Removed ${result.demo.emailCount} sample emails and ${result.demo.ticketCount} sample tickets. Live records were preserved.`;
    await refreshDashboard();
  } catch (error) {
    document.getElementById("sampleMessage").textContent = `Could not remove sample records: ${error.message}`;
  } finally {
    removeSampleBtn.disabled = !document.getElementById("sampleState").classList.contains("sample-active");
  }
});

processBtn.addEventListener("click", async () => {
  const text = emailInput.value.trim();
  if (!text) {
    setMessage("Paste an email before analyzing.", true);
    return;
  }

  const parsed = readEmail(text);
  processBtn.disabled = true;
  setMessage("Submitting and classifying email…");
  try {
    const result = await window.TriageApi.submitEmail(parsed);
    emailInput.value = "";
    const action = result.created ? "created a new ticket" : "merged into an existing ticket";
    setMessage(`${result.email.publicId || result.ticket.publicId}: ${result.classification.category}, ${result.classification.urgency}, ${result.classification.sentiment}; ${action}.`);
    await refreshDashboard();
    await loadTicketDetails(result.ticket.publicId);
  } catch (error) {
    setMessage(`Email was not submitted: ${error.message}`, true);
  } finally {
    processBtn.disabled = false;
  }
});

fileInput.addEventListener("change", async () => {
  const file = fileInput.files?.[0];
  if (!file) return;

  setMessage(`Importing ${file.name}…`);
  try {
    const result = await window.TriageApi.importFile(file);
    setMessage(`Imported ${result.imported} emails; ${result.createdTickets} tickets created and ${result.mergedEmails} emails merged.`);
    await refreshDashboard();
  } catch (error) {
    setMessage(`Import failed: ${error.message}`, true);
  } finally {
    fileInput.value = "";
  }
});

searchInput.addEventListener("input", renderTickets);
window.addEventListener("focus", () => refreshDashboard().catch((error) =>
  setMessage(`Could not refresh dashboard: ${error.message}`, true)
));
window.setInterval(updateCountdowns, 1000);

refreshDashboard().catch((error) => {
  document.getElementById("systemStatus").textContent = "● API Unavailable";
  setMessage(`Could not load dashboard data: ${error.message}`, true);
  ticketList.innerHTML = '<tr><td colspan="8">Dashboard data is currently unavailable.</td></tr>';
});
