// ============================================================
// hackathon.ts — All API routes for the StudySync prototype:
//   POST /api/login            → simulated authentication
//   POST /api/generate-question → one AI multiple-choice question
//   POST /api/study-material   → notes, flashcards, quiz, or video ideas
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
    //    "gemini-2.0-flash-lite" is fast, lightweight, and available on
    //    the free tier of this API key. No special API version needed —
    //    it works with the default v1beta endpoint.
    const model = genAI.getGenerativeModel({ model: "gemini-2.0-flash-lite" });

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
    // Something went wrong (network issue, quota exceeded, bad JSON from AI, etc.).
    req.log.error({ err }, "Gemini API error");

    // Give the user a specific message if it's a quota / rate-limit issue.
    const message = (err as Error).message || "";
    if (message.includes("429") || message.includes("quota") || message.includes("Too Many Requests")) {
      res.status(429).json({ error: "AI quota exceeded — the free daily limit has been reached. Please wait a few minutes and try again." });
    } else {
      res.status(500).json({ error: "Failed to generate question from AI. Please try again." });
    }
  }
});

// -------------------------------------------------------
// ROUTE 3: POST /api/study-material
// -------------------------------------------------------
// A single endpoint that powers four different study tools.
// The "type" field in the request body controls what Gemini
// generates: notes, flashcards, a quiz, or video ideas.
// -------------------------------------------------------
hackathonRouter.post("/study-material", async (req, res) => {
  const { subject, type } = req.body as {
    subject: string;
    type: "notes" | "flashcards" | "quiz" | "videos";
  };

  if (!subject || !type) {
    res.status(400).json({ error: "Please provide both subject and type." });
    return;
  }

  const apiKey = process.env["GEMINI_API_KEY"];
  if (!apiKey) {
    res.status(500).json({ error: "Server is missing the GEMINI_API_KEY." });
    return;
  }

  // Build a different prompt depending on what kind of content is requested.
  // Each prompt instructs Gemini to return clean JSON in a specific shape.
  const prompts: Record<string, string> = {
    notes: `
      Generate 8 concise study notes (bullet points) about: "${subject}".
      Return ONLY valid JSON — no extra text:
      { "notes": ["note 1", "note 2", "note 3", "note 4", "note 5", "note 6", "note 7", "note 8"] }
    `,
    flashcards: `
      Create 6 flashcards to help a student learn: "${subject}".
      Each card has a question on the front and a short answer on the back.
      Return ONLY valid JSON — no extra text:
      { "cards": [{"front": "Question?", "back": "Answer"}, ...] }
    `,
    quiz: `
      Create a 5-question multiple-choice quiz about: "${subject}".
      Each question must have exactly 4 options labeled A), B), C), D).
      Return ONLY valid JSON — no extra text:
      {
        "questions": [
          {
            "question": "Question text?",
            "options": ["A) ...", "B) ...", "C) ...", "D) ..."],
            "answer": "A) ..."
          }
        ]
      }
    `,
    videos: `
      Suggest 4 specific YouTube video topics that would help a student learn: "${subject}".
      Make each title specific and searchable (like actual YouTube video titles).
      Return ONLY valid JSON — no extra text:
      { "videos": [{"title": "Video title here", "searchQuery": "youtube search terms here"}, ...] }
    `,
  };

  const prompt = prompts[type];
  if (!prompt) {
    res.status(400).json({ error: `Unknown type: ${type}` });
    return;
  }

  try {
    const genAI = new GoogleGenerativeAI(apiKey);
    const model = genAI.getGenerativeModel({ model: "gemini-2.0-flash-lite" });
    const result = await model.generateContent(prompt);
    const rawText = result.response.text().trim();

    // Strip any markdown code fences Gemini might wrap around the JSON.
    const cleaned = rawText.replace(/^```json\s*/i, "").replace(/```\s*$/, "");
    const data = JSON.parse(cleaned);

    res.json(data);
  } catch (err) {
    req.log.error({ err }, "Gemini study-material error");
    const message = (err as Error).message || "";
    if (message.includes("429") || message.includes("quota") || message.includes("Too Many Requests")) {
      res.status(429).json({ error: "AI quota exceeded — please wait a few minutes and try again." });
    } else {
      res.status(500).json({ error: "Failed to generate study material. Please try again." });
    }
  }
});

export default hackathonRouter;
