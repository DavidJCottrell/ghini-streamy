import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { client, unwrap } from '../../api/client';
import { devicesQuery, keys } from '../../api/queries';
import { relativeDay } from '../../lib/format';
import { ErrorNotice, errorMessage, Loading } from '../../ui/feedback';

export function DevicesSection() {
  const queryClient = useQueryClient();
  const devices = useQuery(devicesQuery);
  const remove = useMutation({
    mutationFn: (id: string) =>
      unwrap(client.DELETE('/api/v1/auth/devices/{id}', { params: { path: { id } } })),
    onSettled: () => queryClient.invalidateQueries({ queryKey: keys.devices }),
  });

  return (
    <section>
      <h2>Your devices</h2>
      {devices.isPending && <Loading />}
      {devices.error && <ErrorNotice error={devices.error} onRetry={() => void devices.refetch()} />}
      <ul className="list">
        {devices.data?.map((device) => (
          <li key={device.id}>
            <span>
              {device.name}
              <span className="secondary">
                {device.current ? 'This device' : `Last used ${relativeDay(device.lastSeenAt)}`}
              </span>
            </span>
            {!device.current && (
              <button
                type="button"
                className="text-button"
                aria-label={`Sign out ${device.name}`}
                disabled={remove.isPending}
                onClick={() => remove.mutate(device.id)}
              >
                Sign out
              </button>
            )}
          </li>
        ))}
      </ul>
      {remove.error && <p role="alert">{errorMessage(remove.error)}</p>}
    </section>
  );
}
