# Gridline Racing

A Vite and TypeScript arcade racer. Three.js renders the fullscreen garage and circuits, Rapier simulates four independently suspended wheels per car, and WebRTC carries multiplayer inputs, snapshots, and race events. Vehicle models and recorded engines load from `public/`. The garage and circuit scenery are generated locally.

## Run

Use Node.js 22.12+ or Node.js 24 and a WebGL 2 browser.

```sh
npm install
npm run dev
```

Open **http://localhost:5173**. Choose a car and paint in the garage. Open **Race setup** to change the circuit, lap count, AI field, or difficulty, then select **Start race**. The first two cars are free. Racing earns credits and saves personal best laps in the current browser profile. Browse to a locked car to see its purchase price. Settings → Driving → Unlock all cars temporarily grants access to the entire garage.

```sh
npx tsc --noEmit
npm test
npm run build
npm run preview
```

The production site is in `dist/`. The Vite development and preview servers both provide LAN signaling. A static file host supports manual exchange.

## Driving

| Action | Default |
| --- | --- |
| Accelerate / brake | W / S or ↑ / ↓ |
| Steer | A / D or ← / → |
| Reverse | Hold brake near standstill |
| Drift / nitro | Space / Left Shift |
| Shift up / down | E / Q with manual shifting enabled |
| Camera / look back | C / hold B |
| Reset / pause | R / Escape |

The gamepad uses the left stick and analog triggers. **Controls** supports key and button remapping. Settings → Input enables touch buttons or a steering pad. The pause menu freezes solo races. In a party race the field keeps running while a driver opens their menu.

At 54 km/h (34 mph) or faster, hold steering at 90% or more in either direction for about 0.2 seconds to engage the handbrake automatically. Easing off, changing direction, or dropping below 54 km/h releases automatic drift. The manual handbrake is also available at 54 km/h and above.

## Multiplayer on the same network

1. On one computer, open a terminal in the project folder with Node.js 22.12+ or 24 installed. Run `npm ci`, then `npm run dev -- --host 0.0.0.0`.
2. On that computer, open the **Local** URL printed by Vite. On other devices connected to the same Wi-Fi or Ethernet network, open the **Network** URL for the shared adapter. If the page is unreachable, allow the printed TCP port through the host firewall on the private network. For two tabs on one computer, use the **Local** URL in both.
3. Open **Multiplayer → LAN room** and leave **Online STUN** off. Enter a driver name. The host selects **Create room** and shares the four-letter code. Guests enter it under **Room code** and select **Join room**.
4. Each driver chooses a car. The host chooses the track, laps, and optional AI backfill. Each guest selects **Ready up**, then the host selects **Start race**. The countdown starts once every connected driver has loaded the grid.

The host's browser simulates the race, including car-to-car contacts. Guests send inputs over WebRTC. The `/ws-signal` WebSocket handles room discovery and connection negotiation. The room closes when the host leaves.

## Multiplayer over the internet

### Static hosting with manual exchange

Run `npm ci` and `npm run build`, then publish the contents of `dist/` to the root of an HTTPS static site. Everyone opens the same public URL and enables **Online STUN** in **Multiplayer** before exchanging codes.

1. Both drivers open **Multiplayer → Manual exchange**. The host chooses **Host a room → Generate offer** and copies the completed code to the guest.
2. The guest chooses **Join a room**, pastes the offer, selects **Generate answer**, and copies the answer back to the host.
3. The host pastes the answer and selects **Connect driver**. Wait for the guest to appear on the starting grid.
4. Repeat with a **new offer per guest**, up to seven guests. Ready up and start as above.

### Self-host four-letter room codes

1. Set up a VPS with Node.js 22.12+ or 24 and Caddy. Point your domain at the VPS and allow inbound TCP ports 80 and 443. Copy the project to `/srv/gridline` and make sure Caddy can read its `dist/` directory after the build.
2. Build the game and start the bundled signaling relay on loopback. Keep a single relay process running under a service manager such as systemd so all players share the same in-memory rooms.

   ```sh
   cd /srv/gridline
   npm ci --include=dev
   npm run build
   npm run preview -- --host 127.0.0.1 --port 5173 --strictPort
   ```

