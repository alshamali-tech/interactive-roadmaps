/**
 * Python worker entry — runs learner Python off the main thread so a runaway
 * program can be terminated on timeout (see pythonRuntime.runPythonIsolated).
 * It calls the SAME runPythonDirect the no-Worker fallback uses, so the paths
 * cannot drift. The worker has no DOM / localStorage: learner code cannot read
 * the API keys held in the page origin.
 */
import { runPythonDirect } from './pythonRuntime';

self.onmessage = async (e: MessageEvent<{ id: number; code: string }>) => {
  const { id, code } = e.data;
  const result = await runPythonDirect(code);
  (self as unknown as Worker).postMessage({ id, out: result.out, err: result.err });
};
