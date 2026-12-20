import { testDigest, testJoinCode } from '../../../core/testing/secrets';
import * as Y from 'yjs';
import type { Project } from '../../../core/model/project';
import type { PrintDocument } from '../../../core/print/print-document';
import type { Result } from '../../../core/result';
import {
  scheduleProject,
  type Schedule,
  type SchedulingFailure,
} from '../../../core/scheduling/schedule-project';
import { describeConflicts, type ConflictDescription } from '../../plan/conflict-lines';
import {
  createSharedDocument,
  requireDocumentId,
  type DocumentId,
} from '../../../core/shared/shared-document';
import { TEST_DOCUMENT_ID, testId } from '../../../core/testing/project-builder';
import type {
  BridgeResult,
  CollaborationEvent,
  CollaborationSettings,
  CollaborationTarget,
  ExchangeKind,
  ExportedFile,
  OpenedProject,
  RecentProject,
  RelayJoined,
  RelayLinks,
  RelayReopened,
  SavedProject,
  Sharing,
  TasklaceBridge,
  PdfExport,
  LaunchCheck,
  ReleaseCheck,
  UpdateSettings,
  FileAssociation,
  OutsideRequest,
  SetupState,
  Appearance,
  FileFailure,
  ThemeAddition,
} from '../../../preload/bridge-contract';
import type { RelayOutgoing } from '../../../core/collaboration/relay/relay-member';
import english from '../../locales/en.json';
import type { Scheduler, ScheduleListener } from '../../schedule/scheduler';
import { AppState, type AppContext } from '../app-state.svelte';

export const OPENED_DOCUMENT_ID = requireDocumentId('22222222-2222-4222-8222-222222222222');
export const FRENCH_FORMAT = {
  listSeparator: ';',
  dateOrder: 'dayMonthYear',
  dateSeparator: '/',
  twelveHourClock: false,
} as const;
export const FIXED_NOW = new Date(2026, 8, 28, 10);

const SAVED: BridgeResult<SavedProject> = { ok: true, value: { localCopySaved: true } };
const NOT_ANSWERED: BridgeResult<never> = { ok: false, error: { code: 'TASK_FAILED' } };

export interface FakeBridgeControl {
  openResult: BridgeResult<OpenedProject>;
  saveResult: BridgeResult<SavedProject> | Error;
  saveAsResult: BridgeResult<SavedProject>;
  exportResult: BridgeResult<ExportedFile>;
  pdfResult: BridgeResult<PdfExport>;
  heldPdfResult: BridgeResult<ExportedFile>;
  discardResult: BridgeResult<null>;
  setAsideResult: BridgeResult<null>;
  adoptResult: BridgeResult<null>;
  recent: readonly RecentProject[] | Error | 'unreadable';
  newDocumentId: string;
  readonly calls: string[];
  readonly adopted: string[];
  readonly saved: { readonly as: boolean; readonly name: string | null }[];
  readonly openedRecent: number[];
  readonly imports: ExchangeKind[];
  readonly exports: { readonly kind: ExchangeKind; readonly text: string; readonly name: string }[];
  readonly pdfExports: { readonly document: PrintDocument; readonly name: string }[];
  readonly setAside: DocumentId[];
  readonly collaboration: FakeCollaboration;
  readonly updates: FakeUpdates;
  readonly appearance: FakeAppearance;
  readonly setup: FakeSetup;
}

export interface FakeSetup {
  stateResult: BridgeResult<SetupState>;
  finishResult: BridgeResult<FileAssociation>;
  associationResult: BridgeResult<FileAssociation>;
  outsideResults: BridgeResult<OutsideRequest | null>[];
  outsideFileResult: BridgeResult<OpenedProject>;
  listener: (() => void) | null;
  readonly requests: (readonly [string, ...unknown[]])[];
}

export interface FakeAppearance {
  shown: Appearance;
  failure: FileFailure | null;
  addResult: BridgeResult<ThemeAddition>;
  folderResult: BridgeResult<null>;
  listener: ((appearance: Appearance) => void) | null;
  systemPrefersDark: boolean;
  systemListener: ((event: { readonly matches: boolean }) => void) | null;
  readonly requests: (readonly [string, ...unknown[]])[];
}

export interface FakeUpdates {
  versionResult: BridgeResult<string>;
  settingsResult: BridgeResult<UpdateSettings>;
  setCheckResult: BridgeResult<null>;
  launchResult: BridgeResult<LaunchCheck>;
  checkNowResult: BridgeResult<ReleaseCheck>;
  releasePageResult: BridgeResult<null>;
  privacyResult: BridgeResult<null>;
  readonly requests: (readonly [string, ...unknown[]])[];
}

