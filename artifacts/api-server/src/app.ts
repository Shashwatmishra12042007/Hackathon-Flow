// ============================================================
// app.ts — Sets up the Express application.
//
// Express is a Node.js framework that makes it easy to:
//   1. Serve static files (HTML, CSS, JS)
//   2. Define API routes that the frontend can call
//   3. Parse incoming JSON from the browser
// ============================================================

import express, { type Express } from "express";
import cors from "cors";
import path from "path";
import { fileURLToPath } from "url";
import pinoHttp from "pino-http";
import router from "./routes";
import { logger } from "./lib/logger";

// In ESM (modern JavaScript modules), __dirname is not available by default.
// This is the standard way to recreate it.
// __filename = the full path to this file
// __dirname  = the folder this file lives in
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Create the Express application instance.
const app: Express = express();

// -------------------------------------------------------
// MIDDLEWARE — code that runs on EVERY incoming request
// before it reaches a route handler.
// -------------------------------------------------------

// Structured logging: logs every request & response automatically.
app.use(
  pinoHttp({
    logger,
    serializers: {
      req(req) {
        return {
          id: req.id,
          method: req.method,
          url: req.url?.split("?")[0],
        };
      },
      res(res) {
        return {
          statusCode: res.statusCode,
        };
      },
    },
  }),
);

// CORS: allows our frontend (running on a different port/origin in dev)
// to make requests to this server without being blocked by the browser.
app.use(cors());

// JSON parsing: makes req.body available when the frontend sends JSON.
app.use(express.json());

// URL-encoded form parsing: handles traditional HTML form submissions.
app.use(express.urlencoded({ extended: true }));

// -------------------------------------------------------
// STATIC FILES — serve the frontend (HTML, CSS, JS)
// -------------------------------------------------------
// The "public" folder lives next to this compiled file.
// After the build, the structure is:
//   dist/index.mjs     ← compiled server code (this file)
//   ../public/         ← our HTML, CSS, JS files
//
// express.static() tells Express to serve those files
// automatically whenever a browser requests them.
app.use(express.static(path.resolve(__dirname, "../public")));

// -------------------------------------------------------
// API ROUTES — all backend endpoints start with /api
// -------------------------------------------------------
// The actual route definitions live in src/routes/index.ts.
// We mount them all under the /api prefix here.
app.use("/api", router);

export default app;
