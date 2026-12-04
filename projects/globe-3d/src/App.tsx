import type { MicroFrontendProps } from "@portfolio/mfe-contract";
import "./index.css";

/**
 * 3D globe of animal observations — entry component exposed to the shell as `./App`.
 * Data: /api/globe-3d (see apps/api/src/projects/globe-3d/routes.ts).
 *
 * TODO:
 * - [ ] Rotating 3D Earth with texture and atmosphere glow
 * - [ ] Observations as instanced points, coloured by animal group
 * - [ ] Hover tooltip and click-to-open observation card
 * - [ ] Filters: animal group, species search, time range slider
 * - [ ] Fly-to camera animation
 * - [ ] Aggregated cells for mobile and zoomed-out views
 * - [ ] Performance pass (instancing, demand frameloop, texture sizes)
 */
export default function App(_props: MicroFrontendProps) {
  return (
    <div className="rounded-2xl border border-border bg-surface p-6">
      <h2 className="text-lg font-semibold">3D globe of animal observations</h2>
      <p className="mt-1 text-sm text-muted">Not implemented yet.</p>
    </div>
  );
}
