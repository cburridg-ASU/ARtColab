const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const net = require("node:net");
const path = require("node:path");
const { after, before, test } = require("node:test");
const QRCode = require("qrcode");
const WebSocket = require("ws");
const roundThemes = require("../round-themes");
const modelCatalog = require("../public/model-catalog.json");

const projectDirectory = path.join(__dirname, "..");
let serverProcess;
let baseUrl;
let serverError = "";

async function findAvailablePort() {
  const listener = net.createServer();
  listener.listen(0, "127.0.0.1");
  await once(listener, "listening");
  const { port } = listener.address();
  await new Promise((resolve, reject) => {
    listener.close((error) => (error ? reject(error) : resolve()));
  });
  return port;
}

async function waitForServer() {
  const deadline = Date.now() + 5000;
  let lastError;

  while (Date.now() < deadline) {
    if (serverProcess.exitCode !== null) {
      throw new Error(`Server exited before becoming ready. ${serverError}`);
    }

    try {
      return await fetch(baseUrl);
    } catch (error) {
      lastError = error;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }

  throw new Error(`Server did not become ready: ${lastError?.message}. ${serverError}`);
}

function waitForMessage(socket, predicate = () => true) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      socket.off("message", onMessage);
      reject(new Error("Timed out waiting for a WebSocket message."));
    }, 3000);
    const onMessage = (data) => {
      const message = JSON.parse(data.toString());
      if (!predicate(message)) return;
      clearTimeout(timeout);
      socket.off("message", onMessage);
      resolve(message);
    };
    socket.on("message", onMessage);
  });
}

function connectWebSocket(url) {
  const socket = new WebSocket(url);
  const opened = once(socket, "open");
  return { socket, opened };
}

before(async () => {
  const port = await findAvailablePort();
  baseUrl = `http://127.0.0.1:${port}`;
  serverProcess = spawn(process.execPath, ["server.js"], {
    cwd: projectDirectory,
    env: { ...process.env, DATABASE_URL: "", PORT: String(port), ROUND_DURATION_MS: "1500" },
    stdio: ["ignore", "ignore", "pipe"],
  });
  serverProcess.stderr.setEncoding("utf8");
  serverProcess.stderr.on("data", (chunk) => {
    serverError += chunk;
  });
  await waitForServer();
});

after(async () => {
  if (serverProcess && serverProcess.exitCode === null) {
    serverProcess.kill();
    await once(serverProcess, "exit");
  }
});

test("serves the landing page", async () => {
  const response = await fetch(baseUrl);
  const html = await response.text();

  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type"), /^text\/html; charset=utf-8$/);
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
  assert.match(html, /<title>ARtColab — Play in your space<\/title>/);
  assert.match(html, /class="brand-title">/);
  assert.match(html, /YOUR SPACE IS THE CANVAS/);
  assert.match(html, /id="home-mascot"/);
});

test("serves the stylesheet", async () => {
  const response = await fetch(`${baseUrl}/styles.css`);
  const css = await response.text();

  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type"), /^text\/css; charset=utf-8$/);
  assert.match(css, /@media \(max-width: 600px\)/);
  assert.match(css, /\.ar-catalog[\s\S]*touch-action: pan-x/);
  assert.match(css, /\.ar-item\.is-selected/);
});

