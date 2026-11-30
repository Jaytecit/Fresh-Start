import { useEffect, useMemo, useState } from 'react';
import { LibraryRecovery } from './LibraryRecovery';
import { formatPhaseClockHz } from '../brain/constants';
import type { TaskId } from '../brain/types';
import { cloneDesign, type CreatureDesign } from '../creature/types';
import type { BestEverEntry } from '../library/bestEver';
import { bodyFingerprint } from '../library/bestEver';
import type { CreaturePackage } from '../library/creaturePackages';
import { packageSkillOverride } from '../library/creaturePackages';
import {
  goalTitleForTask,
  inferSavedModelKind,
} from '../library/fileVocabulary';
import {
  bodyFpFromModel,
  designCandidatePool,
  resolveDesignForModel,
} from '../library/resolveModelDesign';
import type { SavedModel } from '../library/savedModels';
import {
  FLYING_SUBCATEGORIES,
  SKILL_CATEGORIES,
  inferSkillPlacement,
  optionLabel,
  placementKey,
  resolveSkillPlacement,
  validPlacementOptions,
  type SkillCategoryId,
  type SkillPlacement,
} from '../library/skillCategories';
import { isFeatureEnabled } from '../port/featureFlags';
import { SECRET_GOALS } from '../secrets/definitions';
import type { SecretGoalDiscovery } from '../secrets/progress';
import { CapabilityPanel } from './CapabilityPanel';
import { CreatureDesignPreview } from './CreatureDesignPreview';
import { ModelsHub } from './ModelsHub';
import { PublicCreationsHub } from './PublicCreationsHub';
import { WorkspaceStatus, type BrainStatus } from './WorkspaceStatus';
import type { describeTrainingBody } from '../library/bodySnapshot';

export type CreaturesBrowseKey = 'current' | `pkg:${string}`;

interface Props {
  currentDesign: CreatureDesign;
  packages: CreaturePackage[];
  savedModels: SavedModel[];
  bestEverList: BestEverEntry[];
  discoveries: SecretGoalDiscovery[];
  activeTask: TaskId;
  evolving: boolean;
  onOpenInEditor: (key: CreaturesBrowseKey) => void;
  onDeletePackage: (id: string) => void;
  onContinueModel: (m: SavedModel) => void;
  onRenameModel: (id: string, name: string) => void;
  onDeleteModel: (id: string) => void;
  onLoadDanceFreestyle?: (m: SavedModel) => void;
  /** C7 — open a public gallery share into the workspace. */
  onOpenPublicShare?: (id: string) => void;
  currentSkillOverride?: SkillPlacement | null;
  onSetSkillPlacement?: (
    key: CreaturesBrowseKey,
    placement: SkillPlacement | null,
  ) => void;
  workspaceBodyName: string;
  workspaceBodyState: 'draft' | 'saved' | 'empty';
  workspaceBrain: BrainStatus;
  workspaceBound: boolean;
  trainingBody: ReturnType<typeof describeTrainingBody> | null;
  onBackToSandbox: () => void;
}

function resolveBrowseDesign(
  key: CreaturesBrowseKey,
  current: CreatureDesign,
  packages: CreaturePackage[],
): { design: CreatureDesign; label: string; kind: string } | null {
  if (key === 'current') {
    return {
      design: current,
      label: current.name || 'Current',
      kind: 'Workspace',
    };
  }
  if (key.startsWith('pkg:')) {
    const pkg = packages.find((p) => p.id === key.slice('pkg:'.length));
    if (!pkg) return null;
    return {
      design: {
        ...cloneDesign(pkg.design),
        appearance: pkg.appearance,
        name: pkg.displayName,
      },
      label: pkg.displayName,
      kind: 'Saved body',
    };
  }
  return null;
}

type LibraryEntry = {
  key: CreaturesBrowseKey;
  label: string;
  kind: 'library';
  design: CreatureDesign;
  override: SkillPlacement | null;
};

function entryPlacement(entry: LibraryEntry): SkillPlacement {
  return resolveSkillPlacement(entry.design, entry.override);
}

function groupedEntries(entries: LibraryEntry[]): Map<
  SkillCategoryId,
  Map<string, LibraryEntry[]>
