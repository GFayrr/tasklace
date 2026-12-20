import { requireParticipantId } from '../core/collaboration/participants';
import { testDigest, testJoinCode } from '../core/testing/secrets';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PrintDocument } from '../core/print/print-document';
import { BRIDGE_NAME, IPC_CHANNELS, type TasklaceBridge } from './bridge-contract';
import { requireThemeFileName } from '../core/theme/theme-file';
import { requireDocumentId } from '../core/shared/shared-document';
import { MAX_FILE_PATH_LENGTH, MAX_RELAY_LINK_LENGTH } from '../core/limits';

const PRINTED: PrintDocument = {
  paper: 'a4',
  orientation: 'landscape',
  title: 'Thesis',
  pages: [[]],
};

const electron = vi.hoisted(() => ({
  exposed: new Map<string, unknown>(),
  listeners: new Map<string, (event?: unknown, value?: unknown) => void>(),
  sent: [] as unknown[][],
  invoke: vi.fn<(channel: string, ...values: unknown[]) => Promise<unknown>>(),
}));

vi.mock('electron', () => ({
  contextBridge: {
    exposeInMainWorld: (name: string, api: unknown) => {
      electron.exposed.set(name, api);
    },
  },
  ipcRenderer: {
    invoke: (channel: string, ...values: unknown[]) => electron.invoke(channel, ...values),
    on: (channel: string, listener: (event?: unknown, value?: unknown) => void) => {
      electron.listeners.set(channel, listener);
    },
    send: (channel: string, ...values: unknown[]) => {
      electron.sent.push([channel, ...values]);
    },
  },
}));

const ENDPOINT = { addresses: ['192.168.1.24'], port: 47_313 };
const DELIVERY = {
  kind: 'snapshot',
  messageId: new Uint8Array(16),
  covers: 3,
  bytes: Uint8Array.of(1),
  compressedBytes: 20,
  settled: 4,
};

const FORMAT = {
  listSeparator: ';',
  dateOrder: 'dayMonthYear',
  dateSeparator: '/',
  twelveHourClock: false,
};

/** Loads a fresh bridge script and returns what it exposes to the page. */
async function loadBridge(): Promise<TasklaceBridge> {
  vi.resetModules();
  await import('./index');
  return electron.exposed.get(BRIDGE_NAME) as TasklaceBridge;
}

/** Asks the bridge to close the window, as the main process does, and waits for its answer. */
async function requestClose(): Promise<void> {
  electron.listeners.get(IPC_CHANNELS.flushRequested)?.();
  await new Promise((resolve) => setTimeout(resolve, 0));
}

beforeEach(() => {
  electron.sent.length = 0;
  electron.invoke.mockReset();
});

afterEach(() => {
  electron.exposed.clear();
  electron.listeners.clear();
});

const APPEARANCE = {
  choice: { kind: 'official', theme: 'graphite' },
  customThemes: [],
  refusedThemes: [],
  unreadThemes: 0,
  lostTheme: null,
  isFolderUnread: false,
  isChoiceUnread: false,
};