test("serves host and player screens", async () => {
  const [hostResponse, joinResponse] = await Promise.all([
    fetch(`${baseUrl}/host`),
    fetch(`${baseUrl}/join`),
  ]);
  const hostPage = await hostResponse.text();
  const joinPage = await joinResponse.text();

  assert.equal(hostResponse.status, 200);
  assert.match(hostPage, /id="create-room"/);
  assert.match(hostPage, /id="start-session"/);
  assert.match(hostPage, /id="round-duration"/);
  assert.match(hostPage, /<option value="1" selected>1 minute<\/option>/);
  assert.match(hostPage, /data-zoom-in/);
  assert.match(hostPage, /data-zoom-out/);
  assert.match(hostPage, /<option value="10">10 minutes<\/option>/);
  assert.match(hostPage, /id="round-timer"/);
  assert.match(hostPage, /id="round-complete"/);
  assert.match(hostPage, /id="host-showcase"/);
  assert.match(hostPage, /id="host-results-link"/);
  assert.match(hostPage, /id="host-results-qr"/);
  assert.match(hostPage, /id="host-mascot"/);
  assert.match(hostPage, /"three": "\/vendor\/three\.module\.js"/);
  assert.equal(joinResponse.status, 200);
  assert.match(joinPage, /id="room-code-input"/);
  assert.match(joinPage, /id="mobile-game-panel"/);
  assert.match(joinPage, /id="camera-preview"/);
  assert.match(joinPage, /id="mobile-round-timer"/);
  assert.match(joinPage, /id="ar-round-timer"/);
  assert.match(joinPage, /id="mobile-showcase"/);
  assert.match(joinPage, /id="view-showcase-ar"/);
  assert.match(joinPage, /id="view-showcase-camera"/);
  assert.match(joinPage, /data-zoom-in/);
  assert.match(joinPage, /data-zoom-out/);
  assert.match(joinPage, /id="exit-ar"/);
  assert.match(joinPage, /id="player-mascot"/);
  assert.match(joinPage, /id="ar-mascot"/);
  assert.match(joinPage, /Time’s up!/);
  assert.match(joinPage, /Choose a model to place/);
  assert.match(joinPage, /id="ar-catalog"/);
  assert.doesNotMatch(joinPage, /data-model-index/);
  assert.match(joinPage, /id="ar-placement-controls"/);
  assert.match(joinPage, /id="placement-scale-slider"/);
  assert.match(joinPage, /id="add-ar-object"/);
  assert.match(joinPage, /id="ar-edit-controls"/);
  assert.match(joinPage, /id="move-ar-object"/);
  assert.match(joinPage, /id="rotate-ar-object"/);
  assert.match(joinPage, /id="reset-ar-object"/);
  assert.match(joinPage, /id="delete-ar-object"/);
  assert.match(joinPage, /id="finish-ar-edit"/);
  assert.match(joinPage, /id="scale-ar-object-slider"/);
  assert.match(joinPage, /id="rotate-ar-object-slider"/);
  assert.match(joinPage, /type="module" src="\/join\.js"/);
});

test("serves the host and player modules", async () => {
  const [hostResponse, joinResponse, mascotResponse] = await Promise.all([
    fetch(`${baseUrl}/host.js`),
    fetch(`${baseUrl}/join.js`),
    fetch(`${baseUrl}/mascot.js`),
  ]);
  const [hostModule, joinModule, mascotModule] = await Promise.all([
    hostResponse.text(),
    joinResponse.text(),
    mascotResponse.text(),
  ]);

  assert.equal(hostResponse.status, 200);
  assert.equal(hostResponse.headers.get("content-type"), "text/javascript; charset=utf-8");
  assert.match(hostModule, /\/api\/rooms/);
  assert.match(hostModule, /renderShowcase/);
  assert.equal(joinResponse.status, 200);
  assert.equal(joinResponse.headers.get("content-type"), "text/javascript; charset=utf-8");
  assert.match(joinModule, /\/api\/rooms/);
  assert.match(joinModule, /enterAR/);
  assert.match(joinModule, /renderShowcase/);
  assert.equal(mascotResponse.status, 200);
  assert.equal(mascotResponse.headers.get("content-type"), "text/javascript; charset=utf-8");
  assert.match(mascotModule, /export function createMascot/);
});

test("serves the host theme artwork", async () => {
  const assetPaths = [
    "/3d-assets/2DAssets/Background.png",
    "/3d-assets/2DAssets/QuestionCharacter.png",
    "/3d-assets/2DAssets/DialogBox.png",
  ];
  const responses = await Promise.all(assetPaths.map((assetPath) => fetch(`${baseUrl}${assetPath}`)));

  assert.ok(responses.every((response) =>
    response.status === 200 && response.headers.get("content-type") === "image/png"));
});

test("serves the combined showcase module", async () => {
  const response = await fetch(`${baseUrl}/showcase.js`);
  const module = await response.text();
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("content-type"), "text/javascript; charset=utf-8");
  assert.match(module, /export async function renderShowcase/);
  assert.match(module, /createModel/);
  assert.doesNotMatch(module, /createPrimitive|primitives\.js/);
  assert.match(module, /usesPlayerOrigin \? 0 : -center\.x/);
  assert.match(module, /const zoomBy = \(factor\) =>/);
  assert.match(module, /data-zoom-in/);
  assert.match(module, /zoomBy\(Math\.exp\(event\.deltaY \* 0\.001\)\)/);
});

