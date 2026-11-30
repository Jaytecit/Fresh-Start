import { useRef } from 'react';

interface Props {
  label: string;
  disabled?: boolean;
  onRead: (text: string) => void | Promise<void>;
  onError: (message: string) => void;
}

export function ImportJsonButton({ label, disabled, onRead, onError }: Props) {
  const input = useRef<HTMLInputElement>(null);
  return <>
    <button type="button" disabled={disabled} onClick={() => input.current?.click()}>{label}</button>
    <input ref={input} hidden type="file" accept=".json,application/json" aria-label={label + ' file'}
      onChange={async event => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = '';
        if (!file) return;
        try { await onRead(await file.text()); }
        catch (error) { onError(error instanceof Error ? error.message : String(error)); }
      }} />
  </>;
}
