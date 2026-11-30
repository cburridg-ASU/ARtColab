import { enterAR } from "/ar.js";
import { getModelCatalog } from "/models.js";
import { renderShowcase } from "/showcase.js";
import { createMascot } from "/mascot.js";

const joinForm = document.querySelector("#join-form");
const codeInput = document.querySelector("#room-code-input");
const nameInput = document.querySelector("#player-name");
const errorElement = document.querySelector("#join-error");
const joinedPanel = document.querySelector("#joined-panel");
const joinedName = document.querySelector("#joined-name");
const connectionElement = document.querySelector("#player-connection");
const gamePanel = document.querySelector("#mobile-game-panel");
const mobilePrompt = document.querySelector("#mobile-prompt");
const playerModelName = document.querySelector("#player-model-name");
const mobileTimerElement = document.querySelector("#mobile-round-timer");
const arTimerElement = document.querySelector("#ar-round-timer");
const mobileCompleteElement = document.querySelector("#mobile-round-complete");
const mobileResultPanel = document.querySelector("#mobile-result-panel");
const mobileShowcaseCanvas = document.querySelector("#mobile-showcase");
const mobileShowcasePlayers = document.querySelector("#mobile-showcase-players");
const viewShowcaseArButton = document.querySelector("#view-showcase-ar");
const viewShowcaseCameraButton = document.querySelector("#view-showcase-camera");
const resultError = document.querySelector("#result-error");
const enterArButton = document.querySelector("#enter-ar");
const cameraPreviewButton = document.querySelector("#camera-preview");
const arError = document.querySelector("#ar-error");
const arOverlay = document.querySelector("#ar-overlay");
const arPrompt = document.querySelector("#ar-prompt");
const exitArButton = document.querySelector("#exit-ar");
const playerMascot = createMascot(
  document.querySelector("#player-mascot"),
  "Got a room code? Pop it in and join the fun!",
);
const arMascot = createMascot(
  document.querySelector("#ar-mascot"),
  "",
);

let playerId;
let roomCode;
let modelIndex = null;
let modelIndexes = [];
let timerEndsAt = null;
let roundComplete = false;
let latestObjects = [];
let savedContributions = [];
let showcaseDisposer = null;
let renderedResultsCode = null;
let loadingResultsCode = null;
let socket;
let modelCatalog = [];
let modelCatalogError = null;
const initialJoinParameters = new URLSearchParams(window.location.search);
const markerWidthParameter = initialJoinParameters.get("markerWidthCm");
const roomMarkerWidthCm = markerWidthParameter === null ? null : Number(markerWidthParameter);
let roomMarkerPromise = null;
const modelCatalogReady = getModelCatalog()
  .then((catalog) => {
    modelCatalog = catalog;
  })
  .catch((error) => {
    modelCatalogError = error;
  });

function updateRoundTimer() {
  if (!timerEndsAt) return;
  const secondsRemaining = Math.max(0, Math.ceil((timerEndsAt - Date.now()) / 1000));
  const time = `${Math.floor(secondsRemaining / 60)}:${String(secondsRemaining % 60).padStart(2, "0")}`;
  mobileTimerElement.textContent = `TIME LEFT ${time}`;
  arTimerElement.textContent = time;
}

function loadRoomMarker() {
  if (!Number.isFinite(roomMarkerWidthCm) || roomMarkerWidthCm < 2 || roomMarkerWidthCm > 50) {
    return Promise.resolve(null);
  }
  if (!roomMarkerPromise) {
    roomMarkerPromise = (async () => {
      if (typeof createImageBitmap !== "function") {
        throw new Error("This browser cannot load the shared QR marker. Use a current version of Chrome on Android.");
      }
      const markerWidth = roomMarkerWidthCm.toFixed(2);
      const response = await fetch(
        `/api/rooms/${encodeURIComponent(roomCode)}/qr?markerWidthCm=${markerWidth}`,
      );
      if (!response.ok) {
        throw new Error("Could not load the shared QR marker. Return to the host screen and scan its QR code again.");
      }
      const imageUrl = URL.createObjectURL(await response.blob());
      try {
        const image = new Image();
        image.src = imageUrl;
        await image.decode();
        const canvas = document.createElement("canvas");
        canvas.width = 512;
        canvas.height = 512;
        const context = canvas.getContext("2d");
        if (!context) throw new Error("Could not prepare the shared QR marker image.");
        context.fillStyle = "#fff";
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        return {
          image: await createImageBitmap(canvas),
          widthInMeters: roomMarkerWidthCm / 100,
        };
      } finally {
        URL.revokeObjectURL(imageUrl);
      }
    })();
  }
  return roomMarkerPromise;
}

async function restoreSavedResults(code) {
  try {
    const response = await fetch(`/api/rooms/${encodeURIComponent(code)}/results`);
    if (response.status === 404 || response.status === 409) return;
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Could not load the saved showcase.");
    roomCode = code;
    joinForm.hidden = true;
    await showRoundComplete(result.prompt, result);
  } catch (error) {
    errorElement.textContent = error.message;
    errorElement.hidden = false;
  }
}

