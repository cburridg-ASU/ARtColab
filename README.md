# ARtColab

A small ARtColab connectivity prototype served by Node.js.

## Run locally

```sh
npm start
```

Then open [http://localhost:3000](http://localhost:3000).

## Try the room connection

1. Open [http://localhost:3000/host](http://localhost:3000/host) on the main screen and create a room.
2. Open [http://localhost:3000/join](http://localhost:3000/join) on a phone or another browser.
3. Measure the host QR code's displayed width and enter it in the host's **Measured QR width** field. Players should scan that QR code to join; the link includes the physical size needed for shared AR tracking.
4. Choose a round length (1–10 minutes; default: 1 minute) and select **Start session** on the host. A random creative instruction appears on the host and player screens. Players can point at the QR briefly when AR opens to establish the shared origin; it does not need to stay visible while they move around and place objects. The shared countdown appears on the host and player screens. AR exits automatically when the round ends, or players can tap **Exit AR** to return early.
5. Each player receives 10 models randomly selected from the round's themed pool, including a different starter model. Set a default size, aim at a surface, and tap **Place** to add the selected model immediately. That size stays set for new models. Up to 100 models can be placed per player. To stack one on another, aim at the top face until the placement reticle turns green; ordinary floor or wall placement will not snap onto a nearby model. Tap a placed model to select it and show its bounds, then choose **Move**, **Rotate**, or **Scale**. Select X, Y, or Z to constrain movement or rotation to that axis; scaling remains uniform. The toolbar’s **Done** action saves edits; **Reset** restores the original placement and size, and **Delete** removes the selected model.

The host can choose a 1–10 minute round before starting (default: 1 minute). Each room receives a randomly selected theme and instructional prompt, revealed when the round starts. Its themed model pool is curated for creative interpretation rather than literal matching; players receive randomized sets of 10 models with unique starters, and sets can overlap. Only those 10 models appear in a player's AR picker. Prompts and model pools can be edited in `round-themes.js`. Models are loaded on demand, normalized to a consistent starting size, and up to 100 can be placed by each player. The room allows up to eight players so starter assignments stay distinct. When QR image tracking is supported, placements are saved relative to the QR's pose, which only needs to be acquired once at the start; it can leave view during play. The displayed QR size is responsive; because browsers cannot reliably determine the screen's physical dimensions, the host can measure its width and enter it before players scan. If image tracking is unavailable, immersive AR and surface placement still work, but the result is shown approximately rather than at its original room position. Players can reopen a completed round using the QR/link; the host and players can zoom the on-screen showcase with the controls.

The selected models are served from `3DAssets/` and come from KayKit's CC0 asset packs.

On the host screen, the combined showcase appears in a themed room with a grid floor and the site background as its back wall. Drag to rotate the models or use the zoom controls to explore them.

Immersive AR requires a compatible browser and device, HTTPS, and camera permission. QR image tracking is optional: compatible devices use it to align the shared result, while other devices can still place objects on surfaces and view an approximate combined scene. The camera-preview option remains a non-shared fallback.

## Run smoke tests

```sh
npm test
```

## Deploy on Render

Create a new Render service from this repository and use the included `render.yaml` blueprint. Render installs the app and starts it with `npm start`; the server listens on Render's `PORT` environment variable.
