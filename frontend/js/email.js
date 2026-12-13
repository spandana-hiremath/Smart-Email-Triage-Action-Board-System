"use strict";

const inboxList = document.getElementById("inboxList");
const searchEmail = document.getElementById("searchEmail");
const categoryFilter = document.getElementById("categoryFilter");
const urgencyFilter = document.getElementById("urgencyFilter");
const emailsMessage = document.getElementById("emptyMessage");
const composePanel = document.getElementById("composePanel");
const composeForm = document.getElementById("composeEmailForm");
const composeFeedback = document.getElementById("composeFeedback");
const submitEmailButton = document.getElementById("submitEmailButton");

let emails = [];
let ticketsById = new Map();

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[char]);
}

function updateSummary() {
  document.getElementById("totalEmails").textContent = emails.length;
  document.getElementById("highPriorityCount").textContent =
    emails.filter((email) => ["Critical", "High"].includes(
      ticketsById.get(email.ticketId)?.priority || email.priority || email.urgency
    )).length;
  document.getElementById("unprocessedCount").textContent =
    emails.filter((email) => email.processingStatus === "review_needed").length;
  document.getElementById("openTicketCount").textContent =
    new Set(ticketsById.size
      ? [...ticketsById.values()].filter((ticket) => ticket.status !== "Resolved").map((ticket) => ticket.id)
      : []).size;
}

function categoryClass(category) {
  return `category-${String(category || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}`;
}

function renderInbox() {
  const query = searchEmail.value.trim().toLowerCase();
  const category = categoryFilter.value;
  const priorityFilterValue = urgencyFilter.value;
  const rank = { Critical: 4, High: 3, Medium: 2, Low: 1 };
  const filtered = emails
    .filter((email) => {
      const ticket = ticketsById.get(email.ticketId);
      const priority = ticket?.priority || email.priority || email.urgency;
      const searchable = [
        email.customerName,
        email.sender,
        email.senderEmail,
        email.subject,
        email.body,
        email.issueSummary,
        ticket?.publicId
      ].join(" ").toLowerCase();
      return searchable.includes(query) &&
        (category === "All" || email.category === category) &&
        (priorityFilterValue === "All" || priority === priorityFilterValue);
    })
    .sort((a, b) => {
      const priorityA = ticketsById.get(a.ticketId)?.priority || a.priority || a.urgency;
      const priorityB = ticketsById.get(b.ticketId)?.priority || b.priority || b.urgency;
      return (rank[priorityB] || 0) - (rank[priorityA] || 0) ||
        new Date(b.receivedAt) - new Date(a.receivedAt);
    });

  emailsMessage.style.display = filtered.length ? "none" : "block";
  emailsMessage.textContent = filtered.length ? "" : "No emails match your search and filters.";
  inboxList.innerHTML = filtered.map((email) => {
    const ticket = ticketsById.get(email.ticketId);
    const priority = ticket?.priority || email.priority || email.urgency;
    return `
      <tr>
        <td><strong>${escapeHTML(email.customerName || email.sender || email.senderEmail)}</strong>
          <span class="sender-email">${escapeHTML(email.senderEmail)}</span></td>
        <td>${escapeHTML(email.subject)}</td>
        <td><span class="category-tag ${escapeHTML(categoryClass(email.category))}">${escapeHTML(email.category)}</span></td>
        <td><span class="tag ${escapeHTML(priority)}">${escapeHTML(priority)}</span></td>
        <td>${escapeHTML(email.sentiment)}</td>
        <td>${escapeHTML(new Date(email.receivedAt).toLocaleString())}</td>
        <td>${escapeHTML((email.processingStatus || "processed").replaceAll("_", " "))}</td>
        <td><button type="button" class="view-email" data-email-id="${escapeHTML(email.id)}">View</button></td>
      </tr>
    `;
  }).join("");
}

async function loadInbox() {
  emailsMessage.style.display = "block";
  emailsMessage.textContent = "Loading emails…";
  try {
    const [health, emailResult, ticketResult] = await Promise.all([
      window.TriageApi.health(),
      window.TriageApi.emails(),
      window.TriageApi.tickets()
    ]);
    document.getElementById("workspaceStatus").textContent =
      health.status === "ok" ? "● API Connected" : "● API Unavailable";
    emails = emailResult.emails;
    ticketsById = new Map(ticketResult.tickets.map((ticket) => [ticket.id, ticket]));
    updateSummary();
    renderInbox();
    return true;
  } catch (error) {
    document.getElementById("workspaceStatus").textContent = "● API Unavailable";
    emailsMessage.style.display = "block";
    emailsMessage.textContent = `Could not load inbox: ${error.message}`;
    return false;
  }
}