test("serves the curated 3D model catalog and loader", async () => {
  const [catalogResponse, loaderResponse] = await Promise.all([
    fetch(`${baseUrl}/model-catalog.json`),
    fetch(`${baseUrl}/models.js`),
  ]);
  const catalog = await catalogResponse.json();
  const loader = await loaderResponse.text();
  assert.equal(catalogResponse.status, 200);
  assert.equal(catalog.length, 32);
  assert.deepEqual(
    Object.fromEntries([...new Set(catalog.map((model) => model.category))]
      .map((category) => [category, catalog.filter((model) => model.category === category).length])),
    {
      "Board Game Bits": 8,
      "Furniture Bits": 8,
      "Platformer Pack": 8,
      "RPG Tools Bits": 8,
    },
  );
  assert.equal(loaderResponse.status, 200);
  assert.match(loader, /GLTFLoader/);
  assert.match(loader, /loader\.loadAsync\(definition\.url\)/);
  assert.match(loader, /const targetSize = 0\.55/);
  assert.doesNotMatch(loader, /createPrimitive/);

  const assetUrls = new Set();
  for (const model of catalog) {
    const response = await fetch(new URL(model.url, baseUrl));
    assert.equal(response.status, 200, `Missing model ${model.name}`);
    const gltf = await response.json();
    for (const uri of [
      ...(gltf.buffers || []).map((buffer) => buffer.uri),
      ...(gltf.images || []).map((image) => image.uri),
    ]) {
      if (!uri || uri.startsWith("data:")) continue;
      const assetUrl = new URL(uri, response.url);
      assert.equal(assetUrl.origin, baseUrl, `Unexpected external asset dependency: ${uri}`);
      assetUrls.add(assetUrl.href);
    }
  }
  const assetResponses = await Promise.all(
    [...assetUrls].map((url) => fetch(url, { method: "HEAD" })),
  );
  assert.ok(assetResponses.every((response) => response.status === 200));
});