describe('the bridge exposed to the page', () => {
  it('sends each request on its own channel with its values', async () => {
    const bridge = await loadBridge();
    electron.invoke.mockResolvedValue({ ok: true, value: null });
    const state = Uint8Array.from([1]);
    await bridge.openProject();
    await bridge.openRecentProject(2);
    await bridge.importProject('csv');
    await bridge.adoptProject(requireDocumentId('11111111-1111-4111-8111-111111111111'));
    await bridge.saveProject(state);
    await bridge.saveProjectAs(state, 'Plan');
    await bridge.keepOwnChanges(state, 'Plan');
    await bridge.openKeptChanges();
    await bridge.exportProject('json', '{}', 'Plan');
    await bridge.exportPdf(PRINTED, 'Plan');
    await bridge.saveHeldPdf();
    await bridge.exportLighterPdf();
    expect(electron.invoke.mock.calls).toEqual([
      [IPC_CHANNELS.openProject],
      [IPC_CHANNELS.openRecentProject, 2],
      [IPC_CHANNELS.importProject, 'csv'],
      [IPC_CHANNELS.adoptProject, '11111111-1111-4111-8111-111111111111'],
      [IPC_CHANNELS.saveProject, state],
      [IPC_CHANNELS.saveProjectAs, state, 'Plan'],
      [IPC_CHANNELS.keepOwnChanges, state, 'Plan'],
      [IPC_CHANNELS.openKeptChanges],
      [IPC_CHANNELS.exportProject, 'json', '{}', 'Plan'],
      [IPC_CHANNELS.exportPdf, PRINTED, 'Plan'],
      [IPC_CHANNELS.saveHeldPdf],
      [IPC_CHANNELS.exportLighterPdf],
    ]);
  });

  it('tells the main process that the page could not start', async () => {
    const bridge = await loadBridge();
    bridge.reportStartFailure();
    expect(electron.sent).toEqual([[IPC_CHANNELS.pageStartFailed]]);
  });

  it('turns an answer that is not a result into a failed task', async () => {
    const bridge = await loadBridge();
    electron.invoke.mockResolvedValue('nonsense');
    expect(await bridge.openProject()).toEqual({ ok: false, error: { code: 'TASK_FAILED' } });
  });

  it('gives simple answers their expected type', async () => {
    const bridge = await loadBridge();
    electron.invoke.mockResolvedValueOnce('11111111-1111-4111-8111-111111111111');
    expect(await bridge.newProject()).toBe('11111111-1111-4111-8111-111111111111');
  });

  it('refuses recent projects with an entry of an unexpected shape, whose positions would no longer match, or that are not a list, and passes a failure through, logging each unexpected answer', async () => {
    const bridge = await loadBridge();
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      const single = { name: 'Plan', folder: '/projects', relay: null };
      const malformed = [
        { name: 3, folder: '/projects', relay: null },
        { name: 'Other', relay: null },
        { name: 'Shared', folder: '/projects', relay: 7 },
        { name: 'Shared', folder: '/projects' },
        null,
      ];
      const refusals = [];
      for (const entry of malformed) {
        electron.invoke.mockResolvedValueOnce({ ok: true, value: [single, entry] });
        refusals.push(await bridge.recentProjects());
      }
      expect(refusals).toEqual(
        malformed.map(() => ({ ok: false, error: { code: 'TASK_FAILED' } })),
      );
      electron.invoke.mockResolvedValueOnce({ ok: true, value: single });
      expect(await bridge.recentProjects()).toEqual({ ok: false, error: { code: 'TASK_FAILED' } });
      const both = [single, { name: 'Thesis', folder: '/projects', relay: 'relay.example' }];
      electron.invoke.mockResolvedValueOnce({ ok: true, value: both });
      expect(await bridge.recentProjects()).toEqual({ ok: true, value: both });
      electron.invoke.mockResolvedValueOnce({ ok: false, error: { code: 'READ_FAILED' } });
      expect(await bridge.recentProjects()).toEqual({ ok: false, error: { code: 'READ_FAILED' } });
      electron.invoke.mockResolvedValueOnce([single]);
      expect(await bridge.recentProjects()).toEqual({ ok: false, error: { code: 'TASK_FAILED' } });
      expect(logged.mock.calls).toEqual([
        ...malformed.map((entry) => [
          'The main process sent recent projects of an unexpected shape:',
          [single, entry],
        ]),
        ['The main process sent recent projects that are not a list:', single],
        [
          `The main process answered ${IPC_CHANNELS.recentProjects} with an unexpected shape:`,
          [single],
        ],
      ]);
    } finally {
      logged.mockRestore();
    }
  });

  it('gives the regional format, refusing an answer of another shape', async () => {
    const bridge = await loadBridge();
    electron.invoke.mockResolvedValueOnce(FORMAT);
    expect(await bridge.regionalFormat()).toEqual(FORMAT);
    electron.invoke.mockResolvedValueOnce({ listSeparator: ';' });
    await expect(bridge.regionalFormat()).rejects.toThrow('Unexpected regional format');
    electron.invoke.mockResolvedValueOnce(null);
    await expect(bridge.regionalFormat()).rejects.toThrow('Unexpected regional format');
    for (const changed of [
      { listSeparator: '|' },
      { dateOrder: 'yearDayMonth' },
      { dateSeparator: ' ' },
      { twelveHourClock: 'no' },
    ]) {
      electron.invoke.mockResolvedValueOnce({ ...FORMAT, ...changed });
      await expect(bridge.regionalFormat()).rejects.toThrow('Unexpected regional format');
    }
  });
});

