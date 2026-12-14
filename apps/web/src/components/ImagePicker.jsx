import { useRef } from 'react';
import { Button } from './ui.jsx';

const ACCEPT = 'image/jpeg,image/png,image/webp';

/** Hidden file input + button. Calls onPick(file) for one image. */
export function ImagePicker({ label, onPick, busy, disabled }) {
  const input = useRef(null);
  return (
    <>
      <input
        ref={input}
        type="file"
        accept={ACCEPT}
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file) onPick(file);
        }}
      />
      <Button variant="secondary" busy={busy} disabled={disabled} onClick={() => input.current?.click()}>
        📷 {label}
      </Button>
    </>
  );
}