export interface FakeCollaboration {
  settingsResult: BridgeResult<CollaborationSettings>;
  saveSettingsResult: BridgeResult<null>;
  shareResult: BridgeResult<Sharing>;
  joinResult: BridgeResult<null>;
  stopResult: BridgeResult<null>;
  findPlansResult: BridgeResult<null>;
  openSharedResult: BridgeResult<OpenedProject>;
  copyResult: BridgeResult<null>;
  findNextHostResult: BridgeResult<null>;
  allowResult: BridgeResult<null>;
  dropResult: BridgeResult<null>;
  forgetResult: BridgeResult<null>;
  keepResult: BridgeResult<SavedProject>;
  openKeptResult: BridgeResult<OpenedProject>;
  listener: ((event: CollaborationEvent) => void) | null;
  readonly requests: (readonly [string, ...unknown[]])[];
  readonly sent: (readonly [CollaborationTarget, Uint8Array])[];
  readonly relay: FakeRelay;
}

export interface FakeRelay {
  shareResult: BridgeResult<RelayLinks>;
  joinResult: BridgeResult<RelayJoined>;
  reopenResult: BridgeResult<RelayReopened | null>;
  newLinksResult: BridgeResult<RelayLinks>;
  forgetResult: BridgeResult<null>;
  copyLinkResult: BridgeResult<null>;
  guideResult: BridgeResult<null>;
  readonly requests: (readonly [string, ...unknown[]])[];
  readonly sent: RelayOutgoing[];
}

export interface TestScheduleListener {
  readonly scheduled: (
    result: Result<Schedule, SchedulingFailure>,
    project: Project,
    description?: ConflictDescription,
  ) => void;
  readonly failed: (error: unknown) => void;
  readonly dropped: () => void;
}

export interface ManualScheduler {
  readonly listener: () => TestScheduleListener;
  readonly requests: Project[];
  automatic: boolean;
}

/** Describes a project as the main process gives it when a file is opened. */
export function openedProjectOf(
  project: Project,
  overrides: Partial<OpenedProject> = {},
): BridgeResult<OpenedProject> {
  const state = Y.encodeStateAsUpdate(createSharedDocument(project, OPENED_DOCUMENT_ID));
  return {
    ok: true,
    value: {
      state,
      documentId: OPENED_DOCUMENT_ID,
      fileName: `${project.name}.tasklace`,
      warnings: [],
      localChanges: null,
      newerLocalCopySetAside: false,
      ...overrides,
    },
  };
}

