import { cloneElement, isValidElement, useEffect, useState, type KeyboardEvent, type ReactNode } from 'react';
import { HelpTip } from './HelpTip';
import { StudioSheet } from './StudioSheet';

const TAB_TIPS: Partial<Record<SandboxTabId, string>> = {
  edit: 'Build — draw joints, bones, and muscles, or load a saved body.',
  creatures: 'Library of bodies, brains, and trained creatures. Use body, Use brain, or Use trained to load one.',
  train: 'Evolve brains, watch the pack, play the best, and save trained creatures.',
  world: 'Course — author practice grounds, obstacles, and markers.',
  h2h: 'Combat — race, boxing, or joust. Pick corners in the dock under the canvas.',
  discoveries: 'Trophies — secret goals unlocked while experimenting.',
  tutorial: 'Tutorial — optional pointers and a quick start.',
};

export type SandboxTabId =
  | 'skill'
  | 'edit'
  | 'creatures'
  | 'train'
  | 'world'
  | 'h2h'
  | 'discoveries'
  | 'tutorial';

export interface SandboxTab {
  id: SandboxTabId;
  label: string;
  content: ReactNode;
  /** Hover tip; falls back to the built-in tip for this tab id. */
  tip?: string;
}

interface Props {
  tabs: SandboxTab[];
  activeTab: SandboxTabId;
  onActiveTabChange: (id: SandboxTabId) => void;
  viewport: ReactNode;
  /** Full-width band above sidebar + viewport (Skill / Goal / Environment). */
  contextStrip?: ReactNode | null;
  contextSummary?: string;
  contextControls?: ReactNode;
  notice?: string | null;
  noticeAction?: ReactNode;
  dismissNotice?: () => void;
  /** Bottom dock laid out beneath the world canvas (Train or Course). */
  dock?: ReactNode | null;
  /** Label in the dock bar (default Train). */
  dockLabel?: string;
  /**
   * When true, tab buttons are rendered elsewhere (e.g. topbar).
   * Sidebar still shows the active panel body.
   */
  hideTabRail?: boolean;
  /** Full-bleed modes (e.g. Trophy Room) — no side menu panel. */
  hideSidebar?: boolean;
}