3. Add this site block to your Caddyfile, replace `race.example.com` with your domain, and reload Caddy. Caddy serves the built site over HTTPS and forwards `/ws-signal` WebSocket upgrades to the relay.

   ```caddyfile
   race.example.com {
       handle /ws-signal {
           reverse_proxy 127.0.0.1:5173
       }
       handle {
           root * /srv/gridline/dist
           file_server
       }
   }
   ```

4. Give everyone the public HTTPS URL. Use that URL even if the lobby displays a private server address. Open **Multiplayer → LAN room**, enable **Online STUN** on every device before creating or joining, then use the four-letter code as above.

Both internet setups use direct WebRTC connections. If a room appears but two players cannot connect, their networks may require a TURN relay. The current client has no TURN configuration. Browser profiles and saved progress are stored separately for each site address.

## Replace a car model

1. Export a binary glTF under `public/models/`, for example `public/models/apex.glb`. Use meters, **+Y up, −Z forward, +X right**. The car rig origin is at nominal wheel-hub height and centered on the chassis.
2. In `src/config/cars.ts`, set the car's `modelUrl` to `/models/apex.glb`. Set `normalizeModel` to fit the configured length and align the tire bottoms automatically. Disable it for an already calibrated model. Configure `chassisSize`, `wheelRadius`, and `wheelPositions` in meters for the intended physical dimensions.
3. Name the main body **Chassis** and its paintable material **Paint**. Use independent nodes **Wheel_FL**, **Wheel_FR**, **Wheel_RL**, and **Wheel_RR**, with origins at their axle centers and local X along the axle. The registry creates wheel pivots and the renderer applies suspension travel, steering, and wheel spin.
4. Use **BrakeLights** for brake-light meshes or their emissive material. Use an emissive material on **Headlights**. Add empty nodes **DriverEye**, **Exhaust_L**, and **Exhaust_R** for the cockpit camera and exhaust particles. Missing attachment nodes use configured positions. Draco decoder files are served from `public/draco/`.
5. Reload and inspect the selection in the garage. The bundled FBX cars use the wheel, material, and texture mappings in `src/assets/ImportedCar.ts`.

## Replace a track

1. Put the GLB in `public/models/` and set `modelUrl` on the corresponding definition in `src/config/tracks.ts`. Align its start line, driving direction, centerline, and elevation with the configured closed spline. For a redesigned course, update the control points, width, runoff, and obstacles there.
2. Provide a visible road and scenery, for example meshes named **DECOR_Asphalt** and **DECOR_Grandstand**. Add simplified collision meshes prefixed **COLLIDER_ROAD** and **COLLIDER_WALL**. The builder bakes world transforms into Rapier trimeshes and hides these collision meshes from rendering.
3. Keep road triangles contiguous at joins and align visual barriers with colliders. Missing road or wall collider sets use their procedural equivalents. Grid slots, ordered checkpoint planes, AI navigation, reset points, and the minimap all use the configured spline.

## Music and crash sounds

Put one menu track in `public/music/menu/`, any number of race tracks in `public/music/race/`, and short collision sounds in `public/sfx/crash/`. The menu track loops. Race music and collision clips shuffle without an immediate repeat when multiple files are available. MP3, Ogg and WAV are the most portable choices. Refresh after adding files in development, or rebuild for a static deployment. The game uses procedural audio for empty folders.

### Replace other sounds

Put MP3 or Ogg files under `public/audio/`. In `src/config/audio.ts`, set the corresponding entry's `url`, for example `engineLoop: {url: '/audio/engine.ogg'}`. Loop the engine, tire, nitro, and music clips seamlessly. Impacts, countdown, lap chimes, and UI clicks are one-shots. Browser audio unlocks on the first user gesture. Null URLs or load errors retain the procedural synth.

## Verification

`npm test` runs headless Rapier races and checks ordered gates and finishing positions on every circuit. For browser checks, run the development server, install Python Playwright and its Chromium browser, then run `python tests/browser_playtest.py all`. The suite uses two browser clients for each signaling mode. After testing keyboard driving and replicated movement, a test-only AI driver completes the laps at an accelerated simulation rate. Screenshots are written under `test-results/`.

