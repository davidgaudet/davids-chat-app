import { useEffect, useState } from "react";
import type { ConnectionStatus } from "../state/chat-state.ts";

/** Brief reconnects (e.g. Vercel's routine connection recycling) shouldn't flash a warning. */
const SHOW_AFTER_MS = 2_000;

/**
 * Tells the user when live updates have stopped. Shown only if a reconnect
 * takes more than a couple of seconds.
 */
export function ConnectionBanner({ status }: { status: ConnectionStatus }) {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (status !== "reconnecting") {
      setVisible(false);
      return;
    }
    const timer = setTimeout(() => setVisible(true), SHOW_AFTER_MS);
    return () => clearTimeout(timer);
  }, [status]);

  if (!visible) return null;
  return (
    <div className="connection-banner" role="status">
      Connection lost. Reconnecting… Messages you send will still be delivered.
    </div>
  );
}
