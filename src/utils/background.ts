import { waitUntil } from "@vercel/functions";

/**
 * Corre una tarea después de responder (correos, eventos de Meta) sin perderla.
 * En Vercel la función se congela al responder: `waitUntil` la mantiene viva hasta
 * que la tarea termina. En local es una promesa normal.
 */
export function inBackground(task: Promise<unknown>, label: string) {
  const safe = task.catch((error) => console.error(`${label} failed`, error));
  waitUntil(safe);
}
