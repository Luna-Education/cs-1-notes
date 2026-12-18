// Runs a program on the Codapi server. CODAPI_URL picks the server; it
// defaults to the hosted one.
const CODAPI_URL = (process.env.CODAPI_URL || 'https://codapi.lunaghs.dev/v1').replace(/\/$/, '');

export interface RunResult {
  ok: boolean;
  stdout: string;
  stderr: string;
}

export async function runCode(sandbox: string, code: string): Promise<RunResult> {
  let res: Response;
  try {
    res = await fetch(`${CODAPI_URL}/exec`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sandbox, command: 'run', files: { '': code } }),
      signal: AbortSignal.timeout(30000),
    });
  } catch (err) {
    throw new Error(`Couldn't reach the code runner (${(err as Error).message})`);
  }
  if (!res.ok) throw new Error(`The code runner returned HTTP ${res.status}`);
  const body = (await res.json()) as Partial<RunResult>;
  return { ok: Boolean(body.ok), stdout: body.stdout || '', stderr: body.stderr || '' };
}