test("serves the AR module and Three.js runtime", async () => {
  const [
    arResponse,
    threeResponse,
    threeCoreResponse,
    loaderResponse,
    geometryUtilsResponse,
    skeletonUtilsResponse,
  ] = await Promise.all([
    fetch(`${baseUrl}/ar.js`),
    fetch(`${baseUrl}/vendor/three.module.js`),
    fetch(`${baseUrl}/vendor/three.core.js`),
    fetch(`${baseUrl}/vendor/three-examples/loaders/GLTFLoader.js`),
    fetch(`${baseUrl}/vendor/three-examples/utils/BufferGeometryUtils.js`),
    fetch(`${baseUrl}/vendor/three-examples/utils/SkeletonUtils.js`),
  ]);
  const arModule = await arResponse.text();
  const joinModuleResponse = await fetch(`${baseUrl}/join.js`);
  const joinModule = await joinModuleResponse.text();
  const threeModule = await threeResponse.text();
  const threeCoreModule = await threeCoreResponse.text();
  const loaderModule = await loaderResponse.text();
  const joinPageResponse = await fetch(`${baseUrl}/join`);
  const joinPage = await joinPageResponse.text();

  assert.equal(arResponse.status, 200);
  assert.match(arModule, /requestSession\("immersive-ar"/);
  assert.match(arModule, /mediaDevices\?\.getUserMedia/);
  assert.match(arModule, /createModel/);
  assert.doesNotMatch(arModule, /createPrimitive|primitives\.js/);
  assert.match(arModule, /placeSelected/);
  assert.doesNotMatch(arModule, /await navigator\.xr\?\.isSessionSupported/);
  assert.ok(
    arModule.indexOf('navigator.xr.requestSession("immersive-ar"') <
      arModule.indexOf("new THREE.WebGLRenderer"),
    "the XR session request must happen directly from the user gesture",
  );
  assert.match(arModule, /className = "ar-camera"/);
  assert.match(arModule, /async function endSession\(\)/);
  assert.match(arModule, /requiredFeatures: \["dom-overlay"\]/);
  assert.match(arModule, /optionalFeatures: trackedImage[\s\S]+image-tracking/);
  assert.doesNotMatch(arModule, /requiredFeatures: \[[^\]]*"image-tracking"/);
  assert.match(arModule, /Starting immersive AR without optional QR image tracking/);
  assert.match(arModule, /optionalFeatures: \["hit-test", "light-estimation"\]/);
  assert.doesNotMatch(arModule, /requiredFeatures: \["hit-test", "dom-overlay"\]/);
  assert.match(arModule, /if \(!session\.domOverlayState\)/);
  assert.ok(
    arModule.indexOf("overlay.hidden = false;") <
      arModule.indexOf('navigator.xr.requestSession("immersive-ar"'),
    "show the DOM overlay before requesting the immersive session",
  );
  assert.ok(
    arModule.indexOf("document.body.append(overlay);") <
      arModule.indexOf('navigator.xr.requestSession("immersive-ar"'),
    "attach the DOM overlay to the XR document before requesting the session",
  );
  assert.ok(
    arModule.indexOf("const catalogButtons = selectableModelIndexes.map") <
      arModule.indexOf('navigator.xr.requestSession("immersive-ar"'),
    "build catalog controls before entering immersive AR",
  );
  assert.match(arModule, /placeInFrontOfViewer/);
  assert.match(arModule, /Surface detection is unavailable/);
  assert.match(arModule, /premultipliedAlpha: false/);
  assert.match(arModule, /setClearAlpha\(0\)/);
  assert.match(arModule, /immersive-ar-active/);
  assert.match(arModule, /getHitTestResults/);
  assert.match(arModule, /selectstart/);
  assert.match(arModule, /setScalePercent/);
  assert.match(arModule, /function finishEditing\(\)/);
  assert.match(arModule, /function setTransformMode\(mode\)/);
  assert.match(arModule, /function setAxisMode\(axis\)/);
  assert.match(arModule, /arRotationDegreesByAxis/);
  assert.match(arModule, /availableModelIndexes/);
  assert.match(arModule, /placedObjects\.add\(object\)/);
  assert.match(arModule, /object\.userData\.arScale = placementScale/);
  assert.match(arModule, /placementControls\.hidden = hasSelection/);
  assert.match(arModule, /function resetSelectedObject\(\)/);
  assert.match(arModule, /function deleteSelectedObject\(\)/);
  assert.match(arModule, /function rotateFromRay\(direction\)/);
  assert.match(arModule, /rotateFromRay/);
  assert.match(arModule, /function snapToPlacedObject/);
  assert.match(arModule, /new THREE\.BoxHelper/);
  assert.match(arModule, /object\.userData\.arInitialTransform/);
  assert.match(arModule, /placementOrigin/);
  assert.match(arModule, /placementSpace !== "room-marker"/);
  assert.match(arModule, /currentPlacementSpace\(\)/);
  assert.match(arModule, /getImageTrackingResults/);
  assert.match(arModule, /Surface placement still works/);
  assert.match(joinModule, /viewShowcaseArButton\.disabled = !hasObjects/);
  assert.match(arModule, /Camera preview of the combined scene/);
  assert.match(arModule, /renderer\.domElement\.style\.pointerEvents = isShowcaseMode \? "none" : "auto"/);
  assert.match(arModule, /Android/i);
  assert.match(arModule, /modelIndex/);
  assert.match(arModule, /selectableModelIndexes\.map\(\(index\) =>/);
  assert.match(arModule, /button\.addEventListener\("click", onModelSelect\)/);
  assert.match(arModule, /rotateButton, scaleButton\]\)/);
  assert.match(arModule, /axisButtons\) button\.addEventListener\("click", onAxisClick\)/);
  assert.match(arModule, /resetButton\.addEventListener\("click", onResetClick\)/);
  assert.match(arModule, /deleteButton\.addEventListener\("click", onDeleteClick\)/);
  assert.match(arModule, /showcasePosition\.y -= 1\.5/);
  assert.match(arModule, /showcaseForward\.y = 0/);
  assert.match(arModule, /showcaseRotation\.setFromUnitVectors/);
  assert.match(arModule, /showcaseUp\.y < 0\.8/);
  assert.match(arModule, /button\.addEventListener\("click", onModelSelect\)/);
  assert.equal(threeResponse.status, 200);
  assert.match(threeModule, /WebGLRenderer/);
  assert.equal(threeCoreResponse.status, 200);
  assert.match(threeCoreModule, /REVISION/);
  assert.equal(loaderResponse.status, 200);
  assert.match(loaderResponse.headers.get("content-type"), /^text\/javascript; charset=utf-8$/);
  assert.match(loaderModule, /class GLTFLoader/);
  assert.equal(geometryUtilsResponse.status, 200);
  assert.equal(geometryUtilsResponse.headers.get("content-type"), "text/javascript; charset=utf-8");
  assert.equal(skeletonUtilsResponse.status, 200);
  assert.equal(skeletonUtilsResponse.headers.get("content-type"), "text/javascript; charset=utf-8");
  assert.equal(joinPageResponse.status, 200);
  assert.match(joinPage, /"three": "\/vendor\/three\.module\.js"/);
  assert.match(joinModule, /viewShowcaseCameraButton\.addEventListener\("click", \(\) => startAR\("camera", savedContributions\)\)/);
  assert.match(joinModule, /roundComplete && !isViewingShowcase/);
});

test("serves selected 3D assets and rejects paths outside the asset folder", async () => {
  const [modelResponse, binaryResponse, textureResponse, traversalResponse] = await Promise.all([
    fetch(`${baseUrl}/3d-assets/KayKit_BoardGameBits_1.0_FREE/Assets/gltf/building_red.gltf`, { method: "HEAD" }),
    fetch(`${baseUrl}/3d-assets/KayKit_BoardGameBits_1.0_FREE/Assets/gltf/building_red.bin`, { method: "HEAD" }),
    fetch(`${baseUrl}/3d-assets/KayKit_BoardGameBits_1.0_FREE/Assets/gltf/boardgame_bits_texture.png`, { method: "HEAD" }),
    fetch(`${baseUrl}/3d-assets/..%5C..%5Cserver.js`),
  ]);

  assert.equal(modelResponse.status, 200);
  assert.equal(modelResponse.headers.get("content-type"), "model/gltf+json");
  assert.equal(binaryResponse.status, 200);
  assert.equal(binaryResponse.headers.get("content-type"), "application/octet-stream");
  assert.equal(textureResponse.status, 200);
  assert.match(textureResponse.headers.get("content-type"), /^image\/png$/);
  assert.equal(traversalResponse.status, 404);
});