const initialCode = initialJoinParameters.get("code");
if (initialCode) {
  codeInput.value = initialCode.toUpperCase().slice(0, 6);
  void restoreSavedResults(codeInput.value);
}

codeInput.addEventListener("input", () => {
  codeInput.value = codeInput.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);
});

function showActivePrompt(prompt) {
  roundComplete = false;
  playerMascot.speak(`Your word is ${prompt}! Show me what you've got.`);
  mobilePrompt.textContent = prompt;
  arPrompt.textContent = prompt;
  mobileCompleteElement.hidden = true;
  enterArButton.hidden = false;
  cameraPreviewButton.hidden = false;
  joinedPanel.hidden = true;
  gamePanel.hidden = false;
  mobileResultPanel.hidden = true;
}

function connectToRoom() {
  socket?.close();
  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  const query = new URLSearchParams({ role: "player", code: roomCode, playerId });
  socket = new WebSocket(`${protocol}//${window.location.host}/ws?${query}`);
  socket.addEventListener("open", () => {
    connectionElement.textContent = "CONNECTED";
    connectionElement.classList.add("is-connected");
  });
  socket.addEventListener("message", (event) => {
    const message = JSON.parse(event.data);
    if (message.type === "error") {
      errorElement.textContent = message.message;
      errorElement.hidden = false;
      return;
    }
    if (message.type !== "room") return;
    const player = message.players.find((entry) => entry.id === playerId);
    if (!player) {
      errorElement.textContent = "You are no longer in this room. Join again from the host screen.";
      errorElement.hidden = false;
      return;
    }
    modelIndex = player.modelIndex;
    modelIndexes = player.modelIndexes || modelIndexes;
    playerModelName.textContent = modelCatalog[modelIndex]?.name || "Unavailable";
    if (message.phase === "active") {
      timerEndsAt = message.timerEndsAt;
      showActivePrompt(message.prompt);
      updateRoundTimer();
    } else if (message.phase === "complete") {
      timerEndsAt = message.timerEndsAt;
      void showRoundComplete(message.prompt);
      updateRoundTimer();
    }
  });
  socket.addEventListener("close", () => {
    connectionElement.textContent = "RECONNECTING";
    connectionElement.classList.remove("is-connected");
    window.setTimeout(() => {
      if (roomCode && playerId && socket?.readyState === WebSocket.CLOSED) connectToRoom();
    }, 1500);
  });
  socket.addEventListener("error", () => {
    connectionElement.textContent = "CONNECTION ISSUE";
    connectionElement.classList.remove("is-connected");
  });
}

async function showRoundComplete(prompt, completedResult = null) {
  if (renderedResultsCode === roomCode || loadingResultsCode === roomCode) return;
  loadingResultsCode = roomCode;
  roundComplete = true;
  playerMascot.speak("And time! Let's see what you all built.");
  mobilePrompt.textContent = prompt;
  arPrompt.textContent = prompt;
  joinedPanel.hidden = true;
  gamePanel.hidden = true;
  mobileResultPanel.hidden = false;
  exitArButton.click();
  resultError.hidden = true;
  viewShowcaseArButton.disabled = true;
  let saveWarning = "";
  try {
    try {
      await saveObjects(latestObjects);
    } catch (error) {
      console.error("Could not save final placements before showing results:", error);
      saveWarning = `Some final placements may not have been saved. ${error.message}`;
    }
    let result = completedResult;
    if (!result) {
      const response = await fetch(`/api/rooms/${encodeURIComponent(roomCode)}/results`);
      result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not load the finished round.");
    }
    savedContributions = result.contributions || [];
    showcaseDisposer?.();
    showcaseDisposer = await renderShowcase(mobileShowcaseCanvas, savedContributions, mobileShowcasePlayers);
    renderedResultsCode = roomCode;
    const hasObjects = savedContributions.some((entry) => entry.objects.length > 0);
    const hasSharedMarkerCoordinates = savedContributions
      .filter((entry) => entry.objects.length > 0)
      .every((entry) => entry.placementSpace === "room-marker");
    viewShowcaseArButton.disabled = !hasObjects;
    viewShowcaseCameraButton.disabled = !hasObjects;
    if (hasObjects && !hasSharedMarkerCoordinates) {
      resultError.textContent = "Some placements were saved without the shared QR marker. Immersive AR will show an approximate combined view.";
      resultError.hidden = false;
    }
    if (saveWarning) {
      resultError.textContent = saveWarning;
      resultError.hidden = false;
    }
  } catch (error) {
    resultError.textContent = error.message;
    resultError.hidden = false;
  } finally {
    loadingResultsCode = null;
  }
}