> {
  const groups = new Map<SkillCategoryId, Map<string, LibraryEntry[]>>();
  for (const cat of SKILL_CATEGORIES) {
    groups.set(cat.id, new Map());
  }
  for (const entry of entries) {
    const place = entryPlacement(entry);
    const bucket = groups.get(place.category);
    if (!bucket) continue;
    const sub =
      place.category === 'flying' ? place.flyingSub ?? 'glide' : '';
    const list = bucket.get(sub) ?? [];
    list.push(entry);
    bucket.set(sub, list);
  }
  return groups;
}

/** Full-bleed creature database / management room. */
export function CreaturesPanel({
  currentDesign,
  packages,
  savedModels,
  bestEverList,
  discoveries,
  activeTask,
  evolving,
  onOpenInEditor,
  onDeletePackage,
  onContinueModel,
  onRenameModel,
  onDeleteModel,
  onLoadDanceFreestyle,
  onOpenPublicShare,
  currentSkillOverride = null,
  onSetSkillPlacement,
  workspaceBodyName,
  workspaceBodyState,
  workspaceBrain,
  workspaceBound,
  trainingBody,
  onBackToSandbox,
}: Props) {
  const [browseKey, setBrowseKey] = useState<CreaturesBrowseKey>('current');
  const [browseBrainId, setBrowseBrainId] = useState<string | null>(null);
  const showBrains = isFeatureEnabled('savedModels');

  const savedBrains = useMemo(
    () =>
      showBrains
        ? savedModels.filter((m) => inferSavedModelKind(m) === 'brain')
        : [],
    [savedModels, showBrains],
  );

  useEffect(() => {
    if (!showBrains) {
      setBrowseBrainId(null);
      return;
    }
    if (browseBrainId && savedBrains.some((m) => m.id === browseBrainId)) {
      return;
    }
    setBrowseBrainId(savedBrains[0]?.id ?? null);
  }, [browseBrainId, savedBrains, showBrains]);

  const selectedBrain =
    browseBrainId != null
      ? (savedBrains.find((m) => m.id === browseBrainId) ?? null)
      : null;

  const brainPreviewDesign = useMemo(() => {
    if (!selectedBrain) return null;
    const embedded =
      selectedBrain.task === 'boxing'
        ? selectedBrain.boxingDesign
        : selectedBrain.task === 'jousting'
          ? selectedBrain.joustingDesign
          : null;
    if (embedded) return embedded;
    const pool = designCandidatePool(packages, [], currentDesign);
    return resolveDesignForModel(selectedBrain, pool);
  }, [selectedBrain, packages, currentDesign]);

  const resolved = useMemo(
    () => resolveBrowseDesign(browseKey, currentDesign, packages),
    [browseKey, currentDesign, packages],
  );

  const selectedDesign = resolved?.design ?? currentDesign;
  const selectedFp = useMemo(
    () =>
      selectedDesign.joints.length > 0
        ? bodyFingerprint(selectedDesign)
        : null,
    [selectedDesign],
  );

  const selectedName = (
    resolved?.label ??
    selectedDesign.name ??
    ''
  ).trim();

  const bodyDiscoveries = useMemo(() => {
    if (!selectedName) return [];
    const lower = selectedName.toLowerCase();
    return discoveries.filter(
      (d) => d.modelName.trim().toLowerCase() === lower,
    );
  }, [discoveries, selectedName]);

  const pkgId =
    browseKey.startsWith('pkg:') ? browseKey.slice('pkg:'.length) : null;
  const selectedPkg = pkgId
    ? packages.find((p) => p.id === pkgId) ?? null
    : null;

  const pick = (key: CreaturesBrowseKey) => setBrowseKey(key);
  const categorize = isFeatureEnabled('librarySkillCategories');

  const libraryEntries = useMemo<LibraryEntry[]>(() => {
    if (!isFeatureEnabled('creaturePackages')) return [];
    return packages.map((pkg) => ({
      key: `pkg:${pkg.id}` as const,
      label: pkg.displayName,
      kind: 'library' as const,
      design: pkg.design,
      override: packageSkillOverride(pkg),
    }));
  }, [packages]);

  const groups = useMemo(
    () => groupedEntries(libraryEntries),
    [libraryEntries],
  );

  const selectedOverride =
    browseKey === 'current'
      ? currentSkillOverride
      : selectedPkg
        ? packageSkillOverride(selectedPkg)
        : null;
  const selectedPlacement = resolveSkillPlacement(
    selectedDesign,
    selectedOverride,
  );
  const inferredPlacement = inferSkillPlacement(selectedDesign);
  const categoryOptions = validPlacementOptions(selectedDesign);

  return (
    <div className="creatures-room">
      <LibraryRecovery />
      <header className="creatures-room-header">
        <div>
          <p className="creatures-room-eyebrow">Solemn Sandbox</p>
          <h1>Library</h1>
          <p className="creatures-room-lede">
            Bodies, Brains, Trained, and Public creations. Use a body, brain, or
            trained creature; save from the Build and Train docks.
          </p>
        </div>
        <div className="creatures-room-chrome">
          <WorkspaceStatus
            compact
            bodyName={workspaceBodyName}
            bodyState={workspaceBodyState}
            brain={workspaceBrain}
            bound={workspaceBound}
            trainingBody={trainingBody}
          />
          <button type="button" onClick={onBackToSandbox}>
            Back to sandbox
          </button>
        </div>
      </header>

      <div
        className={
          showBrains
            ? 'creatures-room-body creatures-room-body--with-brains'
            : 'creatures-room-body'
        }
      >
        <aside className="creatures-picker">
          <h2>Bodies</h2>
          <div className="button-col creatures-picker-list">
            <button
              type="button"
              className={browseKey === 'current' ? 'active' : ''}
              onClick={() => pick('current')}
            >
              Workspace · {currentDesign.name || 'Untitled'}
            </button>
          </div>

          {categorize ? (
            <div className="creatures-skill-groups">
              {SKILL_CATEGORIES.map((cat) => {
                const bucket = groups.get(cat.id);
                const flying =
                  cat.id === 'flying'
                    ? FLYING_SUBCATEGORIES.map((sub) => ({
                        sub: sub.id,
                        label: sub.label,
                        items: bucket?.get(sub.id) ?? [],
                      }))
                    : [{ sub: '', label: '', items: bucket?.get('') ?? [] }];
                const total = flying.reduce((n, g) => n + g.items.length, 0);
                return (
                  <div key={cat.id} className="creatures-skill-group">
                    <h3 className="subhead" title={cat.hint}>
                      {cat.label}
                      <span className="hint muted"> · {total}</span>
                    </h3>
                    {total === 0 ? (
                      <p className="hint muted creatures-skill-empty">
                        {cat.id === 'disco'
                          ? 'Move a body here to dance with it.'
                          : 'None yet.'}
                      </p>
                    ) : cat.id === 'flying' ? (
                      flying.map((g) =>
                        g.items.length === 0 ? null : (
                          <div key={g.sub}>
                            <p className="creatures-skill-sub">{g.label}</p>
                            <div className="button-col creatures-picker-list">
                              {g.items.map((entry) => (
                                <button
                                  key={entry.key}
                                  type="button"
                                  className={
                                    browseKey === entry.key ? 'active' : ''
                                  }
                                  onClick={() => pick(entry.key)}
                                >
                                  {entry.label}
                                </button>
                              ))}
                            </div>
                          </div>
                        ),
                      )
                    ) : (
                      <div className="button-col creatures-picker-list">
                        {flying[0].items.map((entry) => (
                          <button
                            key={entry.key}
                            type="button"
                            className={browseKey === entry.key ? 'active' : ''}
                            onClick={() => pick(entry.key)}
                          >
                            {entry.label}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <>
              <h3 className="subhead">Saved</h3>
              {!isFeatureEnabled('creaturePackages') || packages.length === 0 ? (
                <p className="hint muted">No saved bodies yet.</p>
              ) : (
                <div className="button-col creatures-picker-list">
                  {packages.map((pkg) => {
                    const key = `pkg:${pkg.id}` as const;
                    return (
                      <button
                        key={pkg.id}
                        type="button"
                        className={browseKey === key ? 'active' : ''}
                        onClick={() => pick(key)}
                      >
                        {pkg.displayName}
                      </button>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </aside>

        {showBrains && (
          <aside className="creatures-picker">
            <h2>Brains</h2>
            {savedBrains.length === 0 ? (
              <p className="hint muted">No saved brains yet.</p>
            ) : (
              <div className="button-col creatures-picker-list">
                {savedBrains.map((brain) => (
                  <button
                    key={brain.id}
                    type="button"
                    className={browseBrainId === brain.id ? 'active' : ''}
                    onClick={() => setBrowseBrainId(brain.id)}
                    title={`${goalTitleForTask(brain.task)} · fit ${brain.fitness.toFixed(2)}`}
                  >
                    {brain.name}
                  </button>
                ))}
              </div>
            )}
          </aside>
        )}

        <section className="creatures-detail">
          <h2>
            {resolved?.label ?? 'Creature'}
            {resolved ? (
              <span className="hint muted"> · {resolved.kind}</span>
            ) : null}
          </h2>
          {categorize && selectedDesign.joints.length > 0 && (
            <label className="creatures-category-row">
              <span>Skill category</span>
              <select
                value={placementKey(selectedPlacement)}
                disabled={!onSetSkillPlacement}
                onChange={(e) => {
                  const next = categoryOptions.find(
                    (o) => placementKey(o) === e.target.value,
                  );
                  if (!next || !onSetSkillPlacement) return;
                  const auto = placementKey(next) === placementKey(inferredPlacement);
                  onSetSkillPlacement(browseKey, auto ? null : next);
                }}
                title="Auto from body type. Disco is manual. Only valid moves are listed."
              >
                {categoryOptions.map((opt) => (
                  <option key={placementKey(opt)} value={placementKey(opt)}>
                    {optionLabel(opt)}
                    {placementKey(opt) === placementKey(inferredPlacement)
                      ? ' · auto'
                      : ''}
                  </option>
                ))}
              </select>
            </label>
          )}
          <CreatureDesignPreview
            design={selectedDesign}
            width={420}
            height={260}
          />
          <div className="button-row wrap" style={{ marginTop: '0.55rem' }}>
            <button
              type="button"
              disabled={selectedDesign.joints.length === 0}
              onClick={() => onOpenInEditor(browseKey)}
            >
              Use body
            </button>
            {selectedPkg && (
              <button
                type="button"
                className="danger-ghost"
                onClick={() => {
                  const ok = window.confirm(
                    `Delete library creature "${selectedPkg.displayName}"?`,
                  );
                  if (!ok) return;
                  onDeletePackage(selectedPkg.id);
                  setBrowseKey('current');
                }}
              >
                Delete
              </button>
            )}
          </div>

          {selectedDesign.joints.length > 0 ? (
            <CapabilityPanel
              key={selectedFp ?? (selectedName || 'empty')}
              design={selectedDesign}
              defaultOpen
            />
          ) : (
            <p className="hint muted">No body to inspect.</p>
          )}

          {(isFeatureEnabled('discoveryUi') ||
            isFeatureEnabled('secretGoals')) && (
            <div style={{ marginTop: '0.65rem' }}>
              <h3 className="subhead">Achievements for this body</h3>
              {bodyDiscoveries.length === 0 ? (
                <p className="hint muted">
                  No trophies recorded under this name yet. Full shelves live in
                  Trophies.
                </p>
              ) : (
                <ul className="stats">
                  {bodyDiscoveries.map((d) => {
                    const def = SECRET_GOALS.find(
                      (g) => g.id === d.secretGoalId,
                    );
                    return (
                      <li key={`${d.secretGoalId}-${d.discoveredAt}`}>
                        {def?.title ?? d.secretGoalId}
                        <span className="hint muted">
                          {' '}
                          · {d.activeTask}
                          {d.generation != null ? ` · gen ${d.generation}` : ''}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          )}
        </section>

        {showBrains && (
          <section className="creatures-detail creatures-detail--brain">
            <h2>
              {selectedBrain?.name ?? 'Brain'}
              <span className="hint muted"> · Saved brain</span>
            </h2>
            {!selectedBrain ? (
              <p className="hint muted">No brain to inspect.</p>
            ) : (
              <>
                {brainPreviewDesign && brainPreviewDesign.joints.length > 0 ? (
                  <CreatureDesignPreview
                    design={brainPreviewDesign}
                    width={420}
                    height={260}
                  />
                ) : (
                  <p className="hint muted">
                    Body preview unavailable — bind by fingerprint when you use
                    this brain.
                  </p>
                )}
                <div className="button-row wrap" style={{ marginTop: '0.55rem' }}>
                  <button
                    type="button"
                    disabled={evolving}
                    onClick={() =>
                      selectedBrain.task === 'dance' && onLoadDanceFreestyle
                        ? onLoadDanceFreestyle(selectedBrain)
                        : onContinueModel(selectedBrain)
                    }
                    title={
                      selectedBrain.task === 'dance'
                        ? 'Load into Disco freestyle'
                        : 'Load brain (and matching body when found)'
                    }
                  >
                    Use brain
                  </button>
                  <button
                    type="button"
                    className="library-rename"
                    title={`Rename "${selectedBrain.name}"`}
                    onClick={() => {
                      const next = window.prompt(
                        'Rename this brain',
                        selectedBrain.name,
                      );
                      if (next == null) return;
                      const trimmed = next.trim();
                      if (!trimmed || trimmed === selectedBrain.name) return;
                      onRenameModel(selectedBrain.id, trimmed);
                    }}
                  >
                    Rename
                  </button>
                  <button
                    type="button"
                    className="danger-ghost"
                    onClick={() => {
                      const ok = window.confirm(
                        `Delete saved brain "${selectedBrain.name}"?`,
                      );
                      if (!ok) return;
                      onDeleteModel(selectedBrain.id);
                    }}
                  >
                    Delete
                  </button>
                </div>
                <ul className="stats" style={{ marginTop: '0.65rem' }}>
                  <li>Goal: {goalTitleForTask(selectedBrain.task)}</li>
                  <li>Fitness: {selectedBrain.fitness.toFixed(3)}</li>
                  <li>
                    Body:{' '}
                    {selectedBrain.designName?.trim() || 'Unknown'}
                    {selectedFp &&
                    bodyFpFromModel(selectedBrain) === selectedFp ? (
                      <span className="hint muted"> · matches selection</span>
                    ) : null}
                  </li>
                  <li>
                    Network: {selectedBrain.shape.inputCount}→
                    {selectedBrain.shape.hiddenCount}→
                    {selectedBrain.shape.outputCount}
                    <span className="hint muted">
                      {' '}
                      · {selectedBrain.shape.weightCount} weights
                    </span>
                  </li>
                  {selectedBrain.phaseClockHz != null && (
                    <li>
                      Rhythm: {formatPhaseClockHz(selectedBrain.phaseClockHz)}
                    </li>
                  )}
                  <li>
                    Saved:{' '}
                    {new Date(selectedBrain.savedAt).toLocaleString()}
                  </li>
                </ul>
              </>
            )}
          </section>
        )}

        {(isFeatureEnabled('savedModels') ||
          (isFeatureEnabled('publicCreationsLibrary') &&
            isFeatureEnabled('creatureSharing') &&
            onOpenPublicShare)) && (
          <div className="creatures-shelves">
            {isFeatureEnabled('savedModels') && (
              <section className="creatures-careers">
                <ModelsHub
                  task={activeTask}
                  savedModels={savedModels}
                  bestEverList={
                    isFeatureEnabled('bestEverLedger') ? bestEverList : []
                  }
                  evolving={evolving}
                  bodyFingerprint={selectedFp}
                  showAllBestEver={isFeatureEnabled('bestEverLedger')}
                  onContinue={onContinueModel}
                  onRename={onRenameModel}
                  onDelete={onDeleteModel}
                  onLoadDanceFreestyle={onLoadDanceFreestyle}
                />
              </section>
            )}

            {isFeatureEnabled('publicCreationsLibrary') &&
              isFeatureEnabled('creatureSharing') &&
              onOpenPublicShare && (
                <section className="creatures-careers">
                  <PublicCreationsHub
                    evolving={evolving}
                    onOpen={onOpenPublicShare}
                  />
                </section>
              )}
          </div>
        )}
      </div>
    </div>
  );
}
