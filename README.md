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
3. Scan the QR code or enter the room code and a player name.
4. Choose a round length (1–10 minutes; default: 1 minute) and select **Start session** on the host. The shared countdown appears on the host and player screens. Players can enter immersive, camera-passthrough WebXR on a compatible phone; AR exits automatically when the round ends, or players can tap **Exit AR** to return early.
5. Each player receives a different starter model. Choose a model, aim at a surface, and tap **Place model** to create a draft. Tap a placed model to select it and show its bounds; drag it on a second gesture to move it. Use the size and rotation sliders for fine adjustments (or the quick size buttons and **Rotate**-then-drag). Objects can be stacked on top of existing models. **Reset** returns it to its original placement, **Delete** removes it, and **Submit object** saves it and clears the selection so you can choose another.

The host can choose a 1–10 minute round before starting (default: 1 minute). Players each start with a different assigned model from four curated KayKit asset packs, and everyone can choose from all 32 models in the horizontally scrollable AR bar. Models are loaded on demand, normalized to a consistent starting size, and can be placed multiple times. The room allows up to eight players so initial assignments stay distinct. Object sizes, positions, and rotations are saved relative to each player's first placement, then all player starting points are aligned in the combined showcase. Phones do not share a spatial anchor, so this aligns contributions virtually but cannot guarantee the same physical spot in the room. The host and players can zoom the showcase with the on-screen controls; players can reopen it in immersive AR or use a camera preview when the browser doesn't support WebXR. The host screen includes a QR code and link so a phone can reopen a completed round later with its room code. Set `DATABASE_URL` to a PostgreSQL connection string to preserve completed rounds and results across server restarts. Without it, saved rounds remain available only until the server restarts. The Render blueprint asks for `DATABASE_URL`; provision a PostgreSQL database separately and add its internal connection string in the web service's environment settings to enable durable storage.

The selected models are served from `3DAssets/` and come from KayKit's CC0 asset packs.

The viewer requests surface hit-testing when available, but does not require it to start immersive AR. If the XR viewer supports passthrough but not hit-testing, players can still place objects in front of themselves; placement may not stay fixed to room surfaces. Immersive AR requires a compatible browser and device, HTTPS, and camera permission. The explicit camera-preview option displays the camera behind the objects but does not provide room tracking.

## Run smoke tests

```sh
npm test
```

## Deploy on Render

Create a new Render service from this repository and use the included `render.yaml` blueprint. Render installs the app and starts it with `npm start`; the server listens on Render's `PORT` environment variable.
