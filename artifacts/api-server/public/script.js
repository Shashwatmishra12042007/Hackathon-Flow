// ============================================================
// script.js — All the frontend logic for StudySync.
//
// This file does three things:
//   1. Handle login (send credentials to /api/login)
//   2. Start a Jitsi video call (using the Jitsi External API)
//   3. Fetch an AI question from /api/generate-question
// ============================================================

// -------------------------------------------------------
// GRAB ELEMENTS FROM THE DOM
// We cache references here so we're not hunting through
// the DOM every time we need to update something.
// -------------------------------------------------------

// Login UI
const loginOverlay  = document.getElementById("login-overlay");
const loginForm     = document.getElementById("login-form");
const usernameInput = document.getElementById("username");
const passwordInput = document.getElementById("password");
const loginBtn      = document.getElementById("login-btn");
const loginError    = document.getElementById("login-error");

// Main app container (hidden until login)
const appContainer  = document.getElementById("app");

// Left-panel: subject input and study-partner button
const subjectInput    = document.getElementById("subject-input");
const findPartnerBtn  = document.getElementById("find-partner-btn");
const jitsiContainer  = document.getElementById("jitsi-container");
const jitsiPlaceholder = document.getElementById("jitsi-placeholder");

// Right-panel: AI tutor elements
const loadingSpinner  = document.getElementById("loading-spinner");
const emptyState      = document.getElementById("empty-state");
const questionText    = document.getElementById("question-text");
const optionsList     = document.getElementById("options-list");
const answerReveal    = document.getElementById("answer-reveal");
const aiErrorArea     = document.getElementById("ai-error-area");
const aiError         = document.getElementById("ai-error");
const retryBtn        = document.getElementById("retry-btn");

// Track the last subject so the retry button can re-fetch for the same subject.
let lastSubject = "";

// We'll store the Jitsi API instance here so we can
// destroy and recreate the call if the user changes subject.
let jitsiApi = null;

// ============================================================
// PART 1: LOGIN
// ============================================================

// Listen for the login form being submitted.
// This fires when the user clicks "Sign In" OR presses Enter.
loginForm.addEventListener("submit", async (event) => {
  // Prevent the default browser behaviour (page reload).
  event.preventDefault();

  // Read what the user typed.
  const username = usernameInput.value.trim();
  const password = passwordInput.value.trim();

  // Show some feedback while we wait for the server.
  loginBtn.disabled = true;
  loginBtn.textContent = "Signing in…";
  loginError.textContent = "";

  try {
    // Send the credentials to our backend as JSON.
    // fetch() is the browser's built-in HTTP client.
    const response = await fetch("/api/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, password }),
    });

    // Parse the JSON the server sent back.
    const data = await response.json();

    if (data.success) {
      // ✅ Login worked — hide the overlay and show the app.
      loginOverlay.style.display = "none";
      appContainer.style.display = "block";
    } else {
      // ❌ Wrong credentials — show the error message.
      loginError.textContent = data.message || "Login failed. Try again.";
      loginBtn.disabled = false;
      loginBtn.textContent = "Sign In";
    }
  } catch (err) {
    // Network error or server is down.
    loginError.textContent = "Could not reach the server. Please try again.";
    loginBtn.disabled = false;
    loginBtn.textContent = "Sign In";
  }
});

// ============================================================
// PART 2: FIND STUDY PARTNER (Jitsi + AI Question)
// ============================================================

// When the user clicks "Find Partner" we:
//   a) Embed a Jitsi video call using the subject as the room name
//   b) Ask Gemini for a question about that subject
findPartnerBtn.addEventListener("click", async () => {
  const subject = subjectInput.value.trim();

  // Don't do anything if the input is empty.
  if (!subject) {
    subjectInput.style.borderColor = "#ef4444";   // Flash red border
    subjectInput.focus();
    setTimeout(() => { subjectInput.style.borderColor = ""; }, 1500);
    return;
  }

  // Disable the button while work is in progress.
  findPartnerBtn.disabled = true;
  findPartnerBtn.textContent = "Loading…";

  // Run both the Jitsi setup and the AI fetch at the same time
  // (they don't depend on each other, so parallelism speeds things up).
  await Promise.all([
    startJitsiCall(subject),
    fetchAIQuestion(subject),
  ]);

  // Re-enable the button so the user can switch subjects.
  findPartnerBtn.disabled = false;
  findPartnerBtn.textContent = "Find Partner";
});

