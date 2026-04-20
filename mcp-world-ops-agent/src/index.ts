/**
 * World Ops Agent — entrypoint.
 *
 * 1. Load config
 * 2. Connect to MCP server
 * 3. Wire state mirror to MCP events
 * 4. Start HTTP control API
 */

import { loadConfig } from "./config.js";
import { McpClient } from "./mcpClient.js";
import { StateMirror } from "./stateMirror.js";
import { JobQueue } from "./jobQueue.js";
import { HttpServer } from "./httpServer.js";
import { log, setLogLevel } from "./logger.js";

async function main(): Promise<void> {
  const config = loadConfig();

  if (process.env.LOG_LEVEL) {
    setLogLevel(process.env.LOG_LEVEL as any);
  }

  log.info("world-ops-agent starting", {
    mcpServerUrl: config.mcpServerUrl,
    httpPort: config.httpPort,
  });

  // --- MCP Client ---
  const mcpClient = new McpClient(config);

  // --- State Mirror ---
  const mirror = new StateMirror();
  mcpClient.onEvent((event) => {
    mirror.applyEvent(event);
  });

  // --- Job Queue ---
  const jobQueue = new JobQueue(config);

  // --- HTTP Server ---
  const httpServer = new HttpServer(config, mcpClient, mirror, jobQueue);
  await httpServer.start();

  // --- Connect to MCP ---
  try {
    const welcome = await mcpClient.connect();
    log.info("connected to MCP server", { sessionId: welcome.sessionId });
  } catch (err) {
    log.error("failed to connect to MCP server", { error: String(err) });
    log.info("agent will keep retrying in the background");
  }

  // --- Graceful shutdown ---
  const shutdown = async () => {
    log.info("shutting down");
    mcpClient.close();
    await httpServer.stop();
    process.exit(0);
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((err) => {
  log.error("fatal error", { error: String(err) });
  process.exit(1);
});
