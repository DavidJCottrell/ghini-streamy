import { Link } from 'react-router';
import { Empty } from '../ui/feedback';
import { links } from './links';

export function NotFoundPage() {
  return (
    <Empty title="There is nothing here">
      <Link className="button" to={links.watch}>
        Go to the home screen
      </Link>
    </Empty>
  );
}

/** Shown when the app itself breaks, or an old page asks for a part that an update has replaced. */
export function CrashPage() {
  return (
    <Empty title="Something went wrong">
      <button type="button" className="button" onClick={() => window.location.reload()}>
        Reload
      </button>
    </Empty>
  );
}
