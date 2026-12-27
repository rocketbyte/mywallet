import type { Server } from 'http';

/** Time open requests have to end. Kubernetes kills the process after 30 seconds. */
const GRACE_MS = 10_000;

/** Stops accepting connections and waits for open requests, up to the limit. */
export async function stopServer(server: Server, graceMs = GRACE_MS): Promise<void> {
  const deadline = setTimeout(() => server.closeAllConnections(), graceMs);
  try {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
      // Kept-alive connections without a request would hold the server open.
      server.closeIdleConnections();
    });
  } finally {
    clearTimeout(deadline);
  }
}
