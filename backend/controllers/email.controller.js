"use strict";

const { parse } = require("csv-parse/sync");
const classifier = require("../../frontend/js/email-classifier");
const {
  createIngestEmail,
  importEmails,
  loadSamples,
  listEmails,
  getEmailById
} = require("../services/email.service");
const { HttpError } = require("../utils/errors");

function createEmailController(db) {
  const ingest = createIngestEmail(db);
  return {
    create(request, response) {
      const result = ingest(request.body);
      response.status(result.created ? 201 : 200).json(result);
    },
    list(request, response) {
      response.json({ emails: listEmails(db) });
    },
    get(request, response) {
      const email = getEmailById(db, request.params.id);
      if (!email) throw new HttpError(404, "Email not found.");
      response.json({ email });
    },
    import(request, response) {
      let emails;
      if (request.file) {
        const content = request.file.buffer.toString("utf8");
        if (/\.json$/i.test(request.file.originalname)) {
          let parsed;
          try {
            parsed = JSON.parse(content);
          } catch {
            throw new HttpError(400, "Uploaded JSON is not valid.");
          }
          emails = Array.isArray(parsed) ? parsed : parsed?.emails;
        } else if (/\.csv$/i.test(request.file.originalname)) {
          try {
            emails = parse(content, {
              columns: (headers) => headers.map((header) => header.trim().toLowerCase()),
              skip_empty_lines: true,
              bom: true,
              trim: true,
              relax_column_count: false
            });
          } catch (error) {
            throw new HttpError(400, `Uploaded CSV is invalid: ${error.message}`);
          }
        } else {
          throw new HttpError(400, "Upload a .csv or .json file.");
        }
      } else {
        emails = request.body?.emails;
      }

      const results = importEmails(db, emails);
      response.status(201).json({
        imported: results.length,
        createdTickets: results.filter((result) => result.created).length,
        mergedEmails: results.filter((result) => !result.created).length,
        results
      });
    },
    samples(request, response) {
      const results = loadSamples(db, classifier.SAMPLE_EMAILS);
      response.status(201).json({
        loaded: results.length,
        skippedExisting: classifier.SAMPLE_EMAILS.length - results.length,
        results
      });
    }
  };
}

module.exports = { createEmailController };
