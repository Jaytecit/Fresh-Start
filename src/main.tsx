import { lazy, StrictMode, Suspense, useState } from 'react';
import type { SandboxTabId } from './components/SandboxShell';
import type { TutorialJump } from './components/TutorialPanel';
import { createRoot } from 'react-dom/client';
import './styles.css';
import './workspace.css';

const App = lazy(() => import('./App'));
const TutorialEntry = lazy(() => import('./components/TutorialEntry'));
const WalkerReplay = lazy(() => import('./components/WalkerReplay').then(module => ({ default: module.WalkerReplay })));

function Entry() {
  const params = new URLSearchParams(location.search);
  const [target, setTarget] = useState<{ room: SandboxTabId; jump?: TutorialJump }>();
  if (params.get('experiment') === 'pipit') return <WalkerReplay />;
  if (!target && params.get('view') === 'tutorial') return <TutorialEntry enter={(room, jump) => {
    const url = new URL(location.href);
    url.searchParams.delete('view');
    history.replaceState(null, '', url);
    setTarget({ room, jump });
  }} />;
  return <App entry={target} />;
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Suspense fallback={<p role="status">Opening Solemn Sandbox…</p>}>
      <Entry />
    </Suspense>
  </StrictMode>,
);