/** Header tab rail — place between brand and immersive toggle. */
export function SandboxTabRail({
  tabs,
  activeTab,
  onActiveTabChange,
  menuExtras,
}: {
  tabs: SandboxTab[];
  activeTab: SandboxTabId;
  onActiveTabChange: (id: SandboxTabId) => void;
  menuExtras?: ReactNode;
}) {
  const [more, setMore] = useState(false);
  const [compact, setCompact] = useState(() => matchMedia('(max-width: 880px)').matches);
  useEffect(() => {
    const query = matchMedia('(max-width: 880px)');
    const update = () => setCompact(query.matches);
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  const primaryIds: SandboxTabId[] = ['edit', 'train', 'world'];
  const others = tabs.filter(t => !primaryIds.includes(t.id));
  const focusTab = compact && !primaryIds.includes(activeTab) ? 'edit' : activeTab;
  function moveFocus(event: KeyboardEvent<HTMLElement>) {
    const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button[role="tab"]'))
      .filter(button => button.getClientRects().length > 0);
    const current = buttons.findIndex(button => button === event.target);
    if (current < 0) return;
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1
      : event.key === 'ArrowRight' ? (current + 1) % buttons.length
      : event.key === 'ArrowLeft' ? (current + buttons.length - 1) % buttons.length : -1;
    if (next < 0) return;
    event.preventDefault();
    buttons[next].focus();
    buttons[next].click();
  }
  return (
    <nav className="studio-navigation" aria-label="Workspace navigation">
    <div className="topbar-tabs" role="tablist" aria-label="Sandbox panels" onKeyDown={moveFocus}>
      {tabs.map((tab) => {
        const classes = [
          tab.id === activeTab ? 'active' : '',
          tab.id === 'tutorial' ? 'topbar-tab-tutorial' : '',
          tab.label === 'Disco' ? 'topbar-tab-disco' : '',
        ]
          .filter(Boolean)
          .join(' ');
        const tip = tab.tip ?? TAB_TIPS[tab.id];
        const btn = (
          <button
            type="button"
            role="tab"
            aria-selected={tab.id === activeTab}
            tabIndex={tab.id === focusTab ? 0 : -1}
            aria-controls="workspace-view"
            className={classes || undefined}
            onClick={() => onActiveTabChange(tab.id)}
          >
            {tab.label}
          </button>
        );
        return <span key={tab.id} className={primaryIds.includes(tab.id) ? 'nav-primary' : 'nav-secondary'}>
          {tip ? <HelpTip tip={tip}>{btn}</HelpTip> : btn}
        </span>;
      })}
    </div>
    <button className="nav-more" type="button" aria-label="More destinations" aria-haspopup="dialog" aria-expanded={more} onClick={() => setMore(true)}>
      More
    </button>
    <StudioSheet title="More destinations" open={more} onClose={() => setMore(false)}>
      <nav className="studio-destinations" aria-label="More destinations">
        {others.map(tab => <button key={tab.id} type="button" aria-current={tab.id === activeTab ? 'page' : undefined}
          onClick={() => { setMore(false); onActiveTabChange(tab.id); }}>{tab.label}</button>)}
      </nav>
      {menuExtras}
    </StudioSheet>
    </nav>
  );
}

/** B3 — left panel + optional bottom dock over the viewport. */
export function SandboxShell({
  tabs,
  activeTab,
  onActiveTabChange,
  viewport,
  contextStrip,
  contextSummary,
  contextControls,
  notice,
  noticeAction,
  dismissNotice,
  dock,
  dockLabel = 'Train',
  hideTabRail = false,
  hideSidebar = false,
}: Props) {
  const showDock = dock != null && !hideSidebar;
  const showStrip = !hideSidebar && contextStrip != null;
  const [sheet, setSheet] = useState<'setup' | 'inspector' | null>(null);
  useEffect(() => setSheet(null), [activeTab]);

  const active = tabs.find((t) => t.id === activeTab) ?? tabs[0];
  const feedback = notice && <div className="studio-notice" role="status"><p>{notice}</p>
    {noticeAction}
    <button type="button" onClick={dismissNotice}>Dismiss</button></div>;

  return (
    <div
      className={
        hideSidebar
          ? 'main sandbox-shell sandbox-shell-fullbleed'
          : 'main sandbox-shell'
      }
    >
      {showStrip && <div className="studio-context">
        <p title={contextSummary}>{contextSummary}</p>
        {contextControls}
        <button type="button" aria-haspopup="dialog" onClick={() => setSheet('setup')}>Change setup</button>
        <StudioSheet title="Workspace setup" open={sheet === 'setup'} onClose={() => setSheet(null)}>
          {feedback}
          {contextStrip}
        </StudioSheet>
      </div>}

      <div
        className={
          hideSidebar
            ? 'sandbox-shell-body sandbox-shell-body-fullbleed'
            : 'sandbox-shell-body'
        }
      >
        {!hideSidebar && !hideTabRail && (
          <aside className="sandbox-sidebar">
            {!hideTabRail && (
              <div className="tab-rail" role="tablist" aria-label="Sandbox panels">
                {tabs.map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={tab.id === active?.id}
                    className={tab.id === active?.id ? 'active' : ''}
                    onClick={() => onActiveTabChange(tab.id)}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            )}
            <div
              className="tab-panel"
              role="tabpanel"
              aria-label={active?.label ?? 'Panel'}
            >
              {active?.content}
            </div>
          </aside>
        )}

        <div id="workspace-view" role="tabpanel" aria-label={active?.label} className={hideSidebar ? 'viewport viewport-fullbleed' : 'viewport'}>
          <div className="viewport-stage">{viewport}</div>
          {showDock && (
            <div className="studio-transport" aria-label={dockLabel + ' controls'}>
              {isValidElement<{collapsed?: boolean}>(dock) && cloneElement(dock, {collapsed: true})}
              <button type="button" className="studio-inspect" aria-haspopup="dialog" onClick={() => setSheet('inspector')}>
                Inspector
              </button>
              <StudioSheet title={dockLabel + ' inspector'} open={sheet === 'inspector'} onClose={() => setSheet(null)}>
                {feedback}
                {isValidElement<{collapsed?: boolean}>(dock) && cloneElement(dock, {collapsed: false})}
                {active?.content}
              </StudioSheet>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