// -------------------------------------------------------
// startJitsiCall(subject)
//
// Uses the Jitsi External API (loaded from the CDN script
// in index.html) to embed a live video call room inside
// the #jitsi-container div.
//
// The room name is derived from the subject so two students
// studying the same topic automatically land in the same room.
// -------------------------------------------------------
function startJitsiCall(subject) {
  // If there's already a call running, end it before starting a new one.
  if (jitsiApi) {
    jitsiApi.dispose();
    jitsiApi = null;
  }

  // Turn the subject into a safe room name:
  // "Quantum Physics" → "StudySync-Quantum-Physics"
  // Spaces become dashes, special characters are stripped.
  const roomName = "StudySync-" + subject.replace(/[^a-zA-Z0-9]/g, "-");

  // Hide the placeholder text now that we're adding the call.
  if (jitsiPlaceholder) {
    jitsiPlaceholder.style.display = "none";
  }

  // JitsiMeetExternalAPI is provided by the script we loaded in <head>.
  // It creates a full video call iframe inside our container element.
  jitsiApi = new JitsiMeetExternalAPI("meet.jit.si", {
    roomName: roomName,           // Unique room per subject
    parentNode: jitsiContainer,   // The div to inject the iframe into
    width: "100%",
    height: "100%",
    configOverwrite: {
      startWithAudioMuted: true,    // Polite default: mic off on join
      startWithVideoMuted: false,
      // Disable the "waiting for moderator" / pre-join lobby screen.
      // Without this, participants see "No moderators have yet arrived"
      // and are blocked from entering the room.
      prejoinPageEnabled: false,
      // Turn off the lobby entirely so anyone with the room name
      // can join immediately without needing approval.
      lobby: {
        autoKnock: false,
        enableChat: false,
      },
    },
    interfaceConfigOverwrite: {
      SHOW_JITSI_WATERMARK: false,
      SHOW_WATERMARK_FOR_GUESTS: false,
      TOOLBAR_BUTTONS: [
        "microphone", "camera", "chat", "hangup",
      ],
    },
  });

  // Return a resolved promise (the API is synchronous, no async needed).
  return Promise.resolve();
}

// -------------------------------------------------------
// fetchAIQuestion(subject)
//
// Calls our backend route POST /api/generate-question.
// The server securely forwards the request to Gemini using
// the GEMINI_API_KEY that lives only on the server.
//
// We then display the returned question and options in
// the right-hand AI Tutor panel.
// -------------------------------------------------------
async function fetchAIQuestion(subject) {
  // Remember this subject so the retry button can call this function again.
  lastSubject = subject;

  // Reset the UI to a clean state before the new question arrives.
  emptyState.style.display    = "none";
  questionText.textContent    = "";
  optionsList.innerHTML       = "";
  answerReveal.style.display  = "none";
  answerReveal.textContent    = "";
  aiErrorArea.style.display   = "none";
  aiError.textContent         = "";
  loadingSpinner.style.display = "block";  // Show spinner

  try {
    // POST the subject to our Express backend.
    const response = await fetch("/api/generate-question", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ subject }),
    });

    // Hide the spinner once we have a response.
    loadingSpinner.style.display = "none";

    if (!response.ok) {
      // Read the error message from the server so we can show it to the user.
      const errData = await response.json().catch(() => ({}));
      throw new Error(errData.error || `Server returned ${response.status}`);
    }

    // The server returns JSON shaped like:
    // { question: "...", options: ["A)...", "B)...", "C)...", "D)..."], answer: "A)..." }
    const data = await response.json();

    // Show the question text.
    questionText.textContent = data.question;

    // Store the correct answer so we can compare when the user clicks.
    const correctAnswer = data.answer;

    // Build a button for each answer option.
    data.options.forEach((option) => {
      const btn = document.createElement("button");
      btn.className   = "option-btn";
      btn.textContent = option;

      // When the user clicks an option, reveal whether it's right or wrong.
      btn.addEventListener("click", () => {
        // Disable all buttons — no going back once you've clicked.
        document.querySelectorAll(".option-btn").forEach((b) => {
          b.disabled = true;
        });

        if (option === correctAnswer) {
          // ✅ Correct answer
          btn.classList.add("correct");
          answerReveal.textContent = "✓ That's correct!";
        } else {
          // ❌ Wrong answer — highlight theirs red, show the right one
          btn.classList.add("wrong");
          document.querySelectorAll(".option-btn").forEach((b) => {
            if (b.textContent === correctAnswer) {
              b.classList.add("correct");
            }
          });
          answerReveal.textContent = `✗ The correct answer is: ${correctAnswer}`;
        }

        // Show the answer reveal message.
        answerReveal.style.display = "block";
      });

      optionsList.appendChild(btn);
    });

  } catch (err) {
    // Something went wrong — show a friendly error with a retry button.
    loadingSpinner.style.display = "none";
    // Show the real error message from the server (e.g. quota exceeded message).
    aiError.textContent = err.message || "Failed to load an AI question. Please try again.";
    aiErrorArea.style.display = "flex";   // Show the error + retry button
    console.error("AI question error:", err);
  }
}

// -------------------------------------------------------
// RETRY BUTTON
// When the AI fails, this button lets the user try again
// without having to click "Find Partner" all over again.
// -------------------------------------------------------
retryBtn.addEventListener("click", () => {
  if (lastSubject) {
    fetchAIQuestion(lastSubject);
  }
});
