import { useQuery } from '@tanstack/react-query';
import { serverQuery } from '../../api/queries';
import { PoweredBy } from '../warnings/PoweredBy';

export function AboutPage() {
  const server = useQuery(serverQuery);
  return (
    <div className="page narrow">
      <h1 className="title">GhiniStreamy</h1>
      {server.data && <p className="secondary">Server version {server.data.version}</p>}
      <p>Your own films and shows, on your own server.</p>
      <h2>Pictures and descriptions</h2>
      {/* This exact wording is a condition of using TMDB, and so is their logo, which is still to be added. */}
      <p>This product uses the TMDB API but is not endorsed or certified by TMDB.</p>
      <h2>Content warnings</h2>
      <p>
        The votes come from the public. <PoweredBy />
      </p>
      <h2>Lettering</h2>
      <p>Albert Sans, by the Albert Sans Project Authors, under the SIL Open Font License.</p>
    </div>
  );
}
