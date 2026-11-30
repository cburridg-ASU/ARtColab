import { renderShowcase } from "/showcase.js";
import { createMascot } from "/mascot.js";

const createButton = document.querySelector("#create-room");
const codeElement = document.querySelector("#room-code");
const countElement = document.querySelector("#player-count");
const joinUrlElement = document.querySelector("#join-url");
const qrImage = document.querySelector("#room-qr");
const markerWidthInput = document.querySelector("#room-marker-width");
const markerSizeControl = document.querySelector("#room-marker-size");
const markerWidthHelp = document.querySelector("#room-marker-help");
const promptElement = document.querySelector("#prompt");
const promptPanel = document.querySelector("#prompt-panel");
const gameContent = document.querySelector(".game-content");
const timerElement = document.querySelector("#round-timer");
const completeElement = document.querySelector("#round-complete");
const showcasePanel = document.querySelector("#host-showcase-panel");
const showcaseCanvas = document.querySelector("#host-showcase");
const showcasePlayers = document.querySelector("#host-showcase-players");
const resultsLink = document.querySelector("#host-results-link");
const resultsQr = document.querySelector("#host-results-qr");
const playerList = document.querySelector("#player-list");
const summaryElement = document.querySelector("#player-summary");
const statusElement = document.querySelector("#connection-status");
const errorElement = document.querySelector("#host-error");
const copyButton = document.querySelector("#copy-code");
const startButton = document.querySelector("#start-session");
const durationLabel = document.querySelector("#round-duration-label");
const durationSelect = document.querySelector("#round-duration");
const sessionErrorElement = document.querySelector("#session-error");
const hostMascot = createMascot(
  document.querySelector("#host-mascot"),
  "Let's turn your space into a canvas. Ready to bring everyone together?",
);

let roomCode;
let lastActivePrompt = null;
let lastMascotMessage = null;
let markerWidthCm = 4.3;
let markerWidthCssPixels = null;
let markerWidthManuallySet = false;
let timerEndsAt = null;
let renderedResultsCode = null;
let loadingResultsCode = null;
let showcaseDisposer = null;
let socket;

function setRoomMarkerImage(image, widthPixels = null) {
  const width = widthPixels || image.getBoundingClientRect().width;
  if (!roomCode || !Number.isFinite(width) || width <= 0) {
    throw new Error("Could not measure the room QR marker on this screen.");
  }
  markerWidthCssPixels = width;
  if (!markerWidthManuallySet) {
    markerWidthCm = Number((width * 2.54 / 96).toFixed(2));
    markerWidthInput.value = markerWidthCm.toFixed(2);
  }
  image.style.width = `${width}px`;
  image.style.height = `${width}px`;
  const markerWidth = markerWidthCm.toFixed(2);
  image.src = `/api/rooms/${encodeURIComponent(roomCode)}/qr?markerWidthCm=${markerWidth}`;
  const joinPath = `/join?code=${encodeURIComponent(roomCode)}&markerWidthCm=${markerWidth}`;
  joinUrlElement.href = joinPath;
  resultsLink.href = joinPath;
}

qrImage.addEventListener("error", () => {
  errorElement.textContent = "Could not load the room QR marker. Reload the page and create a new room.";
  errorElement.hidden = false;
});
markerWidthInput.addEventListener("change", () => {
  const measuredWidth = Number(markerWidthInput.value);
  if (!Number.isFinite(measuredWidth) || measuredWidth < 2 || measuredWidth > 50) {
    errorElement.textContent = "Enter the measured QR width between 2 and 50 cm.";
    errorElement.hidden = false;
    return;
  }
  markerWidthManuallySet = true;
  markerWidthCm = measuredWidth;
  errorElement.hidden = true;
  if (!qrImage.hidden) setRoomMarkerImage(qrImage, markerWidthCssPixels);
  if (!resultsQr.hidden) setRoomMarkerImage(resultsQr, markerWidthCssPixels);
});
resultsQr.addEventListener("error", () => {
  sessionErrorElement.textContent = "Could not load the shared QR marker for the final view.";
  sessionErrorElement.hidden = false;
});

function updateRoundTimer() {
  if (!timerEndsAt) {
    timerElement.hidden = true;
    return;
  }
  const secondsRemaining = Math.max(0, Math.ceil((timerEndsAt - Date.now()) / 1000));
  timerElement.textContent = `TIME LEFT ${Math.floor(secondsRemaining / 60)}:${String(secondsRemaining % 60).padStart(2, "0")}`;
  timerElement.hidden = false;
}

function setStatus(text, connected) {
  statusElement.textContent = text;
  statusElement.classList.toggle("is-connected", connected);
}

async function loadCompletedResults(code) {
  try {
    const response = await fetch(`/api/rooms/${encodeURIComponent(code)}/results`);
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Could not load the finished round.");
    showcasePanel.hidden = false;
    resultsQr.hidden = false;
    try {
      setRoomMarkerImage(resultsQr, markerWidthCssPixels);
    } catch (error) {
      sessionErrorElement.textContent = error.message;
      sessionErrorElement.hidden = false;
    }
    resultsLink.href = `/join?code=${encodeURIComponent(code)}&markerWidthCm=${markerWidthCm.toFixed(2)}`;
    showcaseDisposer?.();
    showcaseDisposer = await renderShowcase(showcaseCanvas, result.contributions, showcasePlayers);
    renderedResultsCode = code;
  } catch (error) {
    sessionErrorElement.textContent = error.message;
    sessionErrorElement.hidden = false;
  } finally {
    loadingResultsCode = null;
  }
}

