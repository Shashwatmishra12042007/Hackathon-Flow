// ============================================================
// script.js — StudySync frontend logic
//
// Handles:
//   1. Login form
//   2. Jitsi video call (matched by subject)
//   3. Tab switching (Notes / Flashcards / Videos / Challenge)
//   4. AI content loading for each tab via fetch to /api/...
//   5. Study timer — counts 10 minutes then unlocks the challenge
//   6. Interactive flashcards (flip on click, prev/next)
//   7. Challenge quiz with scoring
// ============================================================


// ── DOM REFERENCES ────────────────────────────────────────────

const loginOverlay   = document.getElementById("login-overlay");
const loginForm      = document.getElementById("login-form");
const usernameInput  = document.getElementById("username");
const passwordInput  = document.getElementById("password");
const loginBtn       = document.getElementById("login-btn");
const loginError     = document.getElementById("login-error");
const appContainer   = document.getElementById("app");

const subjectInput   = document.getElementById("subject-input");
const findPartnerBtn = document.getElementById("find-partner-btn");
const jitsiContainer = document.getElementById("jitsi-container");
const jitsiPlaceholder = document.getElementById("jitsi-placeholder");

const studyTimerEl   = document.getElementById("study-timer");
const timerTextEl    = document.getElementById("timer-text");

const challengeTabBtn = document.getElementById("challenge-tab-btn");
const timeRemainingEl = document.getElementById("time-remaining");
const unlockFillEl    = document.getElementById("unlock-fill");
const challengeLocked = document.getElementById("challenge-locked");
const challengeUnlockedEmpty = document.getElementById("challenge-unlocked-empty");
const quizContainer  = document.getElementById("quiz-container");

// ── STATE ─────────────────────────────────────────────────────

let jitsiApi        = null;   // The active Jitsi call instance
let currentSubject  = "";     // Subject the user is currently studying

// Timer state
let timerInterval   = null;   // setInterval reference
let secondsStudied  = 0;      // How many seconds the user has studied
const UNLOCK_AFTER  = 10 * 60; // 10 minutes in seconds

// Flashcard state
let flashcards      = [];     // Array of {front, back} objects
let cardIndex       = 0;      // Which card is currently showing
let cardFlipped     = false;  // Is the current card showing the back?

// Quiz state
let quizQuestions   = [];     // Array of {question, options, answer}
let quizIndex       = 0;      // Current question number
let quizScore       = 0;      // Correct answers so far
let quizAnswered    = false;  // Has the user answered the current question?


// ── PART 1: LOGIN ──────────────────────────────────────────────

loginForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  loginBtn.disabled = true;
  loginBtn.textContent = "Signing in…";
  loginError.textContent = "";

  const username = usernameInput.value.trim();
  const password = passwordInput.value.trim();

  try {
    const res  = await fetch("/api/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, password }),
    });
    const data = await res.json();

    if (data.success) {
      loginOverlay.style.display = "none";
      appContainer.style.display = "block";
    } else {
      loginError.textContent = data.message || "Login failed.";
      loginBtn.disabled = false;
      loginBtn.textContent = "Sign In";
    }
  } catch {
    loginError.textContent = "Could not reach the server.";
    loginBtn.disabled = false;
    loginBtn.textContent = "Sign In";
  }
});


// ── PART 2: TAB SWITCHING ──────────────────────────────────────

// Grab all tab buttons and panes so we can switch between them.
const tabBtns  = document.querySelectorAll(".tab-btn");
const tabPanes = document.querySelectorAll(".tab-pane");

tabBtns.forEach((btn) => {
  btn.addEventListener("click", () => {
    const target = btn.dataset.tab;

    // Don't do anything if the challenge tab is still locked.
    if (target === "challenge" && btn.classList.contains("locked")) return;

    // Deactivate all tabs and panes, then activate the clicked one.
    tabBtns.forEach(b => b.classList.remove("active"));
    tabPanes.forEach(p => p.classList.remove("active"));

    btn.classList.add("active");
    document.getElementById(`pane-${target}`).classList.add("active");
  });
});


// ── PART 3: STUDY TIMER ────────────────────────────────────────

