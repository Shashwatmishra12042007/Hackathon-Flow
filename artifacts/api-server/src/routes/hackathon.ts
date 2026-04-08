// ============================================================
// hackathon.ts — The two main API routes for our prototype:
//   POST /api/login           → simulated authentication
//   POST /api/generate-question → AI-powered question via Gemini
// ============================================================

import { Router } from "express";
import { GoogleGenerativeAI } from "@google/generative-ai";

// Create a router. Think of this as a mini-app that handles
// a specific set of routes, then gets attached to the main app.
const hackathonRouter = Router();

// -------------------------------------------------------
// ROUTE 1: POST /api/login
// -------------------------------------------------------
// This simulates a login check for our prototype.
// In a real app you'd hash passwords and hit a database.
// For the hackathon demo we just check hardcoded values.
// -------------------------------------------------------
hackathonRouter.post("/login", (req, res) => {
  // Pull the username and password out of the request body.
  // The frontend sends JSON like: { "username": "...", "password": "..." }
  const { username, password } = req.body as {
    username: string;
    password: string;
  };

  // Our hardcoded "database" of one valid user.
  const VALID_USERNAME = "student";
  const VALID_PASSWORD = "hackathon";

  // Check if the credentials match.
  if (username === VALID_USERNAME && password === VALID_PASSWORD) {
    // Success! Tell the frontend login worked.
    res.json({ success: true, message: "Login successful" });
  } else {
    // Wrong credentials — send a 401 Unauthorized response.
    res
      .status(401)
      .json({ success: false, message: "Invalid username or password" });
  }
});

// -------------------------------------------------------
// ROUTE 2: POST /api/generate-question
// -------------------------------------------------------
// This route talks to Google Gemini AI and asks it to
// create one multiple-choice question about any subject
// the user typed in.
//
// The API key lives in process.env.GEMINI_API_KEY so it
// is NEVER exposed to the browser — the server is the
// only one that knows it.
// -------------------------------------------------------
hackathonRouter.post("/generate-question", async (req, res) => {
  // The subject the student typed in (e.g. "photosynthesis").
  const { subject } = req.body as { subject: string };

  // Basic validation — make sure a subject was actually sent.
  if (!subject || subject.trim() === "") {
    res.status(400).json({ error: "Please provide a subject." });
    return;
  }

  // Read the API key from the environment (set in Replit Secrets).
  // Never hard-code API keys in source files!
  const apiKey = process.env["GEMINI_API_KEY"];
  if (!apiKey) {
    res.status(500).json({ error: "Server is missing the GEMINI_API_KEY." });
    return;
  }

  try {
    // 1. Create the Gemini client using our secret key.
    const genAI = new GoogleGenerativeAI(apiKey);

    // 2. Pick the model we want to use.
    //    "gemini-1.5-flash" is fast and free-tier friendly.
    const model = genAI.getGenerativeModel({ model: "gemini-1.5-flash" });

    // 3. Build the prompt. We tell Gemini exactly what format we want
    //    so we can parse it reliably on the frontend.
    const prompt = `
      Create one multiple-choice question about the topic: "${subject}".
      
      Respond ONLY with valid JSON in this exact shape, no extra text:
      {
        "question": "The question text here?",
        "options": ["A) ...", "B) ...", "C) ...", "D) ..."],
        "answer": "A) ..."
      }
    `;

    // 4. Send the prompt to Gemini and wait for the reply.
    const result = await model.generateContent(prompt);
    const rawText = result.response.text().trim();

    // 5. Gemini sometimes wraps JSON in markdown code fences (```json ... ```).
    //    Strip those out so we can parse cleanly.
    const cleaned = rawText.replace(/^```json\s*/i, "").replace(/```\s*$/, "");

    // 6. Parse the JSON Gemini returned.
    const questionData = JSON.parse(cleaned) as {
      question: string;
      options: string[];
      answer: string;
    };

    // 7. Send the structured question back to the frontend.
    res.json(questionData);
  } catch (err) {
    // Something went wrong (network issue, bad JSON from AI, etc.).
    req.log.error({ err }, "Gemini API error");
    res.status(500).json({ error: "Failed to generate question from AI." });
  }
});

export default hackathonRouter;
