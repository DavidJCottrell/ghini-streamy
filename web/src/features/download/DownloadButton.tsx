import { useState } from 'react';
import { isIos } from '../../lib/device';
import { DownloadIcon } from '../../ui/icons';
import { DownloadSheet } from './DownloadSheet';

interface Props {
  /** The film or episode. */
  id: string;
  name: string;
  /** Just the icon, for a row in a list. */
  small?: boolean;
}

/** Saves a film or episode to an iPhone. Other devices do not need it, so they do not see it. */
export function DownloadButton({ id, name, small = false }: Props) {
  const [open, setOpen] = useState(false);
  if (!isIos()) return null;
  return (
    <>
      <button
        type="button"
        className={small ? 'episode-download' : 'button'}
        aria-label={small ? `Download ${name}` : undefined}
        onClick={() => setOpen(true)}
      >
        <DownloadIcon />
        {!small && 'Download'}
      </button>
      {open && <DownloadSheet id={id} name={name} onClose={() => setOpen(false)} />}
    </>
  );
}
