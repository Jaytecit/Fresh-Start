import { useState } from 'react';
import type { CreatureDesign } from '../creature/types';
import { extractAssembly, insertAssembly } from '../editor/selectionOps';
import { readLibrary, writeLibrary } from '../library/libraryStore';

type Assembly = { id: string; name: string; design: CreatureDesign };
const key = 'freshstart_assemblies_v1';

export function AssemblyShelf({ body, ids, onInsert }: {
  body: CreatureDesign; ids: number[]; onInsert: (body: CreatureDesign, ids: number[]) => void;
}) {
  const [items, setItems] = useState(() => readLibrary<Assembly>(key));
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  function save() {
    try {
      const current = readLibrary<Assembly>(key, true);
      const label = name.trim();
      if (!label || !ids.length) return;
      const id = globalThis.crypto?.randomUUID?.() ?? `assembly-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
      const next = [...current, { id, name: label, design: extractAssembly(body, ids, label) }];
      writeLibrary(key, next);
      setItems(next); setName(''); setError('');
    } catch (failure) { setError(String(failure)); }
  }
  if (!ids.length && !items.length) return null;
  return <section><h3>Assemblies</h3>
    {ids.length > 0 && <div className="button-row wrap">
      <label>Assembly name <input value={name} onChange={event => setName(event.target.value)} /></label>
      <button type="button" disabled={!name.trim()} onClick={save}>Save selection</button>
    </div>}
    {items.map(item => <button key={item.id} type="button" onClick={() => {
      const result = insertAssembly(body, item.design);
      onInsert(result.design, result.newJointIds);
    }}>Insert {item.name}</button>)}
    {error && <p role="alert">{error}</p>}
  </section>;
}