/** Builds a bridge to a fake main process whose answers a test controls, recording the requests it receives. */
export function fakeBridge(): {
  readonly bridge: TasklaceBridge;
  readonly control: FakeBridgeControl;
} {
  const control: FakeBridgeControl = {
    openResult: { ok: false, error: { code: 'CANCELLED' } },
    saveResult: SAVED,
    saveAsResult: SAVED,
    exportResult: { ok: true, value: { fileName: 'plan.json' } },
    pdfResult: { ok: true, value: { kind: 'exported', fileName: 'Thesis.pdf' } },
    heldPdfResult: { ok: true, value: { fileName: 'Thesis.pdf' } },
    discardResult: { ok: true, value: null },
    setAsideResult: { ok: true, value: null },
    adoptResult: { ok: true, value: null },
    recent: [],
    newDocumentId: TEST_DOCUMENT_ID,
    calls: [],
    adopted: [],
    saved: [],
    openedRecent: [],
    imports: [],
    exports: [],
    pdfExports: [],
    setAside: [],
    collaboration: {
      settingsResult: {
        ok: true,
        value: { name: null, port: 47_313, firewallNoticeSeen: false, relayAddress: null },
      },
      saveSettingsResult: { ok: true, value: null },
      shareResult: {
        ok: true,
        value: {
          code: testJoinCode('K7Q4MZ'),
          port: 47_313,
          addresses: ['192.168.1.24'],
          tokenDigest: testDigest('d'.repeat(64)),
        },
      },
      joinResult: { ok: true, value: null },
      stopResult: { ok: true, value: null },
      findPlansResult: { ok: true, value: null },
      openSharedResult: { ok: false, error: { code: 'TASK_FAILED' } },
      copyResult: { ok: true, value: null },
      findNextHostResult: { ok: true, value: null },
      allowResult: { ok: true, value: null },
      dropResult: { ok: true, value: null },
      forgetResult: { ok: true, value: null },
      keepResult: { ok: true, value: { localCopySaved: true } },
      openKeptResult: { ok: false, error: { code: 'CANCELLED' } },
      listener: null,
      requests: [],
      sent: [],
      relay: {
        shareResult: NOT_ANSWERED,
        joinResult: NOT_ANSWERED,
        reopenResult: { ok: true, value: null },
        newLinksResult: NOT_ANSWERED,
        forgetResult: { ok: true, value: null },
        copyLinkResult: { ok: true, value: null },
        guideResult: { ok: true, value: null },
        requests: [],
        sent: [],
      },
    },
    updates: {
      versionResult: { ok: true, value: '0.1.0' },
      settingsResult: { ok: true, value: { checkForNewVersions: true } },
      setCheckResult: { ok: true, value: null },
      launchResult: { ok: true, value: { kind: 'skipped' } },
      checkNowResult: { ok: true, value: { kind: 'latest' } },
      releasePageResult: { ok: true, value: null },
      privacyResult: { ok: true, value: null },
      requests: [],
    },
    appearance: {
      shown: {
        choice: { kind: 'official', theme: 'sand-graphite' },
        customThemes: [],
        refusedThemes: [],
        unreadThemes: 0,
        lostTheme: null,
        isFolderUnread: false,
        isChoiceUnread: false,
      },
      failure: null,
      addResult: { ok: false, error: { code: 'CANCELLED' } },
      folderResult: { ok: true, value: null },
      listener: null,
      systemPrefersDark: false,
      systemListener: null,
      requests: [],
    },
    setup: {
      stateResult: { ok: true, value: { welcome: false, association: { kind: 'unavailable' } } },
      finishResult: { ok: true, value: { kind: 'thisCopy' } },
      associationResult: { ok: true, value: { kind: 'thisCopy' } },
      outsideResults: [],
      outsideFileResult: NOT_ANSWERED,
      listener: null,
      requests: [],
    },
  };
  const { collaboration, updates, setup, appearance } = control;
  /** Records a request about the setup of this copy and answers it with a value. */
  const askedSetup = <T>(request: readonly [string, ...unknown[]], value: T): Promise<T> => {
    setup.requests.push(request);
    return Promise.resolve(value);
  };
  /** Records a request about the themes and answers it with the appearance it leads to, or the failure set. */
  const askedAppearance = (
    request: readonly [string, ...unknown[]],
    changes: Partial<Appearance> = {},
  ): Promise<BridgeResult<Appearance>> => {
    appearance.requests.push(request);
    if (appearance.failure !== null) {
      return Promise.resolve({ ok: false, error: appearance.failure });
    }
    appearance.shown = { ...appearance.shown, ...changes };
    return Promise.resolve({ ok: true, value: appearance.shown });
  };
  /** Records a request about versions and answers it with a value. */
  const askedUpdates = <T>(request: readonly [string, ...unknown[]], value: T): Promise<T> => {
    updates.requests.push(request);
    return Promise.resolve(value);
  };
  const { relay } = collaboration;
  /** Records a request about a relay and answers it with a value. */
  const askedRelay = <T>(request: readonly [string, ...unknown[]], value: T): Promise<T> => {
    relay.requests.push(request);
    return Promise.resolve(value);
  };
  /** Records a collaboration request and answers it with a value. */
  const asked = <T>(request: readonly [string, ...unknown[]], value: T): Promise<T> => {
    collaboration.requests.push(request);
    return Promise.resolve(value);
  };
  /** Records a call of the bridge and answers it with a value. */
  const called = <T>(name: string, value: T): Promise<T> => {
    control.calls.push(name);
    return Promise.resolve(value);
  };
  const bridge: TasklaceBridge = {
    regionalFormat: () => called('regionalFormat', FRENCH_FORMAT),
    newProject: () => called('newProject', control.newDocumentId),
    openProject: () => called('openProject', control.openResult),
    openRecentProject: (index) => {
      control.openedRecent.push(index);
      return called('openRecentProject', control.openResult);
    },
    recentProjects: () => {
      const { recent } = control;
      if (recent instanceof Error) {
        return Promise.reject(recent);
      }
      return called(
        'recentProjects',
        recent === 'unreadable'
          ? { ok: false, error: { code: 'READ_FAILED' } }
          : { ok: true, value: recent },
      );
    },
    importProject: (kind) => {
      control.imports.push(kind);
      return called('importProject', control.openResult);
    },
    adoptProject: (documentId) => {
      control.adopted.push(documentId);
      return called('adoptProject', control.adoptResult);
    },
    saveProject: (state) => {
      control.saved.push({ as: false, name: projectNameIn(state) });
      const { saveResult } = control;
      return saveResult instanceof Error
        ? Promise.reject(saveResult)
        : called('saveProject', saveResult);
    },
    saveProjectAs: (state) => {
      control.saved.push({ as: true, name: projectNameIn(state) });
      return called('saveProjectAs', control.saveAsResult);
    },
    exportProject: (kind, text, name) => {
      control.exports.push({ kind, text, name });
      return called('exportProject', control.exportResult);
    },
    exportPdf: (document, name) => {
      control.pdfExports.push({ document, name });
      return called('exportPdf', control.pdfResult);
    },
    saveHeldPdf: () => called('saveHeldPdf', control.heldPdfResult),
    exportLighterPdf: () => called('exportLighterPdf', control.heldPdfResult),
    discardHeldPdf: () => called('discardHeldPdf', control.discardResult),
    collaborationSettings: () => asked(['settings'], collaboration.settingsResult),
    saveCollaborationSettings: (settings) =>
      asked(['saveSettings', settings], collaboration.saveSettingsResult),
    sharePlan: (planName, hostName) =>
      asked(['share', planName, hostName], collaboration.shareResult),
    stopCollaboration: () => asked(['stop'], collaboration.stopResult),
    joinPlan: (joining) => asked(['join', joining], collaboration.joinResult),
    openSharedPlan: (state) => asked(['openShared', state], collaboration.openSharedResult),
    findPlans: (searching) => asked(['findPlans', searching], collaboration.findPlansResult),
    dropPeer: (peer) => asked(['dropPeer', peer], collaboration.dropResult),
    allowPeerToEdit: (peer) => asked(['allowPeerToEdit', peer], collaboration.allowResult),
    forgetGuests: (ids) => asked(['forgetGuests', ids], collaboration.forgetResult),
    copyJoinCode: () => asked(['copyCode'], collaboration.copyResult),
    findNextHost: (queue, planName, hostName, knownPeople) =>
      asked(
        ['findNextHost', queue, planName, hostName, knownPeople],
        collaboration.findNextHostResult,
      ),
    keepOwnChanges: (state, planName) =>
      asked(['keepOwnChanges', state, planName], collaboration.keepResult),
    openKeptChanges: () => asked(['openKeptChanges'], collaboration.openKeptResult),
    setLocalCopyAside: (documentId) => {
      control.setAside.push(documentId);
      return called('setLocalCopyAside', control.setAsideResult);
    },
    shareThroughRelay: (address) => askedRelay(['shareThroughRelay', address], relay.shareResult),
    joinByLink: (link) => askedRelay(['joinByLink', link], relay.joinResult),
    reopenSharedPlan: (documentId) =>
      askedRelay(['reopenSharedPlan', documentId], relay.reopenResult),
    makeNewLinks: () => askedRelay(['makeNewLinks'], relay.newLinksResult),
    forgetSharedPlan: () => askedRelay(['forgetSharedPlan'], relay.forgetResult),
    copyRelayLink: (kind) => askedRelay(['copyRelayLink', kind], relay.copyLinkResult),
    openGuide: () => askedRelay(['openGuide'], relay.guideResult),
    appVersion: () => askedUpdates(['appVersion'], updates.versionResult),
    openPrivacyPolicy: () => askedUpdates(['openPrivacyPolicy'], updates.privacyResult),
    updateSettings: () => askedUpdates(['updateSettings'], updates.settingsResult),
    setCheckForNewVersions: (check) =>
      askedUpdates(['setCheckForNewVersions', check], updates.setCheckResult),
    checkAtLaunch: () => askedUpdates(['checkAtLaunch'], updates.launchResult),
    checkNow: () => askedUpdates(['checkNow'], updates.checkNowResult),
    openReleasePage: (version) =>
      askedUpdates(['openReleasePage', version], updates.releasePageResult),
    takeOutsideRequest: () =>
      askedSetup(['takeOutsideRequest'], setup.outsideResults.shift() ?? { ok: true, value: null }),
    openOutsideFile: (id) => askedSetup(['openOutsideFile', id], setup.outsideFileResult),
    setupState: () => askedSetup(['setupState'], setup.stateResult),
    finishWelcome: (choices) => askedSetup(['finishWelcome', choices], setup.finishResult),
    setFileAssociation: (on) => askedSetup(['setFileAssociation', on], setup.associationResult),
    appearance: () => askedAppearance(['appearance']),
    setThemeChoice: (choice) =>
      askedAppearance(['setThemeChoice', choice], { choice, lostTheme: null }),
    addTheme: () => {
      appearance.requests.push(['addTheme']);
      return Promise.resolve(appearance.addResult);
    },
    removeTheme: (file) =>
      askedAppearance(['removeTheme', file], {
        customThemes: appearance.shown.customThemes.filter((theme) => theme.fileName !== file),
      }),
    openThemesFolder: () => {
      appearance.requests.push(['openThemesFolder']);
      return Promise.resolve(appearance.folderResult);
    },
    onOutsideRequest: (listener) => {
      setup.listener = listener;
    },
    onAppearanceChanged: (listener) => {
      appearance.listener = listener;
    },
    sendToRelay: (outgoing) => {
      relay.sent.push(outgoing);
    },
    sendToCollaboration: (to, message) => {
      collaboration.sent.push([to, message]);
    },
    onCollaborationEvent: (listener) => {
      collaboration.listener = listener;
    },
    onFlushRequested: () => undefined,
    reportStartFailure: () => undefined,
  };
  return { bridge, control };
}

