import { useState } from 'react';
import { loadHoverHelpEnabled, saveHoverHelpEnabled } from '../help/hoverHelp';
import { HoverHelpProvider } from '../help/HoverHelpContext';
import { isFeatureEnabled } from '../port/featureFlags';
import { SandboxTabRail, type SandboxTab, type SandboxTabId } from './SandboxShell';
import { TutorialPanel, type TutorialJump } from './TutorialPanel';

export default function TutorialEntry({ enter }: { enter: (room: SandboxTabId, jump?: TutorialJump) => void }) {
  const [help, setHelp] = useState(loadHoverHelpEnabled);
  const combat = isFeatureEnabled('headToHead');
  const trophies = isFeatureEnabled('discoveryUi');
  const tabs: SandboxTab[] = [
    { id: 'tutorial', label: 'Tutorial', content: null }, { id: 'edit', label: 'Build', content: null },
    { id: 'train', label: 'Train', content: null }, ...(combat ? [{ id: 'h2h' as const, label: 'Combat', content: null }] : []),
    { id: 'world', label: 'Course', content: null }, { id: 'creatures', label: 'Library', content: null },
    ...(trophies ? [{ id: 'discoveries' as const, label: 'Trophies', content: null }] : []),
  ];
  return <HoverHelpProvider enabled={help}>
    <header className="topbar"><div className="brand"><h1>Solemn Sandbox</h1></div><SandboxTabRail tabs={tabs} activeTab="tutorial"
      onActiveTabChange={room => { if (room !== 'tutorial') enter(room); }} /></header>
    <main id="workspace-view" className="tutorial-entry" role="tabpanel" aria-label="Tutorial">
      <TutorialPanel onJump={jump => enter(jump.tab, jump)} canJumpH2h={combat} canJumpDiscoveries={trophies}
        hoverHelpEnabled={help} onHoverHelpChange={value => { setHelp(value); saveHoverHelpEnabled(value); }} />
    </main>
  </HoverHelpProvider>;
}