describe('closing the window', () => {
  it('lets the window close at once while the page has not started', async () => {
    await loadBridge();
    await requestClose();
    expect(electron.sent).toEqual([[IPC_CHANNELS.flushDone, true]]);
  });

  it('passes on the answer of the page once it has saved', async () => {
    const bridge = await loadBridge();
    bridge.onFlushRequested(() => Promise.resolve(false));
    await requestClose();
    bridge.onFlushRequested(() => Promise.resolve(true));
    await requestClose();
    expect(electron.sent).toEqual([
      [IPC_CHANNELS.flushDone, false],
      [IPC_CHANNELS.flushDone, true],
    ]);
  });

  it('keeps the window open when the page fails unexpectedly, logging why', async () => {
    const bridge = await loadBridge();
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      bridge.onFlushRequested(() => Promise.reject(new Error('page broken')));
      await requestClose();
      expect(logged).toHaveBeenCalledWith(
        'The page could not prepare to close:',
        expect.any(Error),
      );
    } finally {
      logged.mockRestore();
    }
    expect(electron.sent).toEqual([[IPC_CHANNELS.flushDone, false]]);
  });
});

describe('the shared plan through the bridge', () => {
  it('sends each collaboration request on its own channel with its values', async () => {
    const bridge = await loadBridge();
    electron.invoke.mockResolvedValue({ ok: true, value: null });
    const settings = { name: 'Léa', port: 47_313, firewallNoticeSeen: true, relayAddress: null };
    const joining = {
      address: '192.168.1.24',
      port: 47_313,
      code: testJoinCode('K7Q4MZ'),
      participantId: 'lea',
      name: 'Léa',
    };
    await bridge.collaborationSettings();
    await bridge.saveCollaborationSettings(settings);
    await bridge.sharePlan('Thesis', 'Camille', 'camille');
    await bridge.stopCollaboration();
    await bridge.joinPlan(joining);
    await bridge.openSharedPlan(Uint8Array.of(1));
    await bridge.findPlans(true);
    await bridge.dropPeer(2);
    await bridge.copyJoinCode();
    await bridge.findNextHost(
      [{ participantId: requireParticipantId('lea'), rank: 1, endpoint: null }],
      'Thesis',
      'Léa',
      [],
    );
    expect(electron.invoke.mock.calls).toEqual([
      [IPC_CHANNELS.collaborationSettings],
      [IPC_CHANNELS.saveCollaborationSettings, settings],
      [IPC_CHANNELS.sharePlan, 'Thesis', 'Camille', 'camille'],
      [IPC_CHANNELS.stopCollaboration],
      [IPC_CHANNELS.joinPlan, joining],
      [IPC_CHANNELS.openSharedPlan, Uint8Array.of(1)],
      [IPC_CHANNELS.findPlans, true],
      [IPC_CHANNELS.dropPeer, 2],
      [IPC_CHANNELS.copyJoinCode],
      [
        IPC_CHANNELS.findNextHost,
        [{ participantId: requireParticipantId('lea'), rank: 1, endpoint: null }],
        'Thesis',
        'Léa',
        [],
      ],
    ]);
  });

  it('sends each request about a relay on its own channel with its values', async () => {
    const bridge = await loadBridge();
    electron.invoke.mockResolvedValue({ ok: true, value: null });
    const documentId = requireDocumentId('8a1d2f3c-4b5e-4f60-8a7b-9c0d1e2f3a4b');
    await bridge.shareThroughRelay('wss://relay.example.org');
    await bridge.joinByLink('tasklace://relay.example.org/#v1.key');
    await bridge.reopenSharedPlan(documentId);
    await bridge.makeNewLinks();
    await bridge.copyRelayLink('view');
    await bridge.openGuide();
    const outgoing = { kind: 'presence', bytes: Uint8Array.of(1) } as const;
    bridge.sendToRelay(outgoing);
    expect([electron.invoke.mock.calls, electron.sent]).toEqual([
      [
        [IPC_CHANNELS.shareThroughRelay, 'wss://relay.example.org'],
        [IPC_CHANNELS.joinByLink, 'tasklace://relay.example.org/#v1.key'],
        [IPC_CHANNELS.reopenSharedPlan, documentId],
        [IPC_CHANNELS.makeNewLinks],
        [IPC_CHANNELS.copyRelayLink, 'view'],
        [IPC_CHANNELS.openGuide],
      ],
      [[IPC_CHANNELS.relaySend, outgoing]],
    ]);
  });

  it('sends each request about versions on its own channel with its values', async () => {
    const bridge = await loadBridge();
    electron.invoke.mockResolvedValue({ ok: true, value: null });
    await bridge.setCheckForNewVersions(false);
    await bridge.openReleasePage('0.2.0');
    await bridge.openPrivacyPolicy();
    expect(electron.invoke.mock.calls).toEqual([
      [IPC_CHANNELS.setCheckForNewVersions, false],
      [IPC_CHANNELS.openReleasePage, '0.2.0'],
      [IPC_CHANNELS.openPrivacyPolicy],
    ]);
  });

  it('passes on a version, its settings and the results of checks of the expected shape', async () => {
    const bridge = await loadBridge();
    const answers = new Map<string, unknown>([
      [IPC_CHANNELS.appVersion, { ok: true, value: '0.1.0' }],
      [IPC_CHANNELS.updateSettings, { ok: true, value: { checkForNewVersions: false } }],
      [IPC_CHANNELS.checkAtLaunch, { ok: true, value: { kind: 'skipped' } }],
      [IPC_CHANNELS.checkNow, { ok: true, value: { kind: 'newer', version: '0.2.0' } }],
    ]);
    electron.invoke.mockImplementation((channel) => Promise.resolve(answers.get(channel)));
    expect([
      await bridge.appVersion(),
      await bridge.updateSettings(),
      await bridge.checkAtLaunch(),
      await bridge.checkNow(),
    ]).toEqual([...answers.values()]);
    for (const value of [{ kind: 'latest' }, { kind: 'failed' }]) {
      answers.set(IPC_CHANNELS.checkNow, { ok: true, value });
      expect(await bridge.checkNow()).toEqual({ ok: true, value });
    }
  });

  it('refuses a version, settings or results of another shape, logging them, and passes a failure through', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const bridge = await loadBridge();
    const failed = { ok: false, error: { code: 'TASK_FAILED' } };
    const answers = new Map<string, unknown>([
      [IPC_CHANNELS.appVersion, { ok: true, value: 'latest' }],
      [IPC_CHANNELS.updateSettings, { ok: true, value: { checkForNewVersions: 'yes' } }],
      [IPC_CHANNELS.checkAtLaunch, { ok: true, value: { kind: 'later' } }],
      [IPC_CHANNELS.checkNow, { ok: true, value: { kind: 'newer', version: 'https://x' } }],
    ]);
    electron.invoke.mockImplementation((channel) => Promise.resolve(answers.get(channel)));
    expect([
      await bridge.appVersion(),
      await bridge.updateSettings(),
      await bridge.checkAtLaunch(),
      await bridge.checkNow(),
    ]).toEqual([failed, failed, failed, failed]);
    answers.set(IPC_CHANNELS.checkNow, { ok: true, value: { kind: 'tired' } });
    expect(await bridge.checkNow()).toEqual(failed);
    answers.set(IPC_CHANNELS.appVersion, { ok: false, error: { code: 'READ_FAILED' } });
    expect(await bridge.appVersion()).toEqual({ ok: false, error: { code: 'READ_FAILED' } });
    expect(error.mock.calls).toEqual([
      [`The main process answered ${IPC_CHANNELS.appVersion} with an unexpected value:`, 'latest'],
      [
        `The main process answered ${IPC_CHANNELS.updateSettings} with an unexpected value:`,
        { checkForNewVersions: 'yes' },
      ],
      [
        `The main process answered ${IPC_CHANNELS.checkAtLaunch} with an unexpected value:`,
        { kind: 'later' },
      ],
      [
        `The main process answered ${IPC_CHANNELS.checkNow} with an unexpected value:`,
        { kind: 'newer', version: 'https://x' },
      ],
      [
        `The main process answered ${IPC_CHANNELS.checkNow} with an unexpected value:`,
        { kind: 'tired' },
      ],
    ]);
  });

  it('sends the requests of the setup and of what came from outside on their own channels', async () => {
    const bridge = await loadBridge();
    electron.invoke.mockResolvedValue({ ok: true, value: { kind: 'none' } });
    await bridge.openOutsideFile(3);
    await bridge.finishWelcome({ associate: true, checkForNewVersions: false });
    await bridge.setFileAssociation(false);
    expect(electron.invoke.mock.calls).toEqual([
      [IPC_CHANNELS.openOutsideFile, 3],
      [IPC_CHANNELS.finishWelcome, { associate: true, checkForNewVersions: false }],
      [IPC_CHANNELS.setFileAssociation, false],
    ]);
  });

  it('passes on the setup and what came from outside of the expected shape, and refuses any other, never logging a link', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const bridge = await loadBridge();
    const failed = { ok: false, error: { code: 'TASK_FAILED' } };
    const link = 'tasklace://relay.example.org/#e1.key';
    const longest = `tasklace://${'a'.repeat(MAX_RELAY_LINK_LENGTH - 11)}`;
    /** Answers every request with one value. */
    const answering = (value: unknown): void => {
      electron.invoke.mockResolvedValue({ ok: true, value });
    };
    for (const value of [
      null,
      { kind: 'file', id: 4, unopened: 0 },
      { kind: 'file', id: 4, unopened: 2 },
      { kind: 'link', link },
      { kind: 'link', link: longest },
      { kind: 'unreadable', what: 'link' },
      { kind: 'unreadable', what: 'newerLink' },
      { kind: 'unreadable', what: 'file' },
    ]) {
      answering(value);
      expect(await bridge.takeOutsideRequest()).toEqual({ ok: true, value });
    }
    const refusedRequests = [
      { kind: 'link', link: 'https://example.org/#e1.key' },
      { kind: 'link', link: `${longest}a` },
      { kind: 'link' },
      { kind: 'file' },
      { kind: 'file', id: 1.5, unopened: 0 },
      { kind: 'file', id: 1 },
      { kind: 'file', id: 1, unopened: -1 },
      { kind: 'file', id: 1, unopened: 0.5 },
      { kind: 'unreadable', what: 'folder' },
      { kind: 'folder' },
    ];
    for (const value of refusedRequests) {
      answering(value);
      expect(await bridge.takeOutsideRequest()).toEqual(failed);
    }
    const associations = [
      { kind: 'unavailable' },
      { kind: 'unknown' },
      { kind: 'none' },
      { kind: 'thisCopy' },
      { kind: 'otherProgram' },
      { kind: 'otherCopy', path: 'D:\\Tasklace.exe' },
      { kind: 'otherCopy', path: 'x'.repeat(MAX_FILE_PATH_LENGTH) },
    ];
    for (const association of associations) {
      answering(association);
      expect(await bridge.finishWelcome({ associate: true, checkForNewVersions: true })).toEqual({
        ok: true,
        value: association,
      });
      expect(await bridge.setFileAssociation(true)).toEqual({ ok: true, value: association });
      answering({ welcome: true, association });
      expect(await bridge.setupState()).toEqual({
        ok: true,
        value: { welcome: true, association },
      });
    }
    const refusedAssociations = [
      { kind: 'otherCopy' },
      { kind: 'otherCopy', path: 'x'.repeat(MAX_FILE_PATH_LENGTH + 1) },
      null,
    ];
    for (const association of refusedAssociations) {
      answering(association);
      expect(await bridge.setFileAssociation(true)).toEqual(failed);
      answering({ welcome: false, association });
      expect(await bridge.setupState()).toEqual(failed);
    }
    answering({ welcome: 'no', association: { kind: 'none' } });
    expect(await bridge.setupState()).toEqual(failed);
    /** Writes the line the bridge logs for an answer of another shape. */
    const logged = (channel: string, value: unknown): unknown[] => [
      `The main process answered ${channel} with an unexpected value:`,
      value,
    ];
    expect(error.mock.calls).toEqual([
      ...refusedRequests.map((value) =>
        logged(IPC_CHANNELS.takeOutsideRequest, { kind: value.kind }),
      ),
      ...refusedAssociations.flatMap((association) => [
        logged(IPC_CHANNELS.setFileAssociation, association),
        logged(IPC_CHANNELS.setupState, { welcome: false, association }),
      ]),
      logged(IPC_CHANNELS.setupState, { welcome: 'no', association: { kind: 'none' } }),
    ]);
  });

  it('asks about the themes and passes on answers of the expected shape, refusing and logging any other', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const bridge = await loadBridge();
    const file = requireThemeFileName('harbour.tasklace-theme');
    const refused = { fileName: 'a', issue: { code: 'NOT_A_THEME' } };
    const wrong = { ...APPEARANCE, choice: { kind: 'official', theme: 'night' } };
    const added = { kind: 'added', file, appearance: APPEARANCE };
    const asked = [
      [() => bridge.appearance(), IPC_CHANNELS.appearance, [], APPEARANCE],
      [
        () => bridge.setThemeChoice({ kind: 'system' }),
        IPC_CHANNELS.setThemeChoice,
        [{ kind: 'system' }],
        APPEARANCE,
      ],
      [() => bridge.removeTheme(file), IPC_CHANNELS.removeTheme, [file], APPEARANCE],
      [() => bridge.addTheme(), IPC_CHANNELS.addTheme, [], added],
      [() => bridge.addTheme(), IPC_CHANNELS.addTheme, [], { kind: 'refused', refused }],
    ] as const;
    for (const [request, channel, values, answer] of asked) {
      electron.invoke.mockResolvedValueOnce({ ok: true, value: answer });
      electron.invoke.mockResolvedValueOnce({ ok: true, value: wrong });
      expect(await request()).toEqual({ ok: true, value: answer });
      expect(await request()).toEqual({ ok: false, error: { code: 'TASK_FAILED' } });
      expect(electron.invoke.mock.calls.slice(-2)).toEqual([
        [channel, ...values],
        [channel, ...values],
      ]);
      expect(error.mock.lastCall).toEqual([
        `The main process answered ${channel} with an unexpected value:`,
        wrong,
      ]);
    }
    electron.invoke.mockResolvedValueOnce({ ok: true, value: null });
    expect(await bridge.openThemesFolder()).toEqual({ ok: true, value: null });
    expect(electron.invoke.mock.lastCall).toEqual([IPC_CHANNELS.openThemesFolder]);
  });

  it('tells the page each appearance chosen in another window, once it listens, and logs one of another shape', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const bridge = await loadBridge();
    /** Tells the page that another window chose a theme, as the main process does. */
    const change = (value: unknown): void => {
      electron.listeners.get(IPC_CHANNELS.appearanceChanged)?.({}, value);
    };
    change(APPEARANCE);
    const told: unknown[] = [];
    bridge.onAppearanceChanged((appearance) => told.push(appearance));
    change(APPEARANCE);
    change({ kind: 'system' });
    expect(told).toEqual([APPEARANCE]);
    expect(error.mock.calls).toEqual([
      ['The main process sent an appearance of an unexpected shape:', { kind: 'system' }],
    ]);
  });

  it('tells the page each time something arrives from outside, once it listens', async () => {
    const bridge = await loadBridge();
    /** Tells the page that something arrived from outside, as the main process does. */
    const arrive = (): void => {
      electron.listeners.get(IPC_CHANNELS.outsideRequestReceived)?.();
    };
    arrive();
    let told = 0;
    bridge.onOutsideRequest(() => {
      told += 1;
    });
    arrive();
    arrive();
    expect(told).toBe(2);
  });

  it('sends the messages of the plan without waiting for an answer', async () => {
    const bridge = await loadBridge();
    bridge.sendToCollaboration('host', Uint8Array.of(1));
    bridge.sendToCollaboration(3, Uint8Array.of(2));
    expect(electron.sent).toEqual([
      [IPC_CHANNELS.collaborationSend, 'host', Uint8Array.of(1)],
      [IPC_CHANNELS.collaborationSend, 3, Uint8Array.of(2)],
    ]);
  });

  it('passes on each event of the main process of a known shape, and logs any other', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const bridge = await loadBridge();
    /** Sends an event to the page as the main process does. */
    const emit = (value: unknown): void => {
      electron.listeners.get(IPC_CHANNELS.collaborationEvent)?.({}, value);
    };
    emit({ kind: 'connected' });
    const received: unknown[] = [];
    bridge.onCollaborationEvent((event) => received.push(event));
    const plan = {
      key: 'k',
      planName: 'Thesis',
      hostName: 'Camille',
      addresses: ['10.0.0.1'],
      port: 1,
    };
    const valid = [
      {
        kind: 'peerJoined',
        peer: 1,
        participantId: requireParticipantId('lea'),
        name: 'Léa',
        endpoint: ENDPOINT,
        tokenDigest: testDigest('d'.repeat(64)),
      },
      { kind: 'peerMessage', peer: 1, message: Uint8Array.of(1) },
      { kind: 'peerLeft', peer: 1 },
      { kind: 'codeChanged', code: testJoinCode('K7Q4MZ') },
      { kind: 'nearbyPlans', plans: [plan] },
      { kind: 'connected' },
      { kind: 'reconnecting' },
      { kind: 'hostLeft' },
      { kind: 'yielded' },
      {
        kind: 'becameHost',
        sharing: {
          code: testJoinCode('K7Q4MZ'),
          port: 47_313,
          addresses: ['10.0.0.1'],
          tokenDigest: testDigest('d'.repeat(64)),
        },
      },
      { kind: 'offline' },
      { kind: 'hostMessage', message: Uint8Array.of(2) },
      { kind: 'ended', reason: 'WRONG_CODE' },
      { kind: 'ended', reason: 'TURNED_AWAY' },
      { kind: 'relayConnected', member: 2, members: [1, 3] },
      { kind: 'relayState', state: Uint8Array.of(1), bytesSinceSnapshot: 0 },
      { kind: 'relayState', state: null, bytesSinceSnapshot: 12 },
      { kind: 'relayDelivery', delivery: DELIVERY },
      { kind: 'relayCaughtUp' },
      { kind: 'relayPresence', member: 1, presence: { bytes: Uint8Array.of(1), canEdit: true } },
      { kind: 'relayJoined', member: 4 },
      { kind: 'relayLeft', member: 4 },
      { kind: 'relayEnded', reason: 'UNTRUSTED' },
    ];
    const invalid = [
      null,
      { kind: 'unknown' },
      { kind: 'constructor' },
      {
        kind: 'peerJoined',
        peer: 1.5,
        participantId: requireParticipantId('lea'),
        name: 'Léa',
        endpoint: ENDPOINT,
        tokenDigest: testDigest('d'.repeat(64)),
      },
      {
        kind: 'peerJoined',
        peer: 1,
        participantId: requireParticipantId('lea'),
        name: 'Léa',
        endpoint: { port: 1 },
        tokenDigest: testDigest('d'.repeat(64)),
      },
      { kind: 'peerMessage', peer: 1, message: [1] },
      { kind: 'codeChanged', code: 1 },
      { kind: 'codeChanged', code: 'k7q4mz' },
      {
        kind: 'peerJoined',
        peer: 1,
        participantId: 'a b',
        name: 'Léa',
        endpoint: ENDPOINT,
        tokenDigest: testDigest('d'.repeat(64)),
      },
      { kind: 'nearbyPlans', plans: [{ ...plan, addresses: [1] }] },
      { kind: 'nearbyPlans', plans: 'none' },
      { kind: 'ended', reason: 'SOMETHING' },
      {
        kind: 'becameHost',
        sharing: {
          code: testJoinCode('K7Q4MZ'),
          port: 47_313,
          addresses: [1],
          tokenDigest: testDigest('d'.repeat(64)),
        },
      },
      { kind: 'becameHost', sharing: null },
      { kind: 'relayConnected', member: -1, members: [] },
      { kind: 'relayConnected', member: 1, members: [1.5] },
      { kind: 'relayConnected', member: 1, members: 'all' },
      { kind: 'relayState', state: [1], bytesSinceSnapshot: 0 },
      { kind: 'relayState', state: null, bytesSinceSnapshot: -1 },
      { kind: 'relayDelivery', delivery: { ...DELIVERY, kind: 'other' } },
      { kind: 'relayDelivery', delivery: { ...DELIVERY, messageId: new Uint8Array(8) } },
      { kind: 'relayDelivery', delivery: { ...DELIVERY, messageId: [1] } },
      { kind: 'relayDelivery', delivery: { ...DELIVERY, covers: 0.5 } },
      { kind: 'relayDelivery', delivery: { ...DELIVERY, kind: 'update', covers: 2 } },
      { kind: 'relayDelivery', delivery: { ...DELIVERY, bytes: 'text' } },
      { kind: 'relayDelivery', delivery: { ...DELIVERY, compressedBytes: -2 } },
      { kind: 'relayDelivery', delivery: { ...DELIVERY, settled: null } },
      { kind: 'relayPresence', member: 1, presence: { bytes: 'text', canEdit: true } },
      { kind: 'relayPresence', member: 1, presence: { bytes: Uint8Array.of(1), canEdit: 'yes' } },
      { kind: 'relayJoined', member: 'one' },
      { kind: 'relayLeft', member: null },
      { kind: 'relayEnded', reason: 'WRONG_CODE' },
    ];
    [...valid, ...invalid].forEach(emit);
    expect(received).toEqual(valid);
    expect(errors.mock.calls.map((call): unknown => call[1])).toEqual(invalid);
  });
});
