import http from "node:http";
import { createApp } from "./app.ts";
import { config } from "./config.ts";

const server = http.createServer(createApp());

server.listen(config.port, () => {
  console.log(`[server] listening on http://localhost:${config.port}`);
});