// Starts or resets the timer when a new session begins.
function startTimer() {
  // Only one timer at a time.
  if (timerInterval) clearInterval(timerInterval);
  secondsStudied = 0;
  studyTimerEl.style.display = "flex";
  studyTimerEl.className = "running";

  timerInterval = setInterval(() => {
    secondsStudied++;
    updateTimerDisplay();

    // Unlock the challenge after 10 minutes of studying.
    if (secondsStudied >= UNLOCK_AFTER) {
      clearInterval(timerInterval);
      studyTimerEl.className = "done";
      unlockChallenge();
    }
  }, 1000);
}

// Formats seconds into MM:SS string (e.g. 125 → "2:05").
function formatTime(s) {
  const m = Math.floor(s / 60);
  const sec = s % 60;
  return `${m}:${sec.toString().padStart(2, "0")}`;
}

// Updates the timer display in the header and in the challenge lock screen.
function updateTimerDisplay() {
  timerTextEl.textContent = formatTime(secondsStudied);

  // Update the countdown shown inside the locked challenge pane.
  const remaining = Math.max(0, UNLOCK_AFTER - secondsStudied);
  timeRemainingEl.textContent = formatTime(remaining);

  // Move the progress bar forward (0% → 100% over 10 minutes).
  const pct = Math.min(100, (secondsStudied / UNLOCK_AFTER) * 100);
  unlockFillEl.style.width = pct + "%";
}

// Called when the 10-minute timer is reached — unlocks the Challenge tab.
function unlockChallenge() {
  timerTextEl.textContent = "10:00 ✓";
  studyTimerEl.querySelector("span:last-child").textContent = "— Challenge Unlocked!";

  // Update the tab button to show "unlocked" state.
  challengeTabBtn.classList.remove("locked");
  challengeTabBtn.classList.add("unlocked");
  challengeTabBtn.textContent = "🏆 Challenge";

  // Show the quiz loading state inside the challenge pane, then load the quiz.
  challengeLocked.style.display = "none";
  challengeUnlockedEmpty.style.display = "flex";

  // Load the quiz questions from the AI.
  loadQuiz();
}


// ── PART 4: FIND PARTNER BUTTON ────────────────────────────────

// When clicked: starts Jitsi call + loads all study material + starts timer.
findPartnerBtn.addEventListener("click", async () => {
  const subject = subjectInput.value.trim();
  if (!subject) {
    subjectInput.style.borderColor = "#ef4444";
    subjectInput.focus();
    setTimeout(() => { subjectInput.style.borderColor = ""; }, 1500);
    return;
  }

  currentSubject = subject;
  findPartnerBtn.disabled = true;
  findPartnerBtn.textContent = "Loading…";

  // Start the study timer.
  startTimer();

  // Load everything in parallel — they don't depend on each other.
  await Promise.all([
    startJitsiCall(subject),
    loadNotes(subject),
    loadFlashcards(subject),
    loadVideos(subject),
  ]);

  findPartnerBtn.disabled = false;
  findPartnerBtn.textContent = "Find Partner";
});


// ── PART 5: JITSI VIDEO CALL ───────────────────────────────────

// Embeds a Jitsi video call room derived from the subject name.
// Two students typing the same subject land in the same room.
function startJitsiCall(subject) {
  // Dispose any existing call first.
  if (jitsiApi) { jitsiApi.dispose(); jitsiApi = null; }

  // Build a safe room name: "Photosynthesis" → "StudySync-Photosynthesis"
  const roomName = "StudySync-" + subject.replace(/[^a-zA-Z0-9]/g, "-");

  if (jitsiPlaceholder) jitsiPlaceholder.style.display = "none";

  // JitsiMeetExternalAPI comes from the CDN script loaded in <head>.
  jitsiApi = new JitsiMeetExternalAPI("meet.jit.si", {
    roomName,
    parentNode: jitsiContainer,
    width: "100%", height: "100%",
    configOverwrite: {
      startWithAudioMuted: true,
      startWithVideoMuted: false,
      // Skip the "waiting for moderator" lobby so anyone can join instantly.
      prejoinPageEnabled: false,
      lobby: { autoKnock: false, enableChat: false },
    },
    interfaceConfigOverwrite: {
      SHOW_JITSI_WATERMARK: false,
      TOOLBAR_BUTTONS: ["microphone", "camera", "chat", "hangup"],
    },
  });

  return Promise.resolve();
}


// ── PART 6: STUDY MATERIAL HELPERS ────────────────────────────