async function restoreShowcase() {
  if (mobileResultPanel.hidden || !Array.isArray(savedContributions)) return;
  try {
    showcaseDisposer?.();
    showcaseDisposer = await renderShowcase(mobileShowcaseCanvas, savedContributions, mobileShowcasePlayers);
    const hasObjects = savedContributions.some((entry) => entry.objects.length > 0);
    viewShowcaseArButton.disabled = !hasObjects;
    viewShowcaseCameraButton.disabled = !hasObjects;
  } catch (error) {
    resultError.textContent = error.message;
    resultError.hidden = false;
  }
}

async function startAR(mode, contributions = null) {
  if (roundComplete && !contributions) return;
  if (!modelCatalog.length) {
    const error = modelCatalogError || new Error("The 3D model catalog is still loading. Try again.");
    arError.textContent = error.message;
    arError.hidden = false;
    resultError.textContent = error.message;
    resultError.hidden = false;
    return;
  }
  const isViewingShowcase = Array.isArray(contributions);
  arMascot.speak(
    isViewingShowcase
      ? "Look at that! Walk around and take it in."
      : `The word is ${arPrompt.textContent.trim()}! Start placing.`,
  );
  if (isViewingShowcase) {
    viewShowcaseArButton.disabled = true;
    viewShowcaseCameraButton.disabled = true;
    showcaseDisposer?.();
    showcaseDisposer = null;
  }
  enterArButton.disabled = true;
  cameraPreviewButton.disabled = true;
  arError.hidden = true;
  try {
    let trackedImage = null;
    let markerWarning = null;
    if (mode === "immersive") {
      try {
        trackedImage = await loadRoomMarker();
      } catch (error) {
        markerWarning = error.message;
        console.warn("Shared QR marker unavailable; starting AR without room alignment:", error);
      }
    }
    await enterAR({
      overlay: arOverlay,
      prompt: arPrompt.textContent,
      exitButton: exitArButton,
      mode,
      contributions,
      trackedImage,
      markerWarning,
      catalog: modelCatalog,
      modelIndex: modelIndex ?? 0,
      availableModelIndexes: isViewingShowcase ? null : modelIndexes,
      onGuideMessage: (message) => arMascot.speak(message),
      onObjectsChange: (objects, placementSpace) => {
        latestObjects = objects;
        return contributions ? undefined : saveObjects(objects, placementSpace);
      },
      onExit: () => {
        if (isViewingShowcase) void restoreShowcase();
      },
    });
    arError.hidden = true;
    cameraPreviewButton.hidden = true;
    if (roundComplete && !isViewingShowcase) exitArButton.click();
  } catch (error) {
    if (roundComplete) {
      resultError.textContent = error.message;
      resultError.hidden = false;
    } else {
      arError.textContent = error.message;
      arError.hidden = false;
      cameraPreviewButton.hidden = false;
    }
    if (isViewingShowcase) await restoreShowcase();
  } finally {
    enterArButton.disabled = false;
    cameraPreviewButton.disabled = false;
    if (isViewingShowcase) {
      const hasObjects = savedContributions.some((entry) => entry.objects.length > 0);
      viewShowcaseArButton.disabled = !hasObjects;
      viewShowcaseCameraButton.disabled = !hasObjects;
    }
  }
}

async function saveObjects(objects, placementSpace = "player-origin") {
  if (!roomCode || !playerId) return;
  const response = await fetch(`/api/rooms/${encodeURIComponent(roomCode)}/contributions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ playerId, objects, placementSpace }),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "Could not save your objects.");
}

enterArButton.addEventListener("click", () => startAR("immersive"));
cameraPreviewButton.addEventListener("click", () => startAR("camera"));
viewShowcaseArButton.addEventListener("click", () => startAR("immersive", savedContributions));
viewShowcaseCameraButton.addEventListener("click", () => startAR("camera", savedContributions));
exitArButton.addEventListener("click", () => {});
window.setInterval(updateRoundTimer, 1000);

joinForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const submitButton = joinForm.querySelector("button[type=submit]");
  submitButton.disabled = true;
  errorElement.hidden = true;
  try {
    roomCode = codeInput.value.trim().toUpperCase();
    const response = await fetch(`/api/rooms/${encodeURIComponent(roomCode)}/players`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: nameInput.value }),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Could not join the room.");
    await modelCatalogReady;
    if (!modelCatalog.length) throw modelCatalogError || new Error("Could not load the 3D model catalog.");
    playerId = result.playerId;
    modelIndex = result.modelIndex;
    modelIndexes = result.modelIndexes;
    joinedName.textContent = result.name;
    playerModelName.textContent = modelCatalog[modelIndex]?.name || "Unavailable";
    playerMascot.speak(`You're in, ${result.name}! Eyes on the big screen.`);
    joinForm.hidden = true;
    joinedPanel.hidden = false;
    connectToRoom();
  } catch (error) {
    errorElement.textContent = error.message;
    errorElement.hidden = false;
    submitButton.disabled = false;
  }
});
