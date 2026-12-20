import { join } from 'node:path';
import type { Worker } from 'node:worker_threads';
import { Bonjour } from 'bonjour-service';
import {
  app,
  BrowserWindow,
  clipboard,
  dialog,
  nativeTheme,
  net,
  protocol,
  safeStorage,
  session,
  shell,
} from 'electron';
import {
  APP_ENTRY_URL,
  APP_SCHEME,
  createAppFileServer,
  createPrintPageStore,
  isAppAddress,
} from './app-files';
import { MAX_PDF_RENDER_MILLISECONDS } from '../core/limits';
import { registerCollaborationHandlers, systemTimer } from './collaboration/collaboration-service';
import { createRelayLinkStore, vaultOf } from './collaboration/relay/relay-links';
import { registerRelayHandlers } from './collaboration/relay/relay-service';
import { mdnsOf } from './collaboration/discovery';
import { contentSecurityPolicy } from './content-security-policy';
import { flushBeforeClosing, registerFlushHandler } from './close-flush';
import { runInFileWorker, startFileWorker } from './file-worker-client';
import { createTrustCheck } from './ipc-trust';
import {
  forgetWindowProject,
  recentProjectsWritten,
  registerProjectFileHandlers,
  windowDocumentOf,
  windowProjectKind,
} from './project-files';
import { WORKING_REMOTELY_GUIDE_URL } from './external-links';
import {
  CONTENT_SECURITY_POLICY_HEADER,
  hardenContents,
  hardenSession,
  openInBrowser,
} from './security';
import { MESSAGES } from './messages';
import { IPC_CHANNELS } from '../preload/bridge-contract';
import { setApplicationIdentity } from './platform/application-identity';
import { installApplicationMenu } from './platform/application-menu';
import { keepSpellCheckingLocal } from './platform/spell-checking';
import {
  captureConsole,
  createLogFile,
  logChildProcessesGone,
  logPageMessages,
  logProcessErrors,
  logWorkerErrors,
  finishBeforeQuitting,
} from './log-file';
import { createMainWindow, createPrintWindow } from './window';
import {
  readAppearance,
  registerAppearanceHandlers,
  themeSourceOf,
} from './appearance/appearance-service';
import { themeOfChoice } from '../core/theme/theme-choice';
import { registerUpdateHandlers } from './updates/update-service';
import { createOutsideRequests, type OutsideRequests } from './outside-request';
import { createFileAssociations } from './platform/file-associations';
import { createRegistry, runRegistryTool } from './platform/registry';
import { copyPlaceOf } from './platform/this-copy';
import { registerSetupHandlers, type Setup } from './setup/setup-service';
import iconPath from '../../resources/icon.png?asset';
import { printFontsIn, registerPdfHandlers } from './pdf-export';

const developmentUrl = app.isPackaged ? null : (process.env['ELECTRON_RENDERER_URL'] ?? null);
const developmentOrigin = developmentUrl === null ? null : new URL(developmentUrl).origin;
const policy = contentSecurityPolicy(developmentUrl !== null);
const rendererRoot = join(import.meta.dirname, '../renderer');
const preloadPath = join(import.meta.dirname, '../preload/index.cjs');
const fileWorkerPath = join(import.meta.dirname, 'file-worker.js');
const EXIT_AFTER_FAILURE = 1;
const LOG_FOLDER = 'logs';
const RELAY_LINK_STORE = 'relay-links.json';
const UPDATE_SETTINGS_STORE = 'update-check.json';
const SETUP_STORE = 'setup.json';
const APPEARANCE_STORE = 'appearance.json';
const THEMES_FOLDER = 'themes';
const FILE_ICON = 'tasklace-file.ico';
const log = createLogFile(
  join(app.getPath('userData'), LOG_FOLDER),
  () => new Date(),
  reportLogFailure,
);
captureConsole(console, log);
logProcessErrors(process);
logChildProcessesGone(app);
finishBeforeQuitting(app, recentProjectsWritten, log);

protocol.registerSchemesAsPrivileged([
  { scheme: APP_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true } },
]);
app.enableSandbox();
setApplicationIdentity(process.platform, app);

