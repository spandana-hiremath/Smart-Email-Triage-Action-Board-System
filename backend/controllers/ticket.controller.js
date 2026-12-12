"use strict";

const tickets = require("../services/ticket.service");
const { listTicketEmails } = require("../services/email.service");
const { getTicketInsights, createReplySuggestion } = require("../services/insights.service");

function createTicketController(db) {
  return {
    list(request, response) {
      response.json({ tickets: tickets.listTickets(db, request.query) });
    },
    agents(request, response) {
      response.json({ agents: tickets.getAgents(db) });
    },
    create(request, response) {
      response.status(201).json({ ticket: tickets.createTicket(db, request.body) });
    },
    get(request, response) {
      response.json({ ticket: tickets.getTicket(db, request.params.id) });
    },
    emails(request, response) {
      response.json({ emails: listTicketEmails(db, request.params.id) });
    },
    recommendations(request, response) {
      response.json({
        recommendations: getTicketInsights(db, request.params.id).recommendations
      });
    },
    replySuggestion(request, response) {
      const ticket = tickets.getTicket(db, request.params.id);
      response.json(createReplySuggestion(ticket));
    },
    status(request, response) {
      response.json({
        ticket: tickets.updateStatus(
          db, request.params.id, request.body?.status, request.body?.actor,
          request.body?.resolutionNote
        )
      });
    },
    assignment(request, response) {
      response.json({
        ticket: tickets.assignTicket(
          db, request.params.id, request.body?.assignedAgent, request.body?.actor
        )
      });
    },
    note(request, response) {
      response.status(201).json({
        ticket: tickets.addInternalNote(
          db, request.params.id, request.body?.note, request.body?.author
        )
      });
    },
    priority(request, response) {
      response.json({
        ticket: tickets.updatePriority(db, request.params.id, request.body?.priority, request.body?.actor)
      });
    },
    stage(request, response) {
      response.json({
        ticket: tickets.updateStage(
          db, request.params.id, request.body?.stage, request.body?.actor,
          request.body?.resolutionNote
        )
      });
    },
    resolve(request, response) {
      response.json({
        ticket: tickets.resolveTicket(
          db, request.params.id, request.body?.actor, request.body?.resolutionNote
        )
      });
    }
  };
}

module.exports = { createTicketController };