function renderRoom(room) {
  gameContent.classList.toggle("is-showcasing", room.phase === "complete");
  gameContent.classList.toggle("is-active-round", room.phase === "active");
  const mascotMessage = room.phase === "active"
    ? `Today's concept is ${room.prompt}. Show us what that idea becomes!`
    : room.phase === "complete"
      ? "Time's up! Let's see the world everyone made together."
      : room.code
        ? "Your room is ready. Share the code, gather your crew, and start when you're set."
        : "Let's turn your space into a canvas. Ready to bring everyone together?";
  if (mascotMessage !== lastMascotMessage) {
    hostMascot.speak(mascotMessage);
    lastMascotMessage = mascotMessage;
  }
  codeElement.textContent = room.code;
  promptElement.textContent = room.prompt;
  const promptChanged = room.phase === "active" && room.prompt !== lastActivePrompt;
  if (room.phase === "active") lastActivePrompt = room.prompt;
  promptPanel.classList.toggle("is-active", room.phase === "active");
  if (promptChanged) {
    promptPanel.classList.remove("is-revealing");
    void promptPanel.offsetWidth;
    promptPanel.classList.add("is-revealing");
  }
  timerEndsAt = room.timerEndsAt || null;
  promptPanel.hidden = room.phase === "lobby";
  completeElement.hidden = room.phase !== "complete";
  startButton.hidden = room.phase !== "lobby";
  durationLabel.hidden = room.phase !== "lobby";
  startButton.disabled = false;
  updateRoundTimer();

  if (room.phase === "complete" && renderedResultsCode !== room.code && loadingResultsCode !== room.code) {
    loadingResultsCode = room.code;
    loadCompletedResults(room.code);
  }

  const connectedPlayers = room.players.filter((player) => player.connected);
  countElement.textContent = `${connectedPlayers.length} ${connectedPlayers.length === 1 ? "PLAYER" : "PLAYERS"}`;
  summaryElement.textContent = room.players.length
    ? `${connectedPlayers.length} of ${room.players.length} connected`
    : "Waiting for friends";
  playerList.replaceChildren();
  if (!room.players.length) {
    const emptyState = document.createElement("li");
    emptyState.className = "empty-state";
    emptyState.textContent = "Your friends will show up here.";
    playerList.append(emptyState);
    return;
  }
  for (const player of room.players) {
    const item = document.createElement("li");
    const name = document.createElement("span");
    const connection = document.createElement("span");
    name.className = "player-name";
    name.textContent = player.name;
    connection.className = `player-connection${player.connected ? " is-connected" : ""}`;
    connection.textContent = player.connected ? "IN" : "RECONNECTING";
    item.append(name, connection);
    playerList.append(item);
  }
}

function connectToRoom() {
  socket?.close();
  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  socket = new WebSocket(`${protocol}//${window.location.host}/ws?role=host&code=${encodeURIComponent(roomCode)}`);
  socket.addEventListener("open", () => setStatus("SCREEN CONNECTED", true));
  socket.addEventListener("message", (event) => {
    const message = JSON.parse(event.data);
    if (message.type === "error") {
      sessionErrorElement.textContent = message.message;
      sessionErrorElement.hidden = false;
    } else if (message.type === "room") {
      renderRoom(message);
    }
  });
  socket.addEventListener("close", () => {
    setStatus("RECONNECTING", false);
    window.setTimeout(() => {
      if (roomCode && socket?.readyState === WebSocket.CLOSED) connectToRoom();
    }, 1500);
  });
  socket.addEventListener("error", () => setStatus("CONNECTION ISSUE", false));
}

createButton.addEventListener("click", async () => {
  createButton.disabled = true;
  errorElement.hidden = true;
  try {
    const response = await fetch("/api/rooms", { method: "POST" });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Could not create a room.");
    roomCode = result.code;
    codeElement.textContent = roomCode;
    qrImage.hidden = false;
    markerSizeControl.hidden = false;
    markerWidthHelp.hidden = false;
    markerWidthManuallySet = false;
    setRoomMarkerImage(qrImage);
    copyButton.disabled = false;
    createButton.hidden = true;
    startButton.hidden = false;
    durationLabel.hidden = false;
    connectToRoom();
  } catch (error) {
    errorElement.textContent = error.message;
    errorElement.hidden = false;
    createButton.disabled = false;
  }
});

copyButton.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(roomCode);
    copyButton.textContent = "Copied!";
  } catch (error) {
    console.error("Could not copy the room code:", error);
    copyButton.textContent = `Room code: ${roomCode}`;
  }
});

startButton.addEventListener("click", async () => {
  startButton.disabled = true;
  sessionErrorElement.hidden = true;
  try {
    const response = await fetch(`/api/rooms/${encodeURIComponent(roomCode)}/start`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ durationMinutes: Number(durationSelect.value) }),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Could not start the session.");
    timerEndsAt = result.timerEndsAt;
    renderRoom({ ...result, code: roomCode, players: [] });
  } catch (error) {
    sessionErrorElement.textContent = error.message;
    sessionErrorElement.hidden = false;
    startButton.disabled = false;
  }
});

window.setInterval(updateRoundTimer, 1000);