const outside: OutsideRequests = createOutsideRequests();
outside.receive(process.argv);

if (app.requestSingleInstanceLock()) {
  app.on('second-instance', (_event, argv) => {
    focusFirstWindow();
    outside.receive(argv);
  });
  app.on('web-contents-created', (_event, contents) => {
    hardenContents(contents);
  });
  app.on('window-all-closed', () => {
    app.quit();
  });
  app.whenReady().then(start).catch(stop);
} else {
  app.quit();
}

/** Protects the session, serves the interface and the pages printed to PDF, answers the bridge and opens the window in the colors of the theme chosen, the window saving its project before closing. */
async function start(): Promise<void> {
  hardenSession(session.defaultSession, policy);
  keepSpellCheckingLocal(process.platform, session.defaultSession);
  const printPages = createPrintPageStore();
  protocol.handle(
    APP_SCHEME,
    createAppFileServer(rendererRoot, { [CONTENT_SECURITY_POLICY_HEADER]: policy }, printPages),
  );
  const assertTrusted = createTrustCheck((address) => isAppAddress(address, developmentOrigin));
  registerFlushHandler(assertTrusted);
  outside.answer(assertTrusted, tellOutsideRequest);
  const files = registerProjectFileHandlers({
    assertTrusted,
    runTask: (task) => runInFileWorker(createFileWorker, task),
    userDataFolder: app.getPath('userData'),
    takeOutsideFile: outside.takeFile,
  });
  const pdf = registerPdfHandlers({
    assertTrusted,
    pages: printPages,
    createPrintWindow,
    timeoutMs: MAX_PDF_RENDER_MILLISECONDS,
    runTask: (task) => runInFileWorker(createFileWorker, task),
    fonts: printFontsIn(join(rendererRoot, 'fonts')),
  });
  const collaboration = registerCollaborationHandlers({
    assertTrusted,
    userDataFolder: app.getPath('userData'),
    runTask: (task) => runInFileWorker(createFileWorker, task),
    createMdns,
    copyText: (text) => clipboard.writeText(text),
    sharesElsewhere: (sender) => relay.isSharing(sender),
    leaveElsewhere: (sender) => {
      relay.leave(sender);
    },
  });
  const relay = registerRelayHandlers({
    assertTrusted,
    runTask: (task) => runInFileWorker(createFileWorker, task),
    links: createRelayLinkStore(
      join(app.getPath('userData'), RELAY_LINK_STORE),
      vaultOf(safeStorage, process.platform),
    ),
    documentOf: windowDocumentOf,
    busyElsewhere: (sender) => collaboration.isBusy(sender),
    startTimer: systemTimer,
    offerRelayPlan: files.offerRelayPlan,
    noteRelay: files.noteRelay,
    copyText: (text) => clipboard.writeText(text),
    openGuide: () => openInBrowser(WORKING_REMOTELY_GUIDE_URL),
  });
  let setup: Setup | null = null;
  const updates = registerUpdateHandlers({
    assertTrusted,
    storePath: join(app.getPath('userData'), UPDATE_SETTINGS_STORE),
    version: app.getVersion(),
    isPackaged: app.isPackaged,
    now: () => new Date(),
    fetchReleases: (url, init) => net.fetch(url, init),
    openInBrowser,
    mayCheckAtLaunch: () => setup?.mayCheckAtLaunch() ?? Promise.resolve(false),
  });
  setup = registerSetupHandlers({
    assertTrusted,
    storePath: join(app.getPath('userData'), SETUP_STORE),
    isPackaged: app.isPackaged,
    copy: thisCopy(),
    setCheck: updates.setCheck,
  });
  const appearancePlaces = {
    storePath: join(app.getPath('userData'), APPEARANCE_STORE),
    themesFolder: join(app.getPath('userData'), THEMES_FOLDER),
  };
  registerAppearanceHandlers({
    assertTrusted,
    ...appearancePlaces,
    setThemeSource: (source) => {
      nativeTheme.themeSource = source;
    },
    otherPages: (sender) =>
      BrowserWindow.getAllWindows()
        .map((each) => each.webContents)
        .filter((contents) => contents !== sender),
    moveToTrash: (path) => shell.trashItem(path),
    openFolder: (path) => shell.openPath(path),
  });
  const { choice, customThemes } = await readAppearance(appearancePlaces);
  nativeTheme.themeSource = themeSourceOf(choice, customThemes);
  installApplicationMenu(process.platform);
  const window = createMainWindow(
    preloadPath,
    iconPath,
    themeOfChoice(choice, nativeTheme.shouldUseDarkColors, customThemes).background,
  );
  logPageMessages(window.webContents, log);
  flushBeforeClosing(
    window,
    windowProjectKind,
    (sender) => {
      forgetWindowProject(sender);
      pdf.forgetHeldPdf(sender);
      collaboration.forgetWindow(sender);
      relay.leave(sender);
    },
    (sender) => {
      collaboration.forgetWindow(sender);
      relay.leave(sender);
    },
  );
  const contents = window.webContents;
  window.once('closed', () => {
    collaboration.forgetWindow(contents);
    relay.leave(contents);
  });
  let closing = false;
  window.once('close', () => {
    closing = true;
  });
  window.loadURL(developmentUrl ?? APP_ENTRY_URL).catch((error: unknown) => {
    if (closing || window.isDestroyed()) {
      console.warn('The interface stopped loading because its window was closed:', error);
      return;
    }
    stop(error);
  });
}

