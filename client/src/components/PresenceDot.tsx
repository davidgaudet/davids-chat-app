/** A green (online) or grey (offline) dot, with the status spelled out for screen readers. */
export function PresenceDot({ online }: { online: boolean }) {
  return (
    <span className={`presence-dot ${online ? "online" : "offline"}`} role="img" aria-label={online ? "online" : "offline"} />
  );
}
