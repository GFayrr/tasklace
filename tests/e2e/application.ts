import { setTimeout as delay } from 'node:timers/promises';
import {
  _electron as electron,
  expect,
  test,
  type ElectronApplication,
  type Page,
} from '@playwright/test';

const START_LIMIT_MS = 30_000;
const SAVE_LIMIT_MS = 32_768;
const CLOSE_LIMIT_MS = 15_000;
const PROBE_LIMIT_MS = 1_000;
const EXIT_LIMIT_MS = 5_000;
const NO_ANSWER = 'no answer';
const CLOSED_TARGET = /closed|Target crashed/i;
const closedApplications = new WeakSet<ElectronApplication>();

/** Launches the application, with its own user data folder, more environment variables and last arguments when given, remembering when it closes, and starts recording a trace, closing it again when the trace cannot start. */
export async function launchApplication(
  userData?: string,
  environment: Readonly<Record<string, string>> = {},
  lastArguments: readonly string[] = [],
): Promise<ElectronApplication> {
  const args = [
    ...(userData === undefined ? ['.'] : ['.', `--user-data-dir=${userData}`]),
    ...lastArguments,
  ];
  const inherited = Object.entries(process.env).flatMap(([name, value]) =>
    value === undefined ? [] : [[name, value] as const],
  );
  const env = { ...Object.fromEntries(inherited), ...environment };
  const application = await electron.launch({ args, env });
  application.once('close', () => {
    closedApplications.add(application);
  });
  try {
    await application.context().tracing.start({ screenshots: true, snapshots: true });
  } catch (error) {
    await application.close();
    throw error;
  }
  return application;
}

/** Waits until the interface of a page has started, leaving room for the first launch on a slow Windows computer, which reads the whole of Electron for the first time. */
export async function expectStarted(page: Page): Promise<void> {
  await expect(page.locator('#app')).toHaveAttribute('data-started', 'true', {
    timeout: START_LIMIT_MS,
  });
}

/** Waits until the status says that everything is saved, leaving room for a save that retries its file and its local copy on a slow Windows computer. */
export async function expectAllSaved(page: Page): Promise<void> {
  await expect(page.getByRole('status').filter({ hasText: 'All changes saved' })).toBeVisible({
    timeout: SAVE_LIMIT_MS,
  });
}

/** Closes the application unless a test already closed it, answering “Do not save” to the question about a project without file, keeping the trace of a failed test, and stopping a process that does not close in time with a description of its state. */
export async function closeDiscarding(application: ElectronApplication, page: Page): Promise<void> {
  if (closedApplications.has(application)) {
    return;
  }
  const process = application.process();
  if (process.exitCode !== null || process.signalCode !== null) {
    return;
  }
  await keepTraceOfFailure(application);
  const closing = application.close();
  void page
    .getByRole('dialog', { name: 'Save this project?' })
    .getByRole('button', { name: 'Do not save' })
    .click()
    .catch(reportUnlessClosed);
  const timer = new AbortController();
  let closed: boolean;
  try {
    closed = await Promise.race([
      closing.then(() => true),
      delay(CLOSE_LIMIT_MS, false, { signal: timer.signal }),
    ]);
  } finally {
    timer.abort();
  }
  if (!closed) {
    await stopStuckApplication(application, page, closing);
  }
}

/** Describes an application that did not close, stops its process and fails the test with that description. */
async function stopStuckApplication(
  application: ElectronApplication,
  page: Page,
  closing: Promise<void>,
): Promise<never> {
  const state = await describeStuckApplication(application, page);
  closing.catch(reportUnlessClosed);
  const process = application.process();
  const exited = new Promise((resolve) => process.once('exit', resolve));
  const killed = process.kill('SIGKILL');
  await Promise.race([exited, delay(EXIT_LIMIT_MS)]);
  throw new Error(
    `The application did not close within ${String(CLOSE_LIMIT_MS)} ms (${state}); stopped=${String(killed)}`,
  );
}

/** Ignores an error that only says the page or application is already closed or its page crashed, and reports any other. */
function reportUnlessClosed(error: unknown): void {
  if (!(error instanceof Error && CLOSED_TARGET.test(error.message))) {
    console.warn('Unexpected error while closing the application:', error);
  }
}

/** Saves the trace of the current test next to its results when it failed, telling when the trace could not be kept, and stops tracing either way. */
async function keepTraceOfFailure(application: ElectronApplication): Promise<void> {
  const info = test.info();
  const failed = info.status !== info.expectedStatus;
  await application
    .context()
    .tracing.stop(failed ? { path: info.outputPath('trace.zip') } : {})
    .catch((error: unknown) => {
      if (failed) {
        console.warn('The trace of the failed test could not be kept:', error);
      }
    });
}

/** Describes what an application that does not close shows: its windows, whether the save question is open, whether its page still answers, and what keeps its main process alive when that process answers. */
async function describeStuckApplication(
  application: ElectronApplication,
  page: Page,
): Promise<string> {
  /** Waits for the answer of a probe of a stuck application, giving up after a moment. */
  const answer = (probe: Promise<unknown>) =>
    Promise.race([
      probe.then(String, (error: unknown) => `error ${String(error)}`),
      delay(PROBE_LIMIT_MS, NO_ANSWER),
    ]);
  const windows = application.windows().length;
  const prompt = await answer(page.getByRole('dialog', { name: 'Save this project?' }).isVisible());
  const pageState = await answer(page.evaluate(() => document.readyState));
  const mainState = await answer(
    application.evaluate(() => process.getActiveResourcesInfo().join(' ')),
  );
  return `windows=${String(windows)}, save question visible=${prompt}, page=${pageState}, main process holding=${mainState}`;
}