/** Starts a worker for one file task, what it reports as errors going to the log. */
function createFileWorker(): Worker {
  return startFileWorker(fileWorkerPath, (stderr) => {
    logWorkerErrors(stderr, log, process.stderr);
  });
}

/** Starts the mDNS of the application, an error of its network being only logged since people can still type the address of a host. */
function createMdns(): ReturnType<
  Parameters<typeof registerCollaborationHandlers>[0]['createMdns']
> {
  const bonjour = new Bonjour(undefined, (error: unknown) => {
    console.warn('The search for shared plans on the network failed:', error);
  });
  return {
    mdns: mdnsOf(bonjour),
    destroy: () => {
      bonjour.destroy();
    },
  };
}

/** Describes the built copy of Tasklace for Windows that runs, with the registry of the current user and the files and links it may open, or returns null for any other copy. */
function thisCopy(): Parameters<typeof registerSetupHandlers>[0]['copy'] {
  const place = copyPlaceOf(process.platform, app.isPackaged, process.execPath, process.env);
  if (place === null) {
    return null;
  }
  const userDataFolder = app.getPath('userData');
  const registry = createRegistry(runRegistryTool(process.env['SystemRoot']), userDataFolder);
  const associations = createFileAssociations({
    registry,
    executable: place.executable,
    fileIcon: join(process.resourcesPath, FILE_ICON),
    userDataFolder,
  });
  return { ...place, registry, associations };
}

/** Tells the pages of every window that a file or a link arrived from outside, for the main window to take it once it runs. */
function tellOutsideRequest(): void {
  for (const window of BrowserWindow.getAllWindows()) {
    window.webContents.send(IPC_CHANNELS.outsideRequestReceived);
  }
}

/** Brings the first window forward when the application is launched a second time. */
function focusFirstWindow(): void {
  const [window] = BrowserWindow.getAllWindows();
  if (window?.isMinimized() === true) {
    window.restore();
  }
  window?.focus();
}

/** Quits after a failure while starting, telling the user in an error box and logging the cause, its windows being destroyed so that a page that does not answer cannot hold the application open. */
function stop(error: unknown): void {
  console.error('Tasklace could not start:', error);
  dialog.showErrorBox(MESSAGES.startup.failedTitle, MESSAGES.startup.failedBody);
  for (const window of BrowserWindow.getAllWindows()) {
    window.destroy();
  }
  void log.written().finally(() => {
    app.exit(EXIT_AFTER_FAILURE);
  });
}

/** Reports on the error output that the log file could not be written. */
function reportLogFailure(error: unknown): void {
  process.stderr.write(`The log file could not be written: ${String(error)}\n`);
}
