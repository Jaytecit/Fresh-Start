import { useState, type ReactNode } from 'react';
import type { TaskId } from '../brain/types';
import type { BestEverEntry } from '../library/bestEver';
import { inferSavedModelKind, goalTitleForTask } from '../library/fileVocabulary';
import type { SavedModel } from '../library/savedModels';

interface Props {
  task: TaskId;
  savedModels: SavedModel[];
  bestEverList: BestEverEntry[];
  evolving: boolean;
  onContinue: (m: SavedModel) => void;
  onRename: (id: string, name: string) => void;
  onDelete: (id: string) => void;
  /** H7 — load a saved dance brain into Disco freestyle (not Free evolve). */
  onLoadDanceFreestyle?: (m: SavedModel) => void;
  /** When set, only show brains whose body fingerprint matches. */
  bodyFingerprint?: string | null;
  /** Show the full best-ever ledger (all tasks), not only the active task. */
  showAllBestEver?: boolean;
}

function promptRename(current: string): string | null {
  const next = window.prompt('Rename this trained creature', current);
  if (next == null) return null;
  const trimmed = next.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function TrainedModelRow({
  model,
  evolving,
  useLabel,
  useTitle,
  onUse,
  onRename,
  onDelete,
}: {
  model: SavedModel;
  evolving: boolean;
  useLabel: ReactNode;
  useTitle: string;
  onUse: () => void;
  onRename: (id: string, name: string) => void;
  onDelete: (id: string) => void;
}) {
  return (
    <div className="library-row">
      <button type="button" disabled={evolving} onClick={onUse} title={useTitle}>
        {useLabel}
      </button>
      <button
        type="button"
        className="library-rename"
        title={`Rename "${model.name}"`}
        onClick={() => {
          const name = promptRename(model.name);
          if (!name || name === model.name) return;
          onRename(model.id, name);
        }}
      >
        Rename
      </button>
      <button
        type="button"
        className="danger-ghost"
        aria-label={`Delete trained creature ${model.name}`}
        title={`Delete ${model.name}`}
        onClick={() => { if (window.confirm(`Delete trained creature “${model.name}” from this library?`)) onDelete(model.id); }}
      >
        ×
      </button>
    </div>
  );
}

function bodyFpFromModel(model: SavedModel): string {
  const i = model.designFingerprint.indexOf(':');
  return i >= 0 ? model.designFingerprint.slice(i + 1) : model.designFingerprint;
}

function bodyFpFromBest(entry: BestEverEntry): string {
  const i = entry.recipeFingerprint.indexOf(':');
  return i >= 0 ? entry.recipeFingerprint.slice(i + 1) : entry.recipeFingerprint;
}

/** B12 — model picker / models hub (Creatures tab). */
export function ModelsHub({
  task,
  savedModels,
  bestEverList,
  evolving,
  onContinue,
  onRename,
  onDelete,
  onLoadDanceFreestyle,
  bodyFingerprint = null,
  showAllBestEver = false,
}: Props) {
  const [selectedOnly, setSelectedOnly] = useState(false);
  const [search, setSearch] = useState('');
  const query = search.trim().toLowerCase();
  const models = savedModels.filter(m => inferSavedModelKind(m) === 'trained'
    && (!selectedOnly || !bodyFingerprint || bodyFpFromModel(m) === bodyFingerprint)
    && `${m.name} ${m.designName} ${goalTitleForTask(m.task)}`.toLowerCase().includes(query));
  const forTask = models.filter((m) => m.task === task);
  const others = models.filter(m => m.task !== task && (m.task !== 'dance' || !onLoadDanceFreestyle));
  const danceModels = models.filter((m) => m.task === 'dance');
  const best = showAllBestEver
    ? selectedOnly && bodyFingerprint
      ? bestEverList.filter((e) => bodyFpFromBest(e) === bodyFingerprint)
      : bestEverList
    : bestEverList.filter((e) => e.task === task);

  return (
    <section>
      <h2>Trained · {models.length}</h2>
      <label className="field-row">Search trained
        <input type="search" value={search} onChange={e => setSearch(e.target.value)} placeholder="Name, body or goal" />
      </label>
      {bodyFingerprint && <label><input type="checkbox" checked={selectedOnly}
        onChange={e => setSelectedOnly(e.target.checked)} /> Selected body only</label>}
      <p className="hint muted">
        {selectedOnly && bodyFingerprint
          ? 'Trained creatures bound to this body. Use trained loads body + brain + goal. Saving again overwrites the same name — rename first to keep a copy.'
          : 'Trained creatures (body + brain + goal). Use trained loads them into the workspace. Saving again overwrites the same name — rename first to keep a copy.'}
      </p>

      {best.length > 0 && (
        <>
          <h3 className="subhead">
            {showAllBestEver ? 'Best ever' : `Best ever · ${task}`}
          </h3>
          <ul className="stats">
            {best.map((e) => (
              <li key={`${e.task}-${e.recipeFingerprint}`}>
                {e.task}: {e.fitness.toFixed(3)} · {e.designName}
              </li>
            ))}
          </ul>
        </>
      )}

      <h3 className="subhead">This goal · {goalTitleForTask(task)}</h3>
      {forTask.length === 0 ? (
        <p className="hint muted">No trained creatures for this goal.</p>
      ) : (
        <div className="button-col">
          {forTask.map((m) => (
            <TrainedModelRow
              key={m.id}
              model={m}
              evolving={evolving}
              onUse={() =>
                m.task === 'dance' && onLoadDanceFreestyle
                  ? onLoadDanceFreestyle(m)
                  : onContinue(m)
              }
              useTitle={
                m.task === 'dance'
                  ? `Load into Disco freestyle · fit ${m.fitness.toFixed(3)}`
                  : `Use trained · ${m.designName} · ${m.task} · fit ${m.fitness.toFixed(3)}`
              }
              useLabel={
                <>
                  Use trained · {m.name}
                  <span className="hint muted">
                    {' '}
                    · {goalTitleForTask(m.task)} · {m.fitness.toFixed(2)}
                    {m.designName ? ` · ${m.designName}` : ''}
                  </span>
                </>
              }
              onRename={onRename}
              onDelete={onDelete}
            />
          ))}
        </div>
      )}

      {onLoadDanceFreestyle && danceModels.length > 0 && task !== 'dance' && (
        <>
          <h3 className="subhead">Dance · load into Disco</h3>
          <p className="hint muted">
            Dance brains open freestyle in Disco (not Free evolve).
          </p>
          <div className="button-col">
            {danceModels.map((m) => (
              <TrainedModelRow
                key={m.id}
                model={m}
                evolving={evolving}
                onUse={() => onLoadDanceFreestyle(m)}
                useTitle={
                  m.danceMeta
                    ? `stage ${m.danceMeta.stage} · obs v${m.danceMeta.obsPackVersion}`
                    : 'Load dance freestyle'
                }
                useLabel={
                  <>
                    {m.name}
                    <span className="hint muted">
                      {m.danceMeta ? ` · ${m.danceMeta.stage}` : ' · dance'}
                    </span>
                  </>
                }
                onRename={onRename}
                onDelete={onDelete}
              />
            ))}
          </div>
        </>
      )}

      {others.length > 0 && (
        <>
          <h3 className="subhead">Other goals</h3>
          <div className="button-col">
            {others.map((m) => (
              <TrainedModelRow
                key={m.id}
                model={m}
                evolving={evolving}
                onUse={() => onContinue(m)}
                useTitle={`Use trained · ${m.designName} · ${m.task} · fit ${m.fitness.toFixed(3)}`}
                useLabel={
                  <>
                    Use trained · {m.name}
                    <span className="hint muted">
                      {' '}
                      · {goalTitleForTask(m.task)} · {m.fitness.toFixed(2)}
                      {m.designName ? ` · ${m.designName}` : ''}
                    </span>
                  </>
                }
                onRename={onRename}
                onDelete={onDelete}
              />
            ))}
          </div>
        </>
      )}
    </section>
  );
}
