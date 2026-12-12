"use strict";

(function () {
  async function request(path, options = {}) {
    const response = await fetch(`/api${path}`, options);
    const contentType = response.headers.get("content-type") || "";
    const payload = contentType.includes("application/json")
      ? await response.json()
      : null;

    if (!response.ok) {
      throw new Error(payload?.error || `Request failed (${response.status}).`);
    }

    return payload;
  }

  function jsonRequest(method, body) {
    return {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body)
    };
  }

  window.TriageApi = Object.freeze({
    health: () => request("/health"),
    dashboard: () => request("/dashboard/stats"),
    emails: () => request("/emails"),
    email: (id) => request(`/emails/${encodeURIComponent(id)}`),
    submitEmail: (email) => request("/emails", jsonRequest("POST", email)),
    loadSamples: () => request("/emails/samples", jsonRequest("POST", {})),
    importFile(file) {
      const data = new FormData();
      data.append("file", file);
      return request("/emails/import", { method: "POST", body: data });
    },
    tickets: (filters = {}) => {
      const query = new URLSearchParams(filters).toString();
      return request(`/tickets${query ? `?${query}` : ""}`);
    },
    agents: () => request("/tickets/agents"),
    ticket: (id) => request(`/tickets/${encodeURIComponent(id)}`),
    ticketEmails: (id) => request(`/tickets/${encodeURIComponent(id)}/emails`),
    updateStatus: (id, status, resolutionNote = "") =>
      request(`/tickets/${encodeURIComponent(id)}/status`, jsonRequest("PATCH", { status, resolutionNote })),
    assignTicket: (id, assignedAgent) =>
      request(`/tickets/${encodeURIComponent(id)}/assignment`, jsonRequest("PATCH", { assignedAgent })),
    addInternalNote: (id, note, author) =>
      request(`/tickets/${encodeURIComponent(id)}/notes`, jsonRequest("POST", { note, author })),
    updatePriority: (id, priority) =>
      request(`/tickets/${encodeURIComponent(id)}/priority`, jsonRequest("PATCH", { priority })),
    updateStage: (id, stage, resolutionNote = "") =>
      request(`/tickets/${encodeURIComponent(id)}/stage`, jsonRequest("PATCH", { stage, resolutionNote })),
    resolveTicket: (id) =>
      request(`/tickets/${encodeURIComponent(id)}/resolve`, jsonRequest("POST", {})),
    resolveTicketWithNote: (id, resolutionNote) =>
      request(`/tickets/${encodeURIComponent(id)}/resolve`, jsonRequest("POST", { resolutionNote })),
    slaRules: () => request("/sla"),
    analytics: () => request("/dashboard/analytics"),
    demoStatus: () => request("/demo"),
    seedDemo: () => request("/demo/seed", jsonRequest("POST", {})),
    removeDemo: () => request("/demo", { method: "DELETE" }),
    recommendations: (id) => request(`/tickets/${encodeURIComponent(id)}/recommendations`),
    replySuggestion: (id) =>
      request(`/tickets/${encodeURIComponent(id)}/reply-suggestion`, jsonRequest("POST", {}))
  });
})();
