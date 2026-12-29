/** Their terms ask for these exact words, with a link, wherever the votes appear. */
export function PoweredBy({ url }: { url?: string | null }) {
  return (
    <a
      className="powered-by"
      href={url ?? 'https://www.doesthedogdie.com'}
      target="_blank"
      rel="noreferrer"
      // On a swipe card, a tap here must not count as the start of a swipe.
      onPointerDown={(event) => event.stopPropagation()}
    >
      Powered by DoesTheDogDie.com
    </a>
  );
}
