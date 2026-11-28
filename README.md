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
4. Choose a round length (1–10 minutes; default: 1 minute) and select **Start session** on the host. Keep the same QR code visible throughout play and during the final AR view. The shared countdown appears on the host and player screens. Players can enter immersive WebXR on a compatible phone; AR exits automatically when the round ends, or players can tap **Exit AR** to return early.
5. Each player receives a different starter model. Choose a model, set its default size with the placement slider, aim at a surface, and tap **Place** to add it immediately. That size stays set for new models. Tap a placed model to select it and show its bounds; press and drag to move it. Use the size and rotation sliders for individual adjustments, or choose move/rotate mode before dragging. Objects can be stacked on top of existing models. The toolbar’s **Done** action saves edits; **Reset** restores the original placement and size, and **Delete** removes the selected model.

The host can choose a 1–10 minute round before starting (default: 1 minute). Players each start with a different assigned model from four curated KayKit asset packs, and everyone can choose from all 32 models in the horizontally scrollable AR bar. Models are loaded on demand, normalized to a consistent starting size, and can be placed multiple times. The room allows up to eight players so initial assignments stay distinct. Immersive placements are saved relative to the tracked host QR image, allowing phones to reconstruct the same shared scene around that marker. The displayed QR size is responsive; because browsers cannot reliably determine the screen's physical dimensions, the host should measure its width and enter it before players scan. The QR must remain visible for final immersive tracking. Combined immersive AR is unavailable if the device or browser does not support WebXR image tracking, or if any contribution was made in camera-preview mode. Players can reopen a completed round using the QR/link; the host and players can zoom the on-screen showcase with the controls.

The selected models are served from `3DAssets/` and come from KayKit's CC0 asset packs.

Immersive AR requires a compatible browser and device with WebXR image tracking, HTTPS, and camera permission. The QR image is required in both placement and final viewing; devices that cannot track it receive an explicit error. The camera-preview option remains available as a non-shared fallback, but contributions made there cannot be shown in aligned immersive AR.

## Run smoke tests

```sh
npm test
```

## Deploy on Render

Create a new Render service from this repository and use the included `render.yaml` blueprint. Render installs the app and starts it with `npm start`; the server listens on Render's `PORT` environment variable.
