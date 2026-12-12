"use strict";

const { HttpError } = require("../utils/errors");

function errorHandler(error, request, response, next) {
  if (response.headersSent) return next(error);

  if (error instanceof HttpError) {
    return response.status(error.status).json({
      error: error.message,
      ...(error.details ? { details: error.details } : {})
    });
  }

  if (error.type === "entity.parse.failed") {
    return response.status(400).json({ error: "Request body contains invalid JSON." });
  }
  if (error.code === "LIMIT_FILE_SIZE") {
    return response.status(413).json({ error: "Upload must be no larger than 3 MB." });
  }
  if (error.code === "SQLITE_CONSTRAINT_UNIQUE") {
    return response.status(409).json({ error: "A conflicting record already exists." });
  }

  console.error(error);
  return response.status(500).json({ error: "An unexpected server error occurred." });
}

module.exports = { errorHandler };
