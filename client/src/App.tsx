import { useEffect, useState } from "react";
import type { HealthResponse } from "@chat/shared";

type ServerStatus = "checking" | "ok" | "unreachable";

/**
 * Placeholder screen for the scaffold milestone: proves the client can reach
 * the server through the dev proxy. Replaced by the lobby/chat room later.
 */
export function App() {
  const [status, setStatus] = useState<ServerStatus>("checking");

  useEffect(() => {
    fetch("/api/health")
      .then((res) => res.json() as Promise<HealthResponse>)
      .then((body) => setStatus(body.ok ? "ok" : "unreachable"))
      .catch(() => setStatus("unreachable"));
  }, []);

  return (
    <main>
      <h1>Chat</h1>
      <p>Server: {status}</p>
    </main>
  );
}
