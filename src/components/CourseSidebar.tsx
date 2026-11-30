import { useState } from 'react';
import {
  deleteEnvironmentPackage,
  duplicateEnvironmentPackage,
  type EnvironmentPackage,
} from "../library/environmentPackages";
import { isFeatureEnabled } from "../port/featureFlags";
import type { EnvironmentDesign } from "../env/types";
import { checkpointOrderNeedsRepair, renumberCheckpoints } from "../env/courseAuthoring";
import { CollapsiblePanel } from "./CollapsiblePanel";
import { useCloseStudioSheet } from "./StudioSheet";

interface Props {
  envDesign: EnvironmentDesign;
  envPackages: EnvironmentPackage[];
  libraryOpen: boolean;
  onLibraryToggle: () => void;
  onCommitEnv: (
    env: EnvironmentDesign,
    opts?: { packageId?: string },
  ) => void;
  onClearSelection: () => void;
  onRefreshPackages: () => void;
  spawnOffscreen: boolean;
  onFrameSpawn: () => void;
}

/** Course mode sidebar — library of environments; tools live in the Course dock. */
export function CourseSidebar({
  envDesign,
  envPackages,
  libraryOpen,
  onLibraryToggle,
  onCommitEnv,
  onClearSelection,
  onRefreshPackages,
  spawnOffscreen,
  onFrameSpawn,
}: Props) {
  const [error, setError] = useState('');
  const closeSheet = useCloseStudioSheet();
  return (
    <div className="panel-stack">
      <section>
        {spawnOffscreen && <p className="hint" role="status">Spawn is outside the visible canvas.</p>}
        <button type="button" onClick={() => { onFrameSpawn(); closeSheet?.(); }}>Frame spawn</button>
        {checkpointOrderNeedsRepair(envDesign) && <div>
          <p className="hint">Checkpoint numbers repeat or skip a position. Repair keeps their relative order.</p>
          <button type="button" onClick={() => onCommitEnv(renumberCheckpoints(envDesign))}>Repair checkpoint order</button>
        </div>}
      </section>
      {isFeatureEnabled("environmentsRepo") ? (
        <>
          <section>
            <h2>Course</h2>
            <p className="hint muted">
              Place and resize on the canvas with the Course dock below.
              Name, theme, save, and export live in that dock. Pick the
              training course from the Skill / Goal / Environment strip
              above.
            </p>
            <p className="hint">
              {envDesign.name || "Untitled course"} · {envDesign.theme}
              {envDesign.obstacles.length > 0
                ? ` · ${envDesign.obstacles.length} obstacles`
                : ""}
              {envDesign.terrain ? " · terrain" : ""}
              {envDesign.tower ? " · tower" : ""}
            </p>
          </section>
          <CollapsiblePanel
            title="Environment library"
            open={libraryOpen}
            onToggle={onLibraryToggle}
          >
            <div className="button-col">
              {error && <p role="alert">{error}</p>}
              {envPackages.map((pkg) => (
                <div key={pkg.id} className="library-row">
                  <button
                    type="button"
                    onClick={() => {
                      onCommitEnv(pkg.environment, {
                        packageId: pkg.id,
                      });
                      onClearSelection();
                    }}
                    title={
                      pkg.source === "builtin"
                        ? "Builtin flat ground"
                        : `rev ${pkg.revision}`
                    }
                  >
                    {pkg.displayName}
                    {pkg.source === "builtin" ? " ★" : ""}
                    {pkg.environment.obstacles.length > 0
                      ? ` (${pkg.environment.obstacles.length} obst)`
                      : ""}
                    {pkg.environment.terrain ? ` · terrain` : ""}
                    {pkg.environment.tower ? ` · tower` : ""}
                  </button>
                  {pkg.source !== "builtin" && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          const result = duplicateEnvironmentPackage(pkg.id);
                          setError(result.ok ? '' : result.error);
                          if (result.ok) onRefreshPackages();
                        }}
                        title="Duplicate"
                      >
                        +
                      </button>
                      <button
                        type="button"
                        className="danger-ghost"
                        aria-label={`Delete course ${pkg.displayName}`}
                        title={`Delete ${pkg.displayName}`}
                        onClick={() => {
                          if (!window.confirm(`Delete course “${pkg.displayName}” from this library?`)) return;
                          const result = deleteEnvironmentPackage(pkg.id);
                          setError(result.ok ? '' : result.error);
                          if (result.ok) onRefreshPackages();
                        }}
                      >
                        ×
                      </button>
                    </>
                  )}
                </div>
              ))}
            </div>
          </CollapsiblePanel>
        </>
      ) : (
        <p className="hint muted">Environments disabled.</p>
      )}
    </div>
  );
}
