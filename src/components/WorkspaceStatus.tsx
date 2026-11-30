import { isUnnamedBody } from '../library/fileVocabulary';
import type { describeTrainingBody } from '../library/bodySnapshot';

export type BrainStatus =
  | { kind: 'none' }
  | { kind: 'session'; goalTitle: string; label?: string }
  | { kind: 'saved'; label: string }
  | { kind: 'mismatch'; label: string };

interface Props {
  bodyName: string;
  bodyState: 'draft' | 'saved' | 'empty';
  brain: BrainStatus;
  bound: boolean;
  trainingBody?: ReturnType<typeof describeTrainingBody> | null;
  /** Compact “Workspace: Body / Brain / Bound” for full-bleed rooms. */
  compact?: boolean;
}

/** Always-visible Body / Brain / Bound chip. */
export function WorkspaceStatus({ bodyName, bodyState, brain, bound, compact, trainingBody }: Props) {
  const bodyLabel = bodyState === 'empty' ? 'No body' : isUnnamedBody(bodyName)
    ? 'unnamed'
    : bodyName.trim() || 'unnamed';
  let brainLabel = 'none';
  if (brain.kind === 'session') brainLabel = `${brain.label || brain.goalTitle} · session`;
  else if (brain.kind === 'saved') brainLabel = `${brain.label} · saved`;
  else if (brain.kind === 'mismatch') brainLabel = brain.label;

  return (
    <div><p
      className={
        compact ? 'workspace-status workspace-status-compact' : 'workspace-status'
      }
      aria-label="Workspace files"
      title="The controller needs the sensors and actuators on the active body."
    >
      {compact && <span className="workspace-status-prefix">Workspace: </span>}
      <span>
        Body: <strong>{bodyLabel}{bodyState !== 'empty' && ` · ${bodyState}`}</strong>
      </span>
      <span className="workspace-status-sep">·</span>
      <span>
        Brain: <strong>{brainLabel}</strong>
      </span>
      <span className="workspace-status-sep">·</span>
      <span>
        {brain.kind === 'none' ? 'No controller attached' : bound ? 'Compatible with playback body' : 'Incompatible with playback body'}
      </span>
    </p>
    {brain.kind !== 'none' && <details className="studio-revision">
      <summary>Training body revision</summary>
      {trainingBody ? <>
        <p>Evaluated snapshot <code>{trainingBody.snapshotId}</code></p>
        <p>{trainingBody.source
          ? `Recorded training source: ${trainingBody.source.name} r${trainingBody.source.revision}`
          : 'The controller has no recorded source package.'}</p>
        {trainingBody.matches.length > 0 && <p>Matching local revisions: {trainingBody.matches.join(', ')}</p>}
      </> : <p>This controller has no recorded training-body snapshot.</p>}
    </details>}</div>
  );
}