// Shared helper — calls /api/study-material with a given type.
// Returns the parsed JSON data, or throws an error.
async function fetchStudyMaterial(subject, type) {
  const res = await fetch("/api/study-material", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ subject, type }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || "Failed to load content.");
  }
  return res.json();
}

// Shows a loading spinner inside a pane.
function showLoading(pane) {
  pane.innerHTML = '<div class="empty-state"><div class="spinner"></div></div>';
}

// Shows an error message with a retry button inside a pane.
function showError(pane, message, onRetry) {
  pane.innerHTML = `
    <div class="empty-state">
      <div class="error-box">
        <p>${message}</p>
        <button class="retry-btn" id="retry-${pane.id}">Try Again</button>
      </div>
    </div>`;
  document.getElementById(`retry-${pane.id}`).addEventListener("click", onRetry);
}


// ── NOTES ─────────────────────────────────────────────────────

async function loadNotes(subject) {
  const pane = document.getElementById("pane-notes");
  showLoading(pane);

  try {
    const data = await fetchStudyMaterial(subject, "notes");

    // Render each note as a bullet-point style card.
    pane.innerHTML = data.notes.map(note => `
      <div class="note-item">${note}</div>
    `).join("");
  } catch (err) {
    showError(pane, err.message, () => loadNotes(currentSubject));
  }
}


// ── FLASHCARDS ────────────────────────────────────────────────

async function loadFlashcards(subject) {
  const pane = document.getElementById("pane-flashcards");
  showLoading(pane);

  try {
    const data = await fetchStudyMaterial(subject, "flashcards");
    flashcards = data.cards;
    cardIndex  = 0;
    cardFlipped = false;
    renderFlashcard();
  } catch (err) {
    showError(pane, err.message, () => loadFlashcards(currentSubject));
  }
}

// Renders the current flashcard into the flashcards pane.
function renderFlashcard() {
  const pane = document.getElementById("pane-flashcards");
  if (!flashcards.length) return;

  const card = flashcards[cardIndex];

  pane.innerHTML = `
    <div class="flashcard-wrap">
      <div class="flashcard" id="fc">
        <div class="flashcard-inner">
          <div class="card-face front">
            <span class="label">Question</span>
            <span class="content">${card.front}</span>
          </div>
          <div class="card-face back">
            <span class="label">Answer</span>
            <span class="content">${card.back}</span>
          </div>
        </div>
      </div>
      <p class="card-hint">Click the card to flip it</p>
      <div class="card-nav">
        <button id="prev-card" ${cardIndex === 0 ? "disabled" : ""}>← Prev</button>
        <span class="card-counter">${cardIndex + 1} / ${flashcards.length}</span>
        <button id="next-card" ${cardIndex === flashcards.length - 1 ? "disabled" : ""}>Next →</button>
      </div>
    </div>`;

  // Flip the card when clicked.
  document.getElementById("fc").addEventListener("click", () => {
    const fc = document.getElementById("fc");
    fc.classList.toggle("flipped");
  });

  // Navigate between cards.
  document.getElementById("prev-card").addEventListener("click", () => {
    if (cardIndex > 0) { cardIndex--; renderFlashcard(); }
  });
  document.getElementById("next-card").addEventListener("click", () => {
    if (cardIndex < flashcards.length - 1) { cardIndex++; renderFlashcard(); }
  });
}


// ── VIDEOS ────────────────────────────────────────────────────

