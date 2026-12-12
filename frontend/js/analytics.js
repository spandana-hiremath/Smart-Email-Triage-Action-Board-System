"use strict";

const messageElement = document.getElementById("analyticsMessage");

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[char]);
}

function renderMetrics(elementId, rows) {
  const element = document.getElementById(elementId);
  const maximum = Math.max(1, ...rows.map((row) => row.count));
  element.innerHTML = rows.length ? rows.map((row) => `
    <div class="metric-row">
      <span>${escapeHTML(row.name)}</span>
      <div class="metric-bar"><span style="width:${Math.max(3, row.count / maximum * 100)}%"></span></div>
      <strong>${escapeHTML(row.count)}</strong>
    </div>
  `).join("") : '<p class="muted">No stored records yet.</p>';
}

async function loadAnalytics() {
  try {
    const [{ analytics }, { stats }, { demo: sample }] = await Promise.all([
      window.TriageApi.analytics(),
      window.TriageApi.dashboard(),
      window.TriageApi.demoStatus()
    ]);
    const sampleNotice = document.getElementById("analyticsSampleNotice");
    sampleNotice.hidden = !sample.active;
    sampleNotice.textContent = sample.active
      ? `Includes ${sample.emailCount} clearly tagged fictional sample emails and ${sample.ticketCount} sample tickets.`
      : "";
    document.getElementById("analyticsEmails").textContent = stats.totalEmails;
    document.getElementById("frustratedCustomers").textContent = analytics.frustratedCustomers;
    document.getElementById("slaApproaching").textContent = analytics.sla.approaching || 0;
    document.getElementById("slaOverdue").textContent = analytics.sla.overdue || 0;
    document.getElementById("slaEscalated").textContent = analytics.sla.escalated || 0;
    renderMetrics("categoryAnalytics", analytics.categoryDistribution);
    renderMetrics("sentimentAnalytics", analytics.sentimentDistribution);
    renderMetrics("volumeAnalytics", analytics.dailyVolume.map((row) => ({
      name: new Date(`${row.date}T00:00:00`).toLocaleDateString(),
      count: row.count
    })));
  } catch (error) {
    messageElement.textContent = `Could not load analytics: ${error.message}`;
    messageElement.classList.add("error");
  }
}

loadAnalytics();