test("still serves the supplied furniture thumbnails and GLB models", async () => {
  const [thumbnailResponse, modelResponse, traversalResponse] = await Promise.all([
    fetch(`${baseUrl}/ar-assets/pngs/armchair.png`, { method: "HEAD" }),
    fetch(`${baseUrl}/ar-assets/glbs/dylan_armchair_yolk_yellow.glb`, { method: "HEAD" }),
    fetch(`${baseUrl}/ar-assets/glbs/..%5C..%5Cserver.js`),
  ]);

  assert.equal(thumbnailResponse.status, 200);
  assert.match(thumbnailResponse.headers.get("content-type"), /^image\/png$/);
  assert.equal(modelResponse.status, 200);
  assert.equal(modelResponse.headers.get("content-type"), "model/gltf-binary");
  assert.equal(traversalResponse.status, 404);
});

test("supports HEAD requests without a response body", async () => {
  const response = await fetch(baseUrl, { method: "HEAD" });
  const getResponse = await fetch(baseUrl);
  const expectedLength = Buffer.byteLength(await getResponse.text());

  assert.equal(response.status, 200);
  assert.equal(response.headers.get("content-length"), String(expectedLength));
  assert.equal(await response.text(), "");
});

test("returns 404 for missing files and path traversal", async () => {
  const missingResponse = await fetch(`${baseUrl}/missing-file`);
  const traversalResponse = await fetch(`${baseUrl}/..%2fserver.js`);

  assert.equal(missingResponse.status, 404);
  assert.equal(traversalResponse.status, 404);
});

test("rejects unsupported methods", async () => {
  const response = await fetch(baseUrl, { method: "POST" });

  assert.equal(response.status, 405);
  assert.equal(response.headers.get("allow"), "GET, HEAD");
});

test("assigns themed ten-model sets with distinct starters and limits rooms to eight players", async () => {
  const createResponse = await fetch(`${baseUrl}/api/rooms`, { method: "POST" });
  const { code } = await createResponse.json();
  const assignedIndexes = [];
  const players = [];

  for (let index = 0; index < 8; index += 1) {
    const response = await fetch(`${baseUrl}/api/rooms/${code}/players`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: `Player ${index + 1}` }),
    });
    const player = await response.json();
    assert.equal(response.status, 201);
    players.push(player);
    assignedIndexes.push(player.modelIndex);
    assert.equal(player.modelIndexes.length, 10);
    assert.equal(new Set(player.modelIndexes).size, 10);
    assert.ok(player.modelIndexes.every((modelIndex) => modelIndex >= 0 && modelIndex < 32));
    assert.equal(player.modelIndexes[0], player.modelIndex);
  }

  assert.equal(new Set(assignedIndexes).size, 8);
  const start = await fetch(`${baseUrl}/api/rooms/${code}/start`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ durationMinutes: 1 }),
  });
  const { prompt } = await start.json();
  const theme = roundThemes.find((entry) => entry.prompts.includes(prompt));
  assert.ok(theme, "round prompt belongs to a configured theme");
  assert.ok(players.every((player) => player.modelIndexes.every((index) => theme.modelIndexes.includes(index))));
  const fullRoomResponse = await fetch(`${baseUrl}/api/rooms/${code}/players`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "Player 9" }),
  });
  assert.equal(fullRoomResponse.status, 409);
});

test("instruction themes have distinct curated model pools", () => {
  const sea = roundThemes.find((theme) => theme.prompts.includes("Create something that reminds you of the sea."));
  const space = roundThemes.find((theme) => theme.prompts.includes("Build something that's out of this world."));
  assert.ok(sea);
  assert.ok(space);
  assert.ok(sea.modelIndexes.includes(modelCatalog.findIndex((model) => model.name === "Rope Bundle")));
  assert.ok(space.modelIndexes.includes(modelCatalog.findIndex((model) => model.name === "Spring")));
  assert.notDeepEqual(sea.modelIndexes, space.modelIndexes);
  for (const theme of roundThemes) {
    assert.ok(theme.modelIndexes.length >= 10);
    assert.equal(new Set(theme.modelIndexes).size, theme.modelIndexes.length);
    assert.ok(theme.modelIndexes.every((index) => modelCatalog[index]));
  }
});

