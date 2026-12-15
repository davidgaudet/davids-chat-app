import { config } from "./config.ts";
import { createServer } from "./server.ts";

// Local-development entry point: start the server on a port.
// (On Vercel, `vercel.ts` is the entry point instead.)
const server = createServer();

server.listen(config.port, () => {
  console.log(`[server] listening on http://localhost:${config.port}`);
});
