import { useCallback, useEffect, useState } from 'react';
import { draftRecoveryIssues, retryDraftSave } from '../library/workspaceDraft';
import { downloadText } from '../library/jsonIO';
import { inspectLibrary, LIBRARIES, resetUnreadableLibrary, type LibraryKey } from '../library/libraryStore';

function issues() {
  return (Object.keys(LIBRARIES) as LibraryKey[]).flatMap(key => {
    const snapshot = inspectLibrary(key);
    return 'message' in snapshot ? [{ key, snapshot }] : [];
  });
}

export function LibraryRecovery() {
  const [problems, setProblems] = useState(issues);
  const [drafts, setDrafts] = useState(draftRecoveryIssues);
  const [notice, setNotice] = useState('');
  const refresh = useCallback(() => {
    setProblems(issues());
    setDrafts(draftRecoveryIssues());
  }, []);
  useEffect(() => {
    window.addEventListener('storage', refresh);
    return () => window.removeEventListener('storage', refresh);
  }, [refresh]);
  if (!problems.length && !drafts.length && !notice) return null;
  return <section aria-label="Library recovery">
    <h2>Library recovery</h2>
    {problems.map(({ key, snapshot }) => <div key={key}>
      <p>{snapshot.message}</p>
      {snapshot.raw !== undefined && <>
        <button type="button" onClick={() => downloadText(key + '.backup.json', snapshot.raw!)}>
          Download original {LIBRARIES[key]} data
        </button>
        <button type="button" onClick={() => {
          if (!window.confirm(`Reset ${LIBRARIES[key]}? This removes its original data from this browser. Download your backup first.`)) return;
          try { resetUnreadableLibrary(key, snapshot.raw!); setNotice(`${LIBRARIES[key]} reset.`); }
          catch (err) { setNotice(err instanceof Error ? err.message : String(err)); }
          setProblems(issues());
        }}>Reset {LIBRARIES[key]}</button>
      </>}
    </div>)}
    {drafts.map(({ key, name, current, replace, message }) => <div key={key}>
      <p>{message}</p>
      {typeof current === 'string' && <button type="button" onClick={() => downloadText(key + '.backup.json', current)}>
        Download original {name} data
      </button>}
      {current !== undefined && <button type="button" onClick={() => {
        if (replace && !window.confirm(`Replace the original ${name} with the current workspace? Download its backup first.`)) return;
        try { retryDraftSave(key, current); setNotice(`Current ${name} saved.`); }
        catch (error) { setNotice(error instanceof Error ? error.message : String(error)); }
        refresh();
      }}>Retry saving {name}</button>}
    </div>)}
    {(problems.length > 0 || drafts.length > 0) && <button type="button" onClick={refresh}>Check storage again</button>}
    {notice && <p role="status">{notice}</p>}
  </section>;
}