async function loadVideos(subject) {
  const pane = document.getElementById("pane-videos");
  showLoading(pane);

  try {
    const data = await fetchStudyMaterial(subject, "videos");

    // Each video is a card linking to a YouTube search for that topic.
    pane.innerHTML = data.videos.map(v => {
      const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(v.searchQuery)}`;
      return `
        <div class="video-card">
          <div class="video-thumb">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor">
              <path d="M10 8l6 4-6 4V8z"/>
              <path fill-rule="evenodd" d="M20.95 4.44C20.32 3.8 19.48 3.4 18.57 3.28 16.88 3 12 3 12 3s-4.88 0-6.57.28c-.91.12-1.75.52-2.38 1.16C2.42 5.08 2.12 6 2 7.2 1.88 8.42 1.88 12 1.88 12s0 3.58.12 4.8c.12 1.2.42 2.12 1.05 2.76.63.64 1.47 1.04 2.38 1.16C7.12 21 12 21 12 21s4.88 0 6.57-.28c.91-.12 1.75-.52 2.38-1.16.63-.64.93-1.56 1.05-2.76.12-1.22.12-4.8.12-4.8s0-3.58-.12-4.8c-.12-1.2-.42-2.12-1.05-2.76z"/>
            </svg>
          </div>
          <div class="video-info">
            <p class="video-title">${v.title}</p>
          </div>
          <a class="watch-btn" href="${url}" target="_blank" rel="noopener">Watch ▶</a>
        </div>`;
    }).join("");
  } catch (err) {
    showError(pane, err.message, () => loadVideos(currentSubject));
  }
}


// ── QUIZ (CHALLENGE) ──────────────────────────────────────────

// Called automatically when the 10-minute timer fires.
async function loadQuiz() {
  try {
    const data = await fetchStudyMaterial(currentSubject, "quiz");
    quizQuestions = data.questions;
    quizIndex  = 0;
    quizScore  = 0;

    challengeUnlockedEmpty.style.display = "none";
    quizContainer.style.display = "flex";
    renderQuizQuestion();
  } catch (err) {
    challengeUnlockedEmpty.style.display = "none";
    quizContainer.style.display = "flex";
    quizContainer.innerHTML = `
      <div class="error-box">
        <p>${err.message}</p>
        <button class="retry-btn" id="retry-quiz">Try Again</button>
      </div>`;
    document.getElementById("retry-quiz").addEventListener("click", () => {
      quizContainer.innerHTML = "";
      challengeUnlockedEmpty.style.display = "flex";
      loadQuiz();
    });
  }
}

// Renders the current quiz question into the quiz container.
function renderQuizQuestion() {
  if (quizIndex >= quizQuestions.length) {
    renderQuizScore();
    return;
  }

  const q = quizQuestions[quizIndex];
  quizAnswered = false;

  quizContainer.innerHTML = `
    <div class="quiz-header">
      <h3>Challenge Quiz</h3>
      <p>${currentSubject}</p>
    </div>
    <p class="quiz-progress">Question ${quizIndex + 1} of ${quizQuestions.length}  •  Score: ${quizScore}</p>
    <p class="quiz-question">${q.question}</p>
    ${q.options.map(opt => `
      <button class="quiz-option" data-opt="${opt}">${opt}</button>
    `).join("")}
    <p class="quiz-feedback" id="qfb"></p>
    <button class="next-btn" id="next-q" style="display:none;">
      ${quizIndex === quizQuestions.length - 1 ? "See Results" : "Next Question →"}
    </button>`;

  // Handle answer selection.
  document.querySelectorAll(".quiz-option").forEach(btn => {
    btn.addEventListener("click", () => {
      if (quizAnswered) return;
      quizAnswered = true;

      // Disable all options so the user can't change their mind.
      document.querySelectorAll(".quiz-option").forEach(b => b.disabled = true);

      const chosen  = btn.dataset.opt;
      const correct = q.answer;
      const fb      = document.getElementById("qfb");

      if (chosen === correct) {
        btn.classList.add("correct");
        quizScore++;
        fb.textContent = "✓ Correct!";
        fb.className   = "quiz-feedback correct";
      } else {
        btn.classList.add("wrong");
        // Highlight the correct answer in green.
        document.querySelectorAll(".quiz-option").forEach(b => {
          if (b.dataset.opt === correct) b.classList.add("correct");
        });
        fb.textContent = `✗ Correct answer: ${correct}`;
        fb.className   = "quiz-feedback wrong";
      }

      document.getElementById("next-q").style.display = "block";
    });
  });

  // Move to next question.
  document.getElementById("next-q").addEventListener("click", () => {
    quizIndex++;
    renderQuizQuestion();
  });
}

// Shows the final score after all questions are answered.
function renderQuizScore() {
  const pct = Math.round((quizScore / quizQuestions.length) * 100);
  const grade = pct >= 80 ? "Excellent!" : pct >= 60 ? "Good work!" : "Keep practising!";

  quizContainer.innerHTML = `
    <div class="score-card">
      <div class="score-number">${quizScore}/${quizQuestions.length}</div>
      <p class="score-label">${grade} You scored ${pct}%</p>
      <button class="retake-btn" id="retake-btn">Retake Quiz</button>
    </div>`;

  document.getElementById("retake-btn").addEventListener("click", () => {
    quizIndex = 0;
    quizScore = 0;
    renderQuizQuestion();
  });
}
