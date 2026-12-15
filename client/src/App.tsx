import { useEffect, useState } from "react";
import type { HealthResponse } from "@chat/shared";

type Status = "checking" | "ok" | "unavailable" | "unreachable";

/**
 * Placeholder screen while the backend is built: shows whether the client can
 * reach the server, and the server its database. Replaced by the lobby and
 * chat room in milestone 5.
 */
export function App() {
  const [server, setServer] = useState<Status>("checking");
  const [database, setDatabase] = useState<Status>("checking");

  useEffect(() => {
    fetch("/api/health")
      .then((res) => res.json() as Promise<HealthResponse>)
      .then((body) => {
        setServer("ok");
        setDatabase(body.database);
      })
      .catch(() => {
        setServer("unreachable");
        setDatabase("unreachable");
      });
  }, []);

  return (
    <main>
      <h1>Chat</h1>
      <p>Server: {server}</p>
      <p>Database: {database}</p>
    </main>
  );
}
