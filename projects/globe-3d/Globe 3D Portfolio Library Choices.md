# Globe 3D Portfolio: Library Choices

Dec 4, 2026 · @Kevin

Use libraries for the renderer and the plumbing; build the parts you want to be judged on yourself. On a 3D project reviewers judge the instancing, the picking, the shader work and how the UI drives the scene, so that is where your own code should be.

## Use these

These are the professional standard; nobody expects you to rebuild them.

| Area | Library | Why |
| --- | --- | --- |
| Frontend core | React + TypeScript + Vite | The expected baseline |
| Frontend core | TanStack Query | Loads and caches `/api/globe-3d`; cancels requests when filters change |
| Frontend core | Zod | Validates the API responses before they reach the scene |
| Frontend core | Tailwind CSS | Styling of the panels on top of the canvas |
| 3D | three.js | The WebGL standard |
| 3D | @react-three/fiber | three.js as React components; the scene follows React state |
| 3D | @react-three/drei | `OrbitControls`, `Html` for tooltips, texture loading |
| 3D | @react-three/postprocessing | Bloom, so the points glow |
| 3D | maath | Easing for the fly-to camera animation |
| Assets | NASA Blue Marble texture | Public domain; 4k on desktop, 2k on mobile, as WebP or KTX2 |
| Backend | Fastify + pg | Already there: `apps/api/src/projects/globe-3d` |
| Development | leva, r3f-perf | Tweak values and watch draw calls; leave them out of the production build |
| Quality | Vitest | Unit tests for the maths (`latLngToVec3`, date filtering) |
| Quality | Playwright | One end-to-end test: filter a group, click a point, see the card |
| Accessibility | React Aria or Headless UI | Accessible toggles, combobox and slider in the filter panel |

## Build these yourself

This is your showcase.

- **Latitude/longitude to 3D**: the `latLngToVec3` helper, verified with a few test points in known cities
- **The points**: one `InstancedMesh` per animal group (the API already returns the observations separated by group, as column arrays), so 250,000 points stay a handful of draw calls
- **Picking**: hover and click through `instanceId`, mapped back to the observation id, then `/observations/:id` for the card
- **The atmosphere**: a Fresnel shader on a slightly larger back-side sphere with additive blending; about 20 lines of GLSL
- **The time slider**: pass the selected day as a shader uniform and hide later points in the shader, instead of rebuilding the mesh; `day` is already a plain number in the API
- **Fly-to**: animate the camera to a region from `/regions` inside `useFrame`, with `OrbitControls` disabled during the flight
- **The UI on top**: group toggles with colour legend and counts, species search with autocomplete, observation card, result count, loading and error states
- **Level of detail**: `/aggregate` cells when zoomed out or on mobile, individual points when zoomed in
- **Performance work**: `dpr={[1, 2]}`, `frameloop="demand"` while idle, typed arrays straight from the API response, no per-frame allocations

## Avoid or use with care

| Library | Risk | Advice |
| --- | --- | --- |
| react-globe.gl / globe.gl | They build your whole showcase in 20 lines | Look at them for inspiration; build your own |
| Cesium, Mapbox GL, deck.gl | Heavy, and the result is their product, not yours | Right for a real GIS application, wrong for this showcase |
| One mesh per observation | Thousands of draw calls; the frame rate collapses | Instancing or a single `Points` object |
| drei `<Stars>`, `<Sparkles>` and other stock effects | Instantly recognisable | One or two at most; the atmosphere shader should be yours |
| Redux or Zustand for everything | Overkill here | TanStack Query + URL state + a little useState; a small Zustand store only for hover/selection shared with the canvas |
| Fetching all points on every filter change | 8 MB responses and a rebuilt mesh each time | Load once, filter in the shader or by instance scale; refetch only for a new bounding box or limit |
| Anything you can't explain | Every dependency is an interview question | Only add what you can justify |

## Optional, only if justified

- **Web Worker**: for parsing the response into typed arrays or clustering on the client, if the main thread stutters during loading.
- **KTX2 / Basis textures**: smaller GPU memory than WebP; worth it once the 4k texture is in.
- **Real data**: the API serves generated observations. An import script from iNaturalist (research-grade observations, with photos and their licences) would replace the seed; keep to about one request per second and never fetch live on page load.
- **Storybook**: for the filter panel and the observation card. Strong for frontend roles, but it takes time.

## Make it count in the README

List the libraries and say why you chose each one, and what you built yourself. For example: "Used react-three-fiber for the scene graph; built the instanced point renderer, the picking, the atmosphere shader and the time filter myself."

Add measurements, such as frame rate at 50,000 and 250,000 points on desktop and on a phone, draw calls, and time from load to first frame. Reviewers value that reasoning more than the stack itself.
