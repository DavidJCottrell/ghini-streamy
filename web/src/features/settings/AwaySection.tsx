import { useQuery } from '@tanstack/react-query';
import { awayQuery } from '../../api/queries';

/** Only there once the server has been added to a Tailscale network. */
export function AwaySection() {
  const { data } = useQuery(awayQuery);
  if (!data?.url) return null;

  return (
    <section>
      <h2>Away from home</h2>
      <p>Switch on Tailscale on your phone or laptop, then open this. Bookmark it before you go.</p>
      <p className="away-address">{data.url}</p>
    </section>
  );
}