test("players joining during a round receive models from the revealed theme", async () => {
  const room = await (await fetch(`${baseUrl}/api/rooms`, { method: "POST" })).json();
  const start = await fetch(`${baseUrl}/api/rooms/${room.code}/start`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ durationMinutes: 1 }),
  });
  const { prompt } = await start.json();
  const response = await fetch(`${baseUrl}/api/rooms/${room.code}/players`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "Late arrival" }),
  });
  const player = await response.json();
  const theme = roundThemes.find((entry) => entry.prompts.includes(prompt));
  assert.equal(response.status, 201);
  assert.equal(player.modelIndexes.length, 10);
  assert.ok(player.modelIndexes.every((index) => theme.modelIndexes.includes(index)));
});

test("creates rooms, validates joins, and broadcasts connected players", async (context) => {
  const createResponse = await fetch(`${baseUrl}/api/rooms`, { method: "POST" });
  const room = await createResponse.json();
  assert.equal(createResponse.status, 201);
  assert.match(room.code, /^[A-HJ-NP-Z2-9]{6}$/);

  const qrResponse = await fetch(`${baseUrl}/api/rooms/${room.code}/qr`);
  const qrSvg = await qrResponse.text();
  assert.equal(qrResponse.status, 200);
  assert.match(qrResponse.headers.get("content-type"), /^image\/svg\+xml; charset=utf-8$/);
  assert.equal(qrResponse.headers.get("cache-control"), "no-store");
  assert.match(qrSvg, /^<svg\b/);
  assert.match(qrSvg, /<path\b/);
  assert.equal(
    qrSvg,
    await QRCode.toString(`${baseUrl}/join?code=${room.code}`, {
      type: "svg",
      errorCorrectionLevel: "M",
      margin: 2,
      width: 200,
    }),
  );
  const calibratedQrResponse = await fetch(
    `${baseUrl}/api/rooms/${room.code}/qr?markerWidthCm=8.25`,
  );
  assert.equal(calibratedQrResponse.status, 200);
  assert.equal(
    await calibratedQrResponse.text(),
    await QRCode.toString(`${baseUrl}/join?code=${room.code}&markerWidthCm=8.25`, {
      type: "svg",
      errorCorrectionLevel: "M",
      margin: 2,
      width: 200,
    }),
  );
  const invalidMarkerWidthResponse = await fetch(
    `${baseUrl}/api/rooms/${room.code}/qr?markerWidthCm=0`,
  );
  assert.equal(invalidMarkerWidthResponse.status, 400);

  const forwardedQrResponse = await fetch(`${baseUrl}/api/rooms/${room.code}/qr`, {
    headers: {
      "x-forwarded-host": "games.example",
      "x-forwarded-proto": "https",
    },
  });
  const forwardedQrSvg = await forwardedQrResponse.text();
  assert.equal(
    forwardedQrSvg,
    await QRCode.toString(`https://games.example/join?code=${room.code}`, {
      type: "svg",
      errorCorrectionLevel: "M",
      margin: 2,
      width: 200,
    }),
  );

  const missingQrResponse = await fetch(`${baseUrl}/api/rooms/NOPE00/qr`);
  assert.equal(missingQrResponse.status, 404);

  const invalidJoin = await fetch(`${baseUrl}/api/rooms/NOPE00/players`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "Tester" }),
  });
  assert.equal(invalidJoin.status, 404);

  const { socket: hostSocket, opened: hostOpened } = connectWebSocket(
    `${baseUrl.replace("http:", "ws:")}/ws?role=host&code=${room.code}`,
  );
  context.after(() => hostSocket.close());
  const hostSnapshotPromise = waitForMessage(hostSocket, (message) => message.type === "room");
  await hostOpened;
  const hostSnapshot = await hostSnapshotPromise;
  assert.equal(hostSnapshot.code, room.code);
  assert.equal(hostSnapshot.phase, "lobby");
  assert.equal(hostSnapshot.timerEndsAt, null);
  assert.deepEqual(hostSnapshot.players, []);

  const joinResponsePromise = fetch(`${baseUrl}/api/rooms/${room.code}/players`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "  Alex  " }),
  });
  const waitingRoomUpdate = waitForMessage(
    hostSocket,
    (message) => message.type === "room" && message.players.length === 1,
  );
  const joinResponse = await joinResponsePromise;
  const player = await joinResponse.json();
  assert.equal(joinResponse.status, 201);
  assert.equal(player.name, "Alex");
  assert.equal(player.modelIndexes.length, 10);
  assert.equal(player.modelIndexes[0], player.modelIndex);
  const allowedModelIndex = player.modelIndexes[0];
  const anotherAllowedModelIndex = player.modelIndexes[9];
  const unassignedModelIndex = Array.from({ length: 32 }, (_, index) => index)
    .find((index) => !player.modelIndexes.includes(index));
  assert.notEqual(unassignedModelIndex, undefined);
  const waitingRoom = await waitingRoomUpdate;
  assert.equal(waitingRoom.players[0].connected, false);
  assert.equal(waitingRoom.players[0].modelIndex, player.modelIndex);

  const { socket: playerSocket, opened: playerOpened } = connectWebSocket(
    `${baseUrl.replace("http:", "ws:")}/ws?role=player&code=${room.code}&playerId=${player.playerId}`,
  );
  context.after(() => playerSocket.close());
  const playerSnapshotPromise = waitForMessage(playerSocket, (message) => message.type === "room");
  const connectedRoomPromise = waitForMessage(
    hostSocket,
    (message) => message.type === "room" && message.players[0]?.connected === true,
  );
  await playerOpened;
  const playerSnapshot = await playerSnapshotPromise;
  const connectedRoom = await connectedRoomPromise;
  assert.equal(playerSnapshot.players[0].name, "Alex");
  assert.equal(connectedRoom.players[0].connected, true);

  const secondRoomUpdate = waitForMessage(
    hostSocket,
    (message) => message.type === "room" && message.players.length === 2,
  );
  const secondJoinResponse = await fetch(`${baseUrl}/api/rooms/${room.code}/players`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "Jamie" }),
  });
  const secondPlayer = await secondJoinResponse.json();
  const roomWithSecondPlayer = await secondRoomUpdate;
  assert.equal(secondJoinResponse.status, 201);
  assert.equal(secondPlayer.modelIndexes.length, 10);
  assert.equal(secondPlayer.modelIndexes[0], secondPlayer.modelIndex);
  assert.notEqual(secondPlayer.modelIndex, player.modelIndex);
  assert.equal(roomWithSecondPlayer.players[1].modelIndex, secondPlayer.modelIndex);
  const { socket: secondPlayerSocket, opened: secondPlayerOpened } = connectWebSocket(
    `${baseUrl.replace("http:", "ws:")}/ws?role=player&code=${room.code}&playerId=${secondPlayer.playerId}`,
  );
  context.after(() => secondPlayerSocket.close());
  const secondPlayerSnapshot = waitForMessage(secondPlayerSocket, (message) => message.type === "room");
  await secondPlayerOpened;
  const secondRoomSnapshot = await secondPlayerSnapshot;
  assert.equal(secondRoomSnapshot.players[1].modelIndex, secondPlayer.modelIndex);

  const activeRoomPromise = waitForMessage(
    hostSocket,
    (message) => message.type === "room" && message.phase === "active",
  );
  const activePlayerRoomPromise = waitForMessage(
    playerSocket,
    (message) => message.type === "room" && message.phase === "active",
  );
  const activeSecondPlayerRoomPromise = waitForMessage(
    secondPlayerSocket,
    (message) => message.type === "room" && message.phase === "active",
  );
  const startRequestedAt = Date.now();
  const invalidDuration = await fetch(`${baseUrl}/api/rooms/${room.code}/start`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ durationMinutes: 11 }),
  });
  assert.equal(invalidDuration.status, 400);
  const startResponse = await fetch(`${baseUrl}/api/rooms/${room.code}/start`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ durationMinutes: 7 }),
  });
  const started = await startResponse.json();
  const activeRoom = await activeRoomPromise;
  const activePlayerRoom = await activePlayerRoomPromise;
  const activeSecondPlayerRoom = await activeSecondPlayerRoomPromise;
  assert.equal(startResponse.status, 200);
  assert.equal(started.phase, "active");
  assert.notEqual(started.prompt, room.prompt);
  assert.equal(typeof started.prompt, "string");
  assert.ok(roundThemes.some((theme) => theme.prompts.includes(started.prompt)));
  assert.ok(started.timerEndsAt >= startRequestedAt + 1_400);
  assert.ok(started.timerEndsAt <= Date.now() + 1_500);
  assert.equal(started.durationMinutes, 7);
  assert.equal(activeRoom.durationMinutes, 7);
  assert.equal(activeRoom.prompt, started.prompt);
  assert.equal(activeRoom.timerEndsAt, started.timerEndsAt);
  assert.equal(activePlayerRoom.phase, "active");
  assert.equal(activePlayerRoom.prompt, started.prompt);
  assert.equal(activeSecondPlayerRoom.phase, "active");
  assert.equal(activeSecondPlayerRoom.prompt, started.prompt);
  const repeatedStart = await fetch(`${baseUrl}/api/rooms/${room.code}/start`, {
    method: "POST",
  });
  const repeatedStartResult = await repeatedStart.json();
  assert.equal(repeatedStart.status, 200);
  assert.equal(repeatedStartResult.prompt, started.prompt);
  assert.equal(repeatedStartResult.timerEndsAt, started.timerEndsAt);

  const saveResponse = await fetch(`${baseUrl}/api/rooms/${room.code}/contributions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      playerId: player.playerId,
      placementSpace: "player-origin",
      objects: [{
        modelIndex: allowedModelIndex,
        scale: 1.25,
        position: [1.25, 0.5, -2],
        quaternion: [0, 0.7071068, 0, 0.7071068],
      }],
    }),
  });
  assert.equal(saveResponse.status, 200);
  const lastAssignedModelSave = await fetch(`${baseUrl}/api/rooms/${room.code}/contributions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      playerId: player.playerId,
      objects: [{
        modelIndex: anotherAllowedModelIndex,
        scale: 1,
        position: [0, 0, 0],
        quaternion: [0, 0, 0, 1],
      }],
    }),
  });
  assert.equal(lastAssignedModelSave.status, 200);
  const manyObjects = Array.from({ length: 100 }, () => ({
    modelIndex: anotherAllowedModelIndex,
    scale: 1,
    position: [0, 0, 0],
    quaternion: [0, 0, 0, 1],
  }));
  const saveHundredObjects = await fetch(`${baseUrl}/api/rooms/${room.code}/contributions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ playerId: player.playerId, objects: manyObjects }),
  });
  assert.equal(saveHundredObjects.status, 200);
  const saveTooManyObjects = await fetch(`${baseUrl}/api/rooms/${room.code}/contributions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ playerId: player.playerId, objects: [...manyObjects, manyObjects[0]] }),
  });
  assert.equal(saveTooManyObjects.status, 400);
  const invalidPlacementSpaceSave = await fetch(`${baseUrl}/api/rooms/${room.code}/contributions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      playerId: player.playerId,
      placementSpace: "other-player",
      objects: [],
    }),
  });
  assert.equal(invalidPlacementSpaceSave.status, 400);
  const unassignedModelSave = await fetch(`${baseUrl}/api/rooms/${room.code}/contributions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      playerId: player.playerId,
      placementSpace: "room-marker",
      objects: [{
        modelIndex: unassignedModelIndex,
        scale: 1,
        position: [0, 0, 0],
        quaternion: [0, 0, 0, 1],
      }],
    }),
  });
  assert.equal(unassignedModelSave.status, 400);
  const saveRoomMarkerModel = await fetch(`${baseUrl}/api/rooms/${room.code}/contributions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      playerId: player.playerId,
      placementSpace: "room-marker",
      objects: [{
        modelIndex: anotherAllowedModelIndex,
        scale: 1,
        position: [0, 0, 0],
        quaternion: [0, 0, 0, 1],
      }],
    }),
  });
  assert.equal(saveRoomMarkerModel.status, 200);
  const invalidSave = await fetch(`${baseUrl}/api/rooms/${room.code}/contributions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      playerId: player.playerId,
      objects: [{
        modelIndex: 99,
        scale: 1,
        position: [0, 0, 0],
        quaternion: [0, 0, 0, 1],
      }],
    }),
  });
  assert.equal(invalidSave.status, 400);
  const unauthorizedSave = await fetch(`${baseUrl}/api/rooms/${room.code}/contributions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ playerId: "not-a-player", objects: [] }),
  });
  assert.equal(unauthorizedSave.status, 403);
  const prematureResults = await fetch(`${baseUrl}/api/rooms/${room.code}/results`);
  assert.equal(prematureResults.status, 409);
  const completedRoomPromise = waitForMessage(
    hostSocket,
    (message) => message.type === "room" && message.phase === "complete",
  );
  const completedPlayerRoomPromise = waitForMessage(
    playerSocket,
    (message) => message.type === "room" && message.phase === "complete",
  );
  const completedRoom = await completedRoomPromise;
  assert.equal(completedRoom.phase, "complete");
  assert.equal((await completedPlayerRoomPromise).phase, "complete");
  const resultResponse = await fetch(`${baseUrl}/api/rooms/${room.code}/results`);
  const result = await resultResponse.json();
  assert.equal(resultResponse.status, 200);
  assert.deepEqual(result.contributions, [{
    playerId: player.playerId,
    playerName: "Alex",
    placementSpace: "room-marker",
    objects: [{
      modelIndex: anotherAllowedModelIndex,
      scale: 1,
      position: [0, 0, 0],
      quaternion: [0, 0, 0, 1],
    }],
  }]);

  const disconnectedRoomPromise = waitForMessage(
    hostSocket,
    (message) => message.type === "room" && message.players[0]?.connected === false,
  );
  playerSocket.close();
  const disconnectedRoom = await disconnectedRoomPromise;
  assert.equal(disconnectedRoom.players[0].name, "Alex");
});