async function viewEmail(id) {
  const email = emails.find((item) => String(item.id) === String(id));
  if (!email) return;
  const ticket = ticketsById.get(email.ticketId);
  const details = document.getElementById("emailDetails");
  details.innerHTML = `
    <h2>Email Details</h2>
    <div class="details-grid">
      <div class="detail-item"><strong>Ticket</strong>${escapeHTML(ticket?.publicId || "No ticket")}</div>
      <div class="detail-item"><strong>From</strong>${escapeHTML(email.customerName || email.sender)} &lt;${escapeHTML(email.senderEmail)}&gt;</div>
      <div class="detail-item"><strong>Subject</strong>${escapeHTML(email.subject)}</div>
      <div class="detail-item"><strong>Record</strong>${email.isDemo ? '<span class="sample-badge">FICTIONAL SAMPLE</span>' : "Live record"}</div>
      <div class="detail-item"><strong>Support type</strong>${escapeHTML(email.supportType || email.category)}</div>
      <div class="detail-item"><strong>Category</strong>${escapeHTML(email.category)}</div>
      <div class="detail-item"><strong>Urgency</strong>${escapeHTML(email.urgency)}</div>
      <div class="detail-item"><strong>Priority</strong>${escapeHTML(ticket?.priority || email.priority || email.urgency)}</div>
      <div class="detail-item"><strong>Sentiment</strong>${escapeHTML(email.sentiment)}</div>
      <div class="detail-item"><strong>Processing status</strong>${escapeHTML((email.processingStatus || "processed").replaceAll("_", " "))}</div>
      <div class="detail-item"><strong>Order / Account ID</strong>${escapeHTML(email.orderId || "Not provided")}</div>
      <div class="detail-item"><strong>Customer</strong>${escapeHTML(email.customerName || "Not identified")}</div>
      <div class="detail-item"><strong>Confidence (rule estimate)</strong>${Math.round(email.confidence * 100)}%</div>
      <div class="detail-item"><strong>Reasoning</strong>${escapeHTML(email.reasoningTags.join("; "))}</div>
      <div class="detail-item"><strong>Issue summary</strong>${escapeHTML(email.issueSummary)}</div>
      <div class="detail-item"><strong>Suggested action</strong>${escapeHTML(email.suggestedAction || "Review the customer request.")}</div>
      <div class="detail-item"><strong>Received</strong>${escapeHTML(new Date(email.receivedAt).toLocaleString())}</div>
    </div>
    <h3 style="margin-top:22px">Message</h3>
    <div class="detail-item"><p>${escapeHTML(email.body)}</p></div>
    ${ticket ? `<h3 style="margin-top:22px">SLA status</h3><div class="detail-item">${escapeHTML(ticket.sla.status)} — ${escapeHTML(new Date(ticket.sla.deadline).toLocaleString())}</div>` : ""}
  `;
  details.scrollIntoView({ behavior: "smooth", block: "start" });
}

function showComposeFeedback(message, isError = false) {
  composeFeedback.textContent = message;
  composeFeedback.classList.toggle("error", isError);
}

function openCompose() {
  composePanel.hidden = false;
  document.getElementById("openComposeButton").setAttribute("aria-expanded", "true");
  composePanel.scrollIntoView({ behavior: "smooth", block: "start" });
  composeForm.elements.customerName.focus();
}

function closeCompose() {
  composePanel.hidden = true;
  document.getElementById("openComposeButton").setAttribute("aria-expanded", "false");
}

async function submitComposedEmail(event) {
  event.preventDefault();
  showComposeFeedback("");
  if (!composeForm.reportValidity()) return;

  const formData = new FormData(composeForm);
  const customerName = formData.get("customerName").trim();
  const email = {
    customerName,
    sender: customerName,
    senderEmail: formData.get("senderEmail").trim(),
    subject: formData.get("subject").trim(),
    body: formData.get("body").trim()
  };
  if (!email.customerName || !email.senderEmail || !email.subject || !email.body) {
    showComposeFeedback("Please complete all four fields before submitting.", true);
    return;
  }

  submitEmailButton.disabled = true;
  submitEmailButton.textContent = "Processing…";
  showComposeFeedback("Classifying the email and saving it to the support database…");
  try {
    const result = await window.TriageApi.submitEmail(email);
    searchEmail.value = "";
    categoryFilter.value = "All";
    urgencyFilter.value = "All";
    const refreshed = await loadInbox();
    if (!refreshed) {
      showComposeFeedback("The email was saved, but the inbox could not refresh. Reopen this page to view it.", true);
      return;
    }

    const status = result.duplicate
      ? result.duplicateType === "semantic"
        ? "Semantically similar duplicate saved to the existing conversation"
        : "Exact duplicate saved to the existing conversation"
      : result.created
        ? "New ticket created"
        : "Follow-up attached to the matching conversation";
    showComposeFeedback(
      `${status}: ${result.ticket.publicId} · ${result.classification.supportType} ` +
      `(${result.classification.category}) · ` +
      `${result.classification.urgency} priority · ${result.classification.sentiment} sentiment.`
    );
    composeForm.reset();
    await viewEmail(result.email.id);
  } catch (error) {
    showComposeFeedback(`Email was not saved: ${error.message}`, true);
  } finally {
    submitEmailButton.disabled = false;
    submitEmailButton.textContent = "Submit Email";
  }
}

inboxList.addEventListener("click", (event) => {
  const button = event.target.closest("[data-email-id]");
  if (button) viewEmail(button.dataset.emailId);
});
document.getElementById("openComposeButton").addEventListener("click", openCompose);
document.getElementById("closeComposeButton").addEventListener("click", closeCompose);
composeForm.addEventListener("submit", submitComposedEmail);
searchEmail.addEventListener("input", renderInbox);
categoryFilter.addEventListener("change", renderInbox);
urgencyFilter.addEventListener("change", renderInbox);
window.addEventListener("focus", loadInbox);

loadInbox();