/** Gives the requests the page made about a relay, leaving out the one every opened plan makes to come back to its relay. */
export function relayRequests(control: FakeBridgeControl): (readonly [string, ...unknown[]])[] {
  return control.collaboration.relay.requests.filter(([name]) => name !== 'reopenSharedPlan');
}

/** Reads the name of the project a saved state holds, or null when it holds none. */
function projectNameIn(state: Uint8Array): string | null {
  const document = new Y.Doc();
  Y.applyUpdate(document, state);
  const name: unknown = document.getMap('project').get('name');
  return typeof name === 'string' ? name : null;
}

/** Describes the conflicts of a schedule as the schedule worker does. */
function describedFor(
  result: Result<Schedule, SchedulingFailure>,
  project: Project,
): ConflictDescription {
  return describeConflicts(result.ok ? result.value : null, project);
}

/** Builds a scheduler that computes schedules at once, or only records requests when told to stop being automatic. */
export function manualScheduler(): {
  readonly create: (listener: ScheduleListener) => Scheduler;
  readonly scheduler: ManualScheduler;
} {
  let current: ScheduleListener | null = null;
  const scheduler: ManualScheduler = {
    listener: () => {
      const listener = current;
      if (listener === null) {
        throw new Error('No scheduler was created');
      }
      return {
        scheduled: (result, project, description) => {
          listener.scheduled(result, project, description ?? describedFor(result, project));
        },
        failed: listener.failed,
        dropped: listener.dropped,
      };
    },
    requests: [],
    automatic: true,
  };
  /** Creates a scheduler that records each request and answers it at once while it is automatic. */
  const create = (listener: ScheduleListener): Scheduler => {
    current = listener;
    return {
      request: (project) => {
        scheduler.requests.push(project);
        if (scheduler.automatic) {
          const result = scheduleProject(project);
          listener.scheduled(result, project, describedFor(result, project));
        }
      },
      dispose: () => undefined,
    };
  };
  return { create, scheduler };
}

/** Builds the context of the application state around a fake bridge and an immediate scheduler, with fixed identifiers and time. */
export function fakeAppContext() {
  const { bridge, control } = fakeBridge();
  const { create, scheduler } = manualScheduler();
  let nextId = 0;
  const context: AppContext = {
    bridge,
    messages: english,
    locale: 'en-US',
    createScheduler: create,
    createId: () => {
      nextId += 1;
      return testId(`id${String(nextId)}`);
    },
    now: () => FIXED_NOW,
    systemPrefersDark: {
      get matches() {
        return control.appearance.systemPrefersDark;
      },
      addEventListener: (_type, listener) => {
        control.appearance.systemListener = listener;
      },
    },
    waitForPaint: () => Promise.resolve(),
  };
  return { context, control, scheduler };
}

/** Waits one turn of the event loop, so that every pending promise callback has run. */
export async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

/** Opens a project in a new application state, with a fake bridge and a scheduler that answers at once, then lets its schedule arrive. */
export async function openedAppOf(project: Project, overrides: Partial<AppContext> = {}) {
  const fake = fakeAppContext();
  const app = new AppState({ ...fake.context, ...overrides });
  fake.control.openResult = openedProjectOf(project);
  await app.open();
  await settle();
  return { app, ...fake };
}
