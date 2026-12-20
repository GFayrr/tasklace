import { compileCalendar } from '../../core/calendar/compile-calendar';
import { MIN_PROJECT_YEAR } from '../../core/limits';
import { exportProjectCsv } from '../../core/exchange/csv/project-csv-export';
import { exportProjectJson } from '../../core/exchange/project-json';
import type { BaselineEntry, Dependency, Project, Task, TaskId } from '../../core/model/project';
import { takeBaseline, type SkippedTask } from '../../core/baseline/take-baseline';
import { failure, success, type Result } from '../../core/result';
import type { MergeFailure, SharedRepair } from '../../core/shared/shared-project';
import type { ValidationIssue, ValidationIssueCode } from '../../core/validation/validation-issues';
import type { DailyWindowErrorCode } from '../../core/calendar/task-slots';
import { taskOfCalendarIssue } from '../../core/shared/shared-operations';
import { issueText, repairText, type ReportedIssue } from '../i18n/issue-text';
import { scheduleFailureText } from '../i18n/schedule-failure-text';
import type { ConflictDescription, ConflictLine, DateConflictLine } from '../plan/conflict-lines';
import { formatDuration, parseDuration } from '../plan/durations';
import {
  clearBaseline,
  renameProject,
  setBaseline,
  setProjectStart,
} from '../plan/project-commands';
import { formatTimeOfDay } from '../plan/time-of-day';
import {
  scheduleProject,
  type Schedule,
  type SchedulingFailure,
} from '../../core/scheduling/schedule-project';
import type { DocumentId } from '../../core/shared/shared-document';
import type { SharedSession } from '../../core/shared/shared-session';
import type { TagConflict } from '../../core/tags/tag-conflicts';
import type { PrintDocument } from '../../core/print/print-document';
import type { ProjectHour } from '../../core/time';
import { deadlinesOf } from '../plan/timeline-geometry';
import type {
  ExchangeKind,
  FileFailure,
  RecentProject,
  TasklaceBridge,
  WelcomeChoices,
  UnreadableOutside,
} from '../../preload/bridge-contract';
import { ownCopyName } from '../../core/collaboration/own-copy';
import { createDayFormatter } from '../i18n/format';
import {
  countMessage,
  editErrorMessage,
  issueMessage,
  fileErrorMessage,
  fillMessage,
  type Messages,
} from '../i18n/messages';
import type { CurrentSchedule, EditableColumn } from '../plan/cell-editing';
import {
  nextIncoming,
  nextPlanOutline,
  NOTHING_COLLAPSED,
  predecessorText,
  type IncomingBasis,
  type OutlineBasis,
  toggledSummary,
  withAncestorsOpen,
} from '../plan/plan-outline';
import {
  findUnreadableBlockStart,
  taskBasis,
  taskFromDraft,
  type TaskDraft,
  withAddedBlock,
} from '../plan/task-details';
import {
  deleteTasks,
  insertTask,
  findBlockWaitProblem,
  replaceTask,
  type Edit,
  type EditBuild,
  type EditContext,
} from '../plan/task-commands';
import { buildNewProject, localQuarterOf } from '../project/new-project';
import { entriesByTask, unfrozenTasks } from '../plan/baseline-view';
import {
  createProjectFiles,
  FileActionError,
  issuesOf,
  type ActionFailure,
  type ActionResult,
  type OpenedSession,
  type ProjectFiles,
  type SaveStatus,
  type LocalChangesChoice,
  type LocalChangesOutcome,
} from '../project/project-files';
import type { ZoomLevel } from '../plan/time-scale';
import type { Scheduler, ScheduleListener } from '../schedule/scheduler';
import type { Theme } from '../../core/theme/theme';
import { appearanceProblemText } from '../theme/theme-text';
import { AppearanceState, type ColorSchemeQuery } from './appearance-state.svelte';
import { SettingsPanel } from './settings-panel.svelte';
import { nextPaint } from './next-paint';
import { relayEndText, relayFailureText } from '../collaboration/collaboration-text';
import {
  CollaborationState,
  type CollaborationFailure,
  type KeptOwnChanges,
} from '../collaboration/collaboration-state.svelte';
import type { Command } from './shortcuts';
import { UpdateState } from './update-state.svelte';
import { SetupState } from './setup-state.svelte';
import type { NewIdentifier } from '../../core/identifiers';

export type NoticeKind = 'error' | 'warning' | 'info';

export type CloseChoice = 'save' | 'discard' | 'cancel';

export type DrawingPart = 'timeline' | 'patterns';

export type CollaborationWindow = 'share' | 'join';

export interface KeptChanges {
  readonly planName: string;
  readonly copyName: string;
}

type CloseQuestion =
  | { readonly reason: 'unsaved' }
  | { readonly reason: 'saveFailed'; readonly detail: string }
  | { readonly reason: 'localChanges'; readonly fileName: string };

export type ClosePrompt = CloseQuestion & { readonly answer: (choice: CloseChoice) => void };

interface ComputedSchedule {
  readonly project: Project;
  readonly schedule: Schedule | null;
}

interface Starts {
  readonly ids: readonly TaskId[];
  readonly hours: Float64Array;
}

interface StartMove {
  readonly base: Starts;
  readonly project: Project | null;
}

/** Copies the start of each task of a schedule, which the page keeps while the schedule changes in place, as a list of identifiers and a list of hours in the same order. */
function startsOf(schedule: Schedule): Starts {
  const ids: TaskId[] = [];
  const hours = new Float64Array(schedule.placements.size);
  for (const [id, placement] of schedule.placements) {
    hours[ids.length] = placement.start;
    ids.push(id);
  }
  return { ids, hours };
}

/** Counts the tasks of a schedule whose start differs from the one kept for them, a new task counting as moved. */
function movedTaskCount(base: Starts, schedule: Schedule): number {
  let kept = 0;
  base.ids.forEach((id, index) => {
    if (schedule.placements.get(id)?.start === base.hours[index]) {
      kept += 1;
    }
  });
  return schedule.placements.size - kept;
}

const LOCAL_CHANGES_CHOICES: Readonly<Record<CloseChoice, LocalChangesChoice>> = {
  save: 'add',
  discard: 'alone',
  cancel: 'cancel',
};

const DAILY_WINDOW_CODES: readonly ValidationIssueCode[] = [
  'INVALID_HOURS_PER_DAY',
  'INVALID_DAILY_START_HOUR',
] satisfies readonly DailyWindowErrorCode[];

/** Tells whether a problem is about the hours a task works each day. */
function isDailyWindowCode(code: ValidationIssueCode): code is DailyWindowErrorCode {
  return DAILY_WINDOW_CODES.includes(code);
}

/** Returns the hours of the day a task was refused for, throwing when it has none, since only a programming error can refuse a task for hours it does not have. */
function requiredHours(hours: number | null): number {
  if (hours === null) {
    throw new Error('A task refused for its hours of the day has none.');
  }
  return hours;
}

type CloseDecision = 'proceed' | 'discarded' | 'canceled';

export interface EditRequest {
  readonly taskId: TaskId;
  readonly column: EditableColumn;
}

export interface RevealRequest {
  readonly taskId: TaskId;
  readonly hour: ProjectHour;
}

export interface Report {
  readonly title: string;
  readonly entries: readonly string[];
}

export interface NoticeAction {
  readonly kind: 'openReleasePage';
  readonly version: string;
}

export interface Notice {
  readonly id: number;
  readonly kind: NoticeKind;
  readonly text: string;
  readonly report: Report | null;
  readonly lasting: boolean;
  readonly action: NoticeAction | null;
}

export interface HeavyPdf {
  readonly bytes: number;
  readonly pages: number;
}

export interface PdfExportOpening {
  readonly documentId: DocumentId;
  readonly exportedAt: Date;
}

export interface AppContext {
  readonly bridge: TasklaceBridge;
  readonly messages: Messages;
  readonly locale: string;
  readonly createScheduler: (listener: ScheduleListener) => Scheduler;
  readonly createId: () => NewIdentifier;
  readonly now: () => Date;
  readonly systemPrefersDark: ColorSchemeQuery;
  readonly waitForPaint?: () => Promise<void>;
}

export type Waiting = 'opening' | 'receiving' | 'preparing';

const JOINED = true;

/** Holds what the interface shows: the open project, its schedule, whether it is saved, what can be undone and the messages for the user. */
export class AppState {
  #project = $state.raw<Project | null>(null);
  #computed = $state.raw<ComputedSchedule | null>(null);
  #peopleLines = $state.raw<readonly ConflictLine[]>([]);
  #dateLines = $state.raw<readonly DateConflictLine[]>([]);
  #scheduleStopped = $state(false);
  #saveStatus = $state<SaveStatus>('saved');
  #hasFile = $state(false);
  #canUndo = $state(false);
  #canRedo = $state(false);
  #recentProjects = $state.raw<readonly RecentProject[]>([]);
  #notices = $state.raw<readonly Notice[]>([]);
  #zoom = $state<ZoomLevel>('day');
  #selectedTaskId = $state<TaskId | null>(null);
  #editRequest = $state<EditRequest | null>(null);
  #revealRequest = $state<RevealRequest | null>(null);
  #conflictsOpen = $state(false);
  #unknownFloatsNotice: { readonly text: string; readonly id: number } | null = null;
  #detailsTaskId = $state<TaskId | null>(null);
  #startMove: StartMove | null = null;
  readonly settings = new SettingsPanel(() => {
    this.#startMove = null;
  });
  readonly collaboration: CollaborationState;
  readonly updates: UpdateState;
  readonly setup: SetupState;
  #tasklaceSettingsOpen = $state(false);
  #outsideLink = $state<string | null>(null);
  #outsideQueue: Promise<void> = Promise.resolve();
  #closePrompt = $state.raw<ClosePrompt | null>(null);
  #pdfExport = $state.raw<PdfExportOpening | null>(null);
  #collaborationWindow = $state<CollaborationWindow | null>(null);
  #keptChanges = $state.raw<KeptChanges | null>(null);
  #shareFailure = $state.raw<CollaborationFailure | null>(null);
  #fileActionRunning = $state(false);
  #opening = $state(false);
  #receiving = $state(false);
  #preparingFor = $state.raw<SharedSession | null>(null);
  #report = $state.raw<Report | null>(null);
  #lastQuestion: Promise<unknown> = Promise.resolve();
  #collapsed = $state.raw<ReadonlySet<TaskId>>(NOTHING_COLLAPSED);
  #openedCount = $state(0);
  #outlineBasis: OutlineBasis | null = null;
  #incomingBasis: IncomingBasis | null = null;
  readonly outline = $derived.by(() => {
    this.#outlineBasis = this.#nextOutline(this.project?.tasks ?? [], this.#collapsed);
    return this.#outlineBasis.outline;
  });
  readonly incoming = $derived.by(() => {
    this.#incomingBasis = this.#nextIncoming(this.project?.dependencies ?? []);
    return this.#incomingBasis.incoming;
  });
  readonly calendar = $derived.by(() => {
    const compiled = this.project === null ? null : compileCalendar(this.project.calendar);
    return compiled?.ok === true ? compiled.value : null;
  });
  readonly scheduleCalendar = $derived.by(() => {
    const project = this.#computed?.project;
    if (project === this.project) {
      return this.calendar;
    }
    const compiled = project === undefined ? null : compileCalendar(project.calendar);
    return compiled?.ok === true ? compiled.value : null;
  });

  readonly messages: Messages;
  readonly locale: string;
  readonly appearance: AppearanceState;
  readonly #context: AppContext;
  readonly #waitForPaint: () => Promise<void>;
  readonly #files: ProjectFiles;
  readonly #scheduler: Scheduler;
  #session: SharedSession | null = null;
  #stopFollowing: () => void = () => undefined;
  #refreshQueued = false;
  #changedSinceOpened = false;
  #nextNoticeId = 0;
  readonly #drawingProblems: Record<DrawingPart, boolean> = { timeline: false, patterns: false };

  /** Creates the state of the interface around the bridge to the main process and a schedule worker. */
  constructor(context: AppContext) {
    this.#context = context;
    this.messages = context.messages;
    this.locale = context.locale;
    this.appearance = new AppearanceState(context.bridge, context.systemPrefersDark);
    this.#waitForPaint = context.waitForPaint ?? nextPaint;
    this.#files = createProjectFiles(context.bridge, {
      failed: (error) => {
        this.#reportError(error);
      },
      saveStatus: (status) => {
        this.#saveStatus = status;
      },
      localCopyFailed: () => {
        this.#notify('warning', this.messages.notices.localCopyFailed);
      },
      fileActionRunning: (running) => {
        this.#fileActionRunning = running;
      },
      chooseLocalChanges: async (fileName) =>
        LOCAL_CHANGES_CHOICES[await this.#ask({ reason: 'localChanges', fileName })],
      opening: async () => {
        this.#opening = true;
        try {
          await this.#waitForPaint();
        } catch (error) {
          console.error('The page could not paint before opening the plan:', error);
        }
      },
      openingDone: () => {
        this.#opening = false;
      },
    });
    this.updates = new UpdateState(context.bridge, context.now);
    this.setup = new SetupState(context.bridge);
    this.collaboration = new CollaborationState({
      bridge: context.bridge,
      createId: context.createId,
      now: context.now,
      session: () => this.#session,
      openShared: async (state) =>
        (await this.#load(this.#files.openShared(state), JOINED)) !== null,
      openJoined: async (opened) => (await this.#load(this.#files.openOffered(opened))) !== null,
      repaired: (repairs) => {
        this.#notifyRepairs(repairs);
      },
      hostChanged: ({ left, next }) => {
        this.#tellHostChanged(left, next);
      },
      relayEnded: (reason, relay) => {
        this.#notify('error', relayEndText(this.messages, reason, relay), null, true);
      },
      relayLinkNotKept: () => {
        this.#notify('warning', this.messages.relay.linkNotKept, null, true);
      },
      relayChangeRefused: () => {
        this.#notify('error', this.messages.relay.changeRefused, null, true);
      },
      newerPlan: () => {
        this.#notify('error', this.messages.collaboration.newerPlan, null, true);
      },
      newerGuest: (name) => {
        this.#notify(
          'error',
          fillMessage(this.messages.collaboration.newerGuest, { name }),
          null,
          true,
        );
      },
      relayNotReopened: (failure) => {
        const text = relayFailureText(this.messages, failure, '');
        if (text !== null) {
          this.#notify('error', text, null, true);
        }
      },
      ownChangesKept: (kept) => {
        this.#ownChangesKept(kept);
      },
      selectedTaskId: () => this.#selectedTaskId,
      receiving: (waiting) => {
        this.#receiving = waiting;
      },
      waitForPaint: this.#waitForPaint,
    });
    this.#scheduler = context.createScheduler({
      scheduled: (result, project, description) => {
        this.#showSchedule(result, project, description);
      },
      failed: (error) => {
        console.error('The schedule could not be computed:', error);
        this.#scheduleStopped = true;
        this.#startMove = null;
        this.settings.alertIfOpen(this.messages.notices.scheduleStopped);
        this.#notify('error', this.messages.notices.scheduleStopped, null, true);
      },
      dropped: () => {
        this.#computed = null;
        this.#peopleLines = [];
        this.#dateLines = [];
      },
    });
  }

  /** Reads the theme chosen on this computer before the interface shows, telling the user when it cannot be shown. */
  async loadAppearance(): Promise<void> {
    const isRead = await this.appearance.load();
    const text = appearanceProblemText(this.messages, this.appearance, isRead);
    if (text !== null) {
      this.#notify('warning', text, null, true);
    }
  }

  /** Gives the theme this computer shows. */
  get theme(): Theme {
    return this.appearance.theme;
  }

  /** Returns the open project, or null. */
  get project(): Project | null {
    return this.#project;
  }

  /** Returns the task selected in the table and on the timeline, or null. */
  get selectedTaskId(): TaskId | null {
    return this.#selectedTaskId;
  }

  /** Selects a task of the open project, or nothing, throwing on a task the project does not have. */
  select(id: TaskId | null): void {
    if (id !== null && !this.outline.wbsById.has(id)) {
      throw new Error(`The task ${id} to select is not in the project.`);
    }
    this.#selectedTaskId = id;
    this.collaboration.selectionChanged();
  }

  /** Returns the task whose details panel is open, or null. */
  get detailsTaskId(): TaskId | null {
    return this.#detailsTaskId;
  }

  /** Closes the details panel. */
  closeDetails(): void {
    this.#detailsTaskId = null;
  }

  /** Returns the cell the table is asked to edit, until the table takes the request. */
  get editRequest(): EditRequest | null {
    return this.#editRequest;
  }

  /** Takes the request to edit a cell, which is then answered once only. */
  takeEditRequest(): EditRequest | null {
    const request = this.#editRequest;
    this.#editRequest = null;
    return request;
  }

  /** Returns the instant the workspace is asked to show, until the workspace takes the request. */
  get revealRequest(): RevealRequest | null {
    return this.#revealRequest;
  }

  /** Takes the request to show an instant on a row, which is then answered once only. */
  takeRevealRequest(): RevealRequest | null {
    const request = this.#revealRequest;
    this.#revealRequest = null;
    return request;
  }

  /** Returns the schedule shown, the latest computed for the open project even when older than its latest change, its tables changed in place by the next one, or null when none is computed or the latest failed. */
  get schedule(): Schedule | null {
    return this.#computed?.schedule ?? null;
  }

  /** Returns the person or team conflicts of the schedule shown, described once with the tags and tasks of the project it was computed for, which may be a little older than the project shown. */
  get conflictLines(): readonly ConflictLine[] {
    return this.#peopleLines;
  }

  /** Returns the dates the tasks of the schedule shown do not meet, described once with the tasks of the project it was computed for, which may be a little older than the project shown. */
  get dateConflictLines(): readonly DateConflictLine[] {
    return this.#dateLines;
  }

  /** Lists the deadlines the timeline shows: those of the tasks and milestones of the open project while date constraints are turned on, none otherwise. */
  get shownDeadlines(): readonly ProjectHour[] {
    const project = this.project;
    return project?.options.dateConstraintsEnabled === true ? deadlinesOf(project) : [];
  }

  /** Returns the frozen dates of the baseline the table and the timeline show, by task, or null while the baseline is turned off or not set. */
  get shownBaseline(): ReadonlyMap<TaskId, BaselineEntry> | null {
    const project = this.project;
    return project?.options.baselineEnabled === true && project.baseline !== null
      ? entriesByTask(project.baseline)
      : null;
  }

  /** Counts the conflicts of the schedule shown, person or team conflicts and dates not met together, as the list shows them. */
  get conflictCount(): number {
    return this.#peopleLines.length + this.#dateLines.length;
  }

  /** Returns the schedule computed for the project as it is now, null when that computation failed, or why an edit relying on the dates must wait: the schedule is still being computed after the latest change, or it stopped and needs another change. */
  get currentSchedule(): CurrentSchedule {
    const computed = this.#computed;
    if (computed?.project === this.#project) {
      return { ok: true, value: computed.schedule };
    }
    return { ok: false, error: this.#scheduleStopped ? 'SCHEDULE_STOPPED' : 'SCHEDULE_PENDING' };
  }

  /** Returns the save status of the open project. */
  get saveStatus(): SaveStatus {
    return this.#saveStatus;
  }

  /** Returns whether the open project has a file. */
  get hasFile(): boolean {
    return this.#hasFile;
  }

  /** Returns whether a change can be undone. */
  get canUndo(): boolean {
    return this.#canUndo;
  }

  /** Returns whether an undone change can be redone. */
  get canRedo(): boolean {
    return this.#canRedo;
  }

  /** Returns the recent projects. */
  get recentProjects(): readonly RecentProject[] {
    return this.#recentProjects;
  }

  /** Returns the messages shown to the user. */
  get notices(): readonly Notice[] {
    return this.#notices;
  }

  /** Returns how many projects were opened, so that views start afresh for each. */
  get openedCount(): number {
    return this.#openedCount;
  }

  /** Returns the question about closing a project shown to the user, or null. */
  get closePrompt(): ClosePrompt | null {
    return this.#closePrompt;
  }

  /** Returns the zoom of the timeline. */
  get zoom(): ZoomLevel {
    return this.#zoom;
  }

  /** Changes the zoom of the timeline. */
  setZoom(level: ZoomLevel): void {
    this.#zoom = level;
  }

  /** Returns the summary tasks folded in the table and on the timeline. */
  get collapsed(): ReadonlySet<TaskId> {
    return this.#collapsed;
  }

  /** Returns the wait the page tells the user about, opening before receiving before preparing, or null when it waits for nothing. */
  get waiting(): Waiting | null {
    if (this.#opening) {
      return 'opening';
    }
    if (this.#receiving) {
      return 'receiving';
    }
    return this.#preparingFor === null ? null : 'preparing';
  }

  /** Tells whether a file action started by the user runs, during which the project cannot be changed. */
  get fileActionRunning(): boolean {
    return this.#fileActionRunning;
  }

  /** Returns the detailed list behind a message shown to the user, or null. */
  get report(): Report | null {
    return this.#report;
  }

  /** Tells whether the window of the settings of this computer is open. */
  get isTasklaceSettingsOpen(): boolean {
    return this.#tasklaceSettingsOpen;
  }

  /** Opens the window of the settings of this computer, with the version and the check for new versions. */
  openTasklaceSettings(): void {
    this.#tasklaceSettingsOpen = true;
  }

  /** Closes the window of the settings of this computer. */
  closeTasklaceSettings(): void {
    this.#tasklaceSettingsOpen = false;
  }

  /** Learns the setup of this copy and, unless its welcome window must first ask its choices, opens what Tasklace was started with from outside and runs the check for new versions of a new launch. */
  async startSetup(): Promise<void> {
    await this.setup.load();
    if (!this.setup.welcome) {
      await this.#afterWelcome();
    }
  }

  /** Applies the choices of the welcome window, telling the user when they could not be kept, then opens what Tasklace was started with from outside and runs the check for new versions. */
  async finishWelcome(choices: WelcomeChoices): Promise<void> {
    if (!(await this.setup.finishWelcome(choices))) {
      this.#notify('error', this.messages.setup.notApplied);
    }
    await this.#afterWelcome();
  }

  /** Makes this copy open project files and links or stops it, telling whether it now does what was asked. */
  setFileAssociation(on: boolean): Promise<boolean> {
    return this.setup.setAssociation(on);
  }

  /** Returns the link of a shared plan opened from outside Tasklace, which the join window fills in and warns about, or null. */
  get outsideLink(): string | null {
    return this.#outsideLink;
  }

  /** Takes what Tasklace was started with from outside, one request after another, once its setup is known and its welcome answered: a file opens like a chosen file, a link fills the join window, and what cannot be read is told. */
  takeOutsideRequest(): Promise<void> {
    this.#outsideQueue = this.#outsideQueue.then(() => this.#takeOutsideRequest());
    return this.#outsideQueue;
  }

  /** Takes one request from outside, unless the setup of this copy is not known yet or its welcome waits, in which case the request stays in the main process until then. */
  async #takeOutsideRequest(): Promise<void> {
    if (!this.setup.isLoaded || this.setup.welcome) {
      return;
    }
    const taken = await this.#context.bridge.takeOutsideRequest();
    if (!taken.ok) {
      console.error('What Tasklace was started with could not be taken:', taken.error.code);
      return;
    }
    const request = taken.value;
    if (request === null) {
      return;
    }
    if (request.kind === 'unreadable') {
      const lasting = request.what === 'newerLink';
      this.#notify('warning', this.#unreadableText(request.what), null, lasting);
      return;
    }
    if (request.kind === 'link') {
      await this.#openOutsideLink(request.link);
      return;
    }
    if (await this.#readyToReplace()) {
      await this.#load(this.#files.openOutside(request.id));
    }
    if (request.unopened > 0) {
      const unopened = this.messages.setup.filesNotOpened;
      this.#notify('warning', countMessage(unopened, request.unopened, this.locale));
    }
  }

  /** Gives the text telling that what Tasklace was started with could not be read, a link made by a newer version of Tasklace saying so. */
  #unreadableText(what: UnreadableOutside): string {
    const text = this.messages.setup;
    const texts = {
      file: text.fileUnreadable,
      link: text.linkUnreadable,
      newerLink: this.messages.relay.newerLink,
    } satisfies Record<UnreadableOutside, string>;
    return texts[what];
  }

  /** Fills the join window with a link opened from outside, unless a plan is being joined, which the link never interrupts and which is told. */
  async #openOutsideLink(link: string): Promise<void> {
    if (this.collaboration.mode.kind === 'joining' || this.collaboration.relay.isStarting) {
      this.#notify('warning', this.messages.setup.linkWhileJoining);
      return;
    }
    this.#outsideLink = link;
    await this.openJoin();
  }

  /** Opens what Tasklace was started with from outside, then runs the check for new versions of a new launch. */
  async #afterWelcome(): Promise<void> {
    await this.takeOutsideRequest();
    await this.startUpdates();
  }

  /** Learns the version in use and runs the check for new versions of a new launch, telling with a lasting message when a newer version is out. */
  async startUpdates(): Promise<void> {
    await this.updates.load();
    const version = await this.updates.checkAtLaunch();
    if (version !== null) {
      this.#notify('info', fillMessage(this.messages.notices.newVersion, { version }), null, true, {
        kind: 'openReleasePage',
        version,
      });
    }
  }

  /** Runs the action a message offers, such as opening the page of a new release, telling the user when the browser could not open it. */
  async runNoticeAction(action: NoticeAction): Promise<void> {
    const actions: Readonly<Record<NoticeAction['kind'], () => Promise<boolean>>> = {
      openReleasePage: () => this.updates.openReleasePage(action.version),
    };
    if (!(await actions[action.kind]())) {
      this.#notify('error', this.messages.tasklace.notOpened);
    }
  }

  /** Loads the list of recent projects, a list that cannot be loaded leaving the previous one and a warning, so that the action that asked for it still succeeds. */
  async loadRecentProjects(): Promise<void> {
    try {
      const loaded = await this.#context.bridge.recentProjects();
      if (loaded.ok) {
        this.#recentProjects = loaded.value;
        return;
      }
      console.error('The recent projects could not be loaded:', loaded.error);
    } catch (error) {
      console.error('The recent projects could not be loaded:', error);
    }
    this.#notify('warning', this.messages.notices.recentUnavailable);
  }

  /** Runs the action of a keyboard shortcut. */
  run(command: Command): Promise<void> {
    const actions: Readonly<Record<Command, () => Promise<void>>> = {
      newProject: () => this.newProject(),
      open: () => this.open(),
      save: () => this.save(),
      saveAs: async () => {
        await this.saveAs();
      },
      undo: () => {
        this.undo();
        return Promise.resolve();
      },
      redo: () => {
        this.redo();
        return Promise.resolve();
      },
      openSettings: () => {
        this.openSettings();
        return Promise.resolve();
      },
    };
    return actions[command]();
  }

  /** Asks whether to save a changed project that has no file yet before it is closed, telling whether it may be closed. */
  async readyToClose(): Promise<boolean> {
    return (await this.#closeDecision()) !== 'canceled';
  }

  /** Prepares the window to close: asks about a project without file, closing at once when the user chooses not to save it, then saves, and when that save fails keeps the window open unless the user saves elsewhere or chooses to close without saving. */
  async prepareClose(): Promise<boolean> {
    const decision = await this.#closeDecision();
    if (decision !== 'proceed') {
      return decision === 'discarded';
    }
    try {
      await this.flush();
      return true;
    } catch (error) {
      if (!(error instanceof FileActionError)) {
        console.error('The project could not be saved before closing:', error);
      }
      const code = error instanceof FileActionError ? error.failure.code : 'TASK_FAILED';
      const detail = fileErrorMessage(this.messages, code) ?? this.messages.fileErrors.TASK_FAILED;
      const choice = await this.#ask({ reason: 'saveFailed', detail });
      return choice === 'save' ? this.saveAs() : choice === 'discard';
    }
  }

  /** Asks whether to save a changed project that has no file yet, telling whether to go on with saving, to close without saving, or to keep the project open. */
  async #closeDecision(): Promise<CloseDecision> {
    if (this.project === null || this.hasFile || !this.#changedSinceOpened) {
      return 'proceed';
    }
    const choice = await this.#ask({ reason: 'unsaved' });
    if (choice === 'save') {
      return (await this.saveAs()) ? 'proceed' : 'canceled';
    }
    return choice === 'discard' ? 'discarded' : 'canceled';
  }

  /** Shows a question about closing a project once the questions asked before it are answered, so that each question gets its own answer. */
  #ask(question: CloseQuestion): Promise<CloseChoice> {
    const asked = this.#lastQuestion
      .then(
        () =>
          new Promise<CloseChoice>((answer) => {
            this.#closePrompt = { ...question, answer };
          }),
      )
      .finally(() => {
        this.#closePrompt = null;
      });
    this.#lastQuestion = asked;
    return asked;
  }

  /** Tells whether the open project may be replaced: never while a file action runs, which is refused at once, and otherwise once the user agreed about a project without file. */
  async #readyToReplace(): Promise<boolean> {
    return !this.#refuseWhileFileActionRuns() && (await this.readyToClose());
  }

  /** Starts a new empty project today, or on the first day handled when the clock lies outside the years handled, which is logged and told. */
  async newProject(): Promise<void> {
    if (!(await this.#readyToReplace())) {
      return;
    }
    const { messages, createId, now } = this.#context;
    const moment = now();
    const project = buildNewProject(messages.projects.untitled, moment, createId);
    const created = await this.#files.create(project);
    if (!created.ok) {
      this.#showResult(created);
      return;
    }
    this.#attach(created.value);
    if (localQuarterOf(moment) === null) {
      console.warn(
        'The clock is outside the supported years; the new project starts on the first day handled:',
        moment,
      );
      this.#notify('warning', messages.notices.clockOutOfRange);
    }
  }

  /** Joins a shared plan with its code once the user agreed about the open project, the plan opening when the host sent it, and returns why it could not be joined, or null. */
  async join(target: {
    readonly address: string;
    readonly port: number;
    readonly code: string;
  }): Promise<Result<null, CollaborationFailure> | null> {
    if (!(await this.#readyToReplace())) {
      return null;
    }
    return this.collaboration.join(target);
  }

  /** Joins a plan shared through a relay by its link once the user agreed about the open project, the plan opening when the relay passed it on, and returns why it could not be joined, or null. */
  async joinByLink(link: string): Promise<Result<null, CollaborationFailure> | null> {
    if (!(await this.#readyToReplace())) {
      return null;
    }
    return this.collaboration.relay.join(link);
  }

  /** Asks for a project file and opens it. */
  async open(): Promise<void> {
    if (await this.#readyToReplace()) {
      await this.#load(this.#files.open());
    }
  }

  /** Opens one of the recent projects. */
  async openRecent(index: number): Promise<void> {
    if (await this.#readyToReplace()) {
      await this.#load(this.#files.openRecent(index));
    }
  }

  /** Asks for a CSV or JSON file, imports it as a new project and tells how many tasks it brought. */
  async importFile(kind: ExchangeKind): Promise<void> {
    if (!(await this.#readyToReplace())) {
      return;
    }
    const imported = await this.#load(this.#files.importFile(kind));
    if (imported !== null) {
      const taskCount = imported.session.project().tasks.length;
      const counted = countMessage(this.messages.notices.imported, taskCount, this.locale);
      this.#notify('info', fillMessage(counted, { file: imported.fileName }));
    }
  }

  /** Saves the project to its file, asking where for a project that has none yet. */
  async save(): Promise<void> {
    this.#showResult(await this.#files.save());
    this.#hasFile = this.#files.hasFile();
    await this.loadRecentProjects();
  }

  /** Asks where to save the project, then saves it there, telling whether it was saved. */
  async saveAs(): Promise<boolean> {
    const saved = await this.#files.saveAs();
    this.#showResult(saved);
    this.#hasFile = this.#files.hasFile();
    await this.loadRecentProjects();
    return saved.ok;
  }

  /** Writes the project as a CSV table or a JSON file where the user chooses, suggesting the project name, and tells the name of the file written. */
  async exportFile(kind: ExchangeKind): Promise<void> {
    const project = this.project;
    if (project === null) {
      return;
    }
    const text = kind === 'json' ? exportProjectJson(project) : await this.#csvText(project);
    if (text === null) {
      return;
    }
    const exported = await this.#files.exportFile(kind, text, project.name);
    if (exported.ok) {
      this.#notify(
        'info',
        fillMessage(this.messages.notices.exported, { file: exported.value.fileName }),
      );
    }
    this.#showResult(exported);
  }

  /** Prints a document of the open project to PDF, telling the user once it is written, and returning the size of a PDF heavier than expected that was kept back, or null when nothing more is to be decided. */
  async exportPdf(document: PrintDocument): Promise<HeavyPdf | null> {
    const project = this.project;
    if (project === null) {
      return null;
    }
    const exported = await this.#files.exportPdf(document, project.name);
    if (!exported.ok) {
      this.#showPdfFailure(exported);
      return null;
    }
    const outcome = exported.value;
    if (outcome.kind === 'heavy') {
      return { bytes: outcome.bytes, pages: outcome.pages };
    }
    this.#pdfWritten(outcome.fileName);
    return null;
  }

  /** Writes the PDF kept back for being heavier than expected, as it is or made lighter without the browser as the user chose, telling whether it was written. */
  async saveHeldPdf(lighter = false): Promise<boolean> {
    const saved = await (lighter ? this.#files.exportLighterPdf() : this.#files.saveHeldPdf());
    if (saved.ok) {
      this.#pdfWritten(saved.value.fileName);
      return true;
    }
    this.#showPdfFailure(saved);
    return false;
  }

  /** Tells the user a PDF was written and closes the window of the export. */
  #pdfWritten(fileName: string): void {
    this.#notify('info', fillMessage(this.messages.notices.exported, { file: fileName }));
    this.#pdfExport = null;
  }

  /** Tells the user why a PDF was not written, a PDF too large having its own message. */
  #showPdfFailure(result: ActionResult<unknown>): void {
    if (!result.ok && result.error.code === 'TOO_LARGE') {
      this.#notify('error', this.messages.print.tooLarge);
      return;
    }
    this.#showResult(result);
  }

  /** Renames the project, telling whether the name was accepted and telling the user why when the project or a running file action refuses it. */
  rename(name: string): boolean {
    const trimmed = name.trim();
    const session = this.#session;
    if (session === null || trimmed === '' || trimmed === this.project?.name) {
      return false;
    }
    if (this.#refuseWhileFileActionRuns() || this.#refuseInReadOnly()) {
      return false;
    }
    const renamed = session.apply({ type: 'updateProject', fields: { name: trimmed } });
    if (!renamed.ok) {
      this.#notify('error', editErrorMessage(this.messages, renamed.error[0].code));
    }
    return renamed.ok;
  }

  /** Opens or closes a summary task from the keyboard, doing nothing for a task that is not a summary or already in that state. */
  setSummaryOpen(id: TaskId, open: boolean): void {
    const isSummary = this.project?.tasks.some((task) => task.id === id && task.kind === 'summary');
    if (isSummary === true && this.#collapsed.has(id) === open) {
      this.#collapsed = toggledSummary(this.#collapsed, id);
    }
  }

  /** Opens or closes a summary task. */
  toggleSummary(id: TaskId): void {
    this.#collapsed = toggledSummary(this.#collapsed, id);
  }

  /** Applies a change built from the current project, telling the user why when it is refused. */
  edit(build: EditBuild): boolean {
    const refusal = this.tryEdit(build);
    if (refusal !== null) {
      this.#notify('error', refusal);
    }
    return refusal === null;
  }

  /** Applies a change built from the current project, returning why it was refused, as while a file action runs, or null once applied, telling when the project start moved earlier to make room for a task. */
  tryEdit(build: EditBuild): string | null {
    const previousStart = this.project?.startDate;
    const refusal = this.#tryExplainedEdit(build, (issue) =>
      issueMessage(this.messages, issue.code),
    );
    if (refusal === null && previousStart !== undefined) {
      this.#notifyStartMove(previousStart);
    }
    return refusal;
  }

  /** Tells whether the list of conflicts is shown, which it stops being for good once no conflict is left. */
  get conflictsOpen(): boolean {
    return this.#conflictsOpen;
  }

  /** Shows the list of conflicts, or hides it, showing it only while there are conflicts. */
  toggleConflicts(): void {
    this.#conflictsOpen = !this.#conflictsOpen && this.conflictCount > 0;
  }

  /** Selects the first task of a person or team conflict that the project still has, opening its summaries, and asks the workspace to show the start of the conflict, or tells the user to wait when its tasks were deleted since the schedule. */
  showConflict(conflict: TagConflict): void {
    this.#revealConflict(conflict.taskIds, conflict.start);
  }

  /** Selects the task that does not meet one of its dates, opening the summaries that hide it, and asks the workspace to show its end, telling the user to wait when the task was deleted after the schedule was computed. */
  showDateConflict(line: DateConflictLine): void {
    this.#revealConflict([line.conflict.taskId], line.end);
  }

  /** Selects the first of the tasks of a conflict that the project still has, opening the summaries that hide it, and asks the workspace to show an instant on its row, telling the user to wait when none is left. */
  #revealConflict(taskIds: readonly TaskId[], hour: ProjectHour): void {
    const project = this.project;
    if (project === null) {
      return;
    }
    const taskId = taskIds.find((id) => project.tasks.some((task) => task.id === id));
    if (taskId === undefined) {
      this.#notify('warning', this.messages.editErrors.SCHEDULE_PENDING);
      return;
    }
    this.#collapsed = withAncestorsOpen(this.#collapsed, project.tasks, taskId);
    this.#selectedTaskId = taskId;
    this.#revealRequest = { taskId, hour };
  }

  /** Returns the project and moment of the export to PDF being prepared, or null when its window is closed. */
  get pdfExport(): PdfExportOpening | null {
    return this.#pdfExport;
  }

  /** Opens the window that prepares an export of the open project to PDF, dated now. */
  openPdfExport(): void {
    const session = this.#session;
    if (this.project !== null && session !== null) {
      this.#pdfExport = { documentId: session.documentId, exportedAt: this.#context.now() };
    }
  }

  /** Closes the window that prepares an export to PDF, the main process forgetting any PDF it kept back for it. */
  closePdfExport(): void {
    if (this.#pdfExport === null) {
      return;
    }
    this.#pdfExport = null;
    this.#discardHeldPdf();
  }

  /** Returns the window of the shared plan that is open, sharing or joining, or null. */
  get collaborationWindow(): CollaborationWindow | null {
    return this.#collaborationWindow;
  }

  /** Returns why the open plan could not be shared the latest time, or null. */
  get shareFailure(): CollaborationFailure | null {
    return this.#shareFailure;
  }

  /** Opens the window that shares the open project, which first asks whether to share it on this network or through a relay. */
  async openShare(): Promise<void> {
    if (this.project === null || !(await this.#settingsRead())) {
      return;
    }
    this.#shareFailure = null;
    this.#collaborationWindow = 'share';
  }

  /** Forgets why the open plan could not be shared, once the person chose another way to share it. */
  clearShareFailure(): void {
    this.#shareFailure = null;
  }

  /** Shares the open project, keeping why it could not be shared for the window. */
  async startSharing(): Promise<void> {
    this.#shareFailure = null;
    const shared = await this.collaboration.share();
    this.#shareFailure = shared.ok ? null : shared.error;
  }

  /** Shares the open project through a relay, keeping its address on this computer once shared and telling when it could not be kept, and why it could not be shared for the window. */
  async shareThroughRelay(address: string): Promise<void> {
    this.#shareFailure = null;
    const shared = await this.collaboration.relay.share(address);
    if (!shared.ok) {
      this.#shareFailure = shared.error;
      return;
    }
    const kept = await this.collaboration.saveSettings({ relayAddress: address.trim() });
    if (!kept.ok) {
      console.error('The address of the relay could not be kept on this computer:', kept.error);
      this.#notify('warning', this.messages.relay.addressNotKept);
    }
  }

  /** Forgets for good the plan of the open project shared through a relay whose room the relay no longer finds, giving whether it was forgotten. */
  forgetSharedPlan(): Promise<boolean> {
    return this.collaboration.relay.forgetPlan();
  }

  /** Opens the window that joins a shared plan and starts looking for the plans shared nearby. */
  async openJoin(): Promise<void> {
    if (!(await this.#settingsRead())) {
      return;
    }
    this.#collaborationWindow = 'join';
    await this.collaboration.findPlans(true);
  }

  /** Closes the window of the shared plan and, for the join window, stops looking for plans nearby and gives up a join still in progress, nearby or by a link. */
  closeCollaborationWindow(): void {
    const closed = this.#collaborationWindow;
    this.#collaborationWindow = null;
    this.#outsideLink = null;
    if (closed !== 'join') {
      return;
    }
    void this.collaboration.findPlans(false);
    if (this.collaboration.mode.kind === 'joining' || this.collaboration.relay.isStarting) {
      void this.collaboration.stop();
    }
  }

  /** Returns the changes made in read only away from the host that were just kept in a plan of their own, for the window that tells it, or null. */
  get keptChanges(): KeptChanges | null {
    return this.#keptChanges;
  }

  /** Closes the window that tells where the changes made in read only were kept. */
  closeKeptChanges(): void {
    this.#keptChanges = null;
  }

  /** Opens the plan that keeps the changes made in read only, once the user agreed about the shared plan open now, which this leaves. */
  async openKeptChanges(): Promise<void> {
    this.#keptChanges = null;
    if (await this.#readyToReplace()) {
      await this.#load(this.#files.openKept());
    }
  }

  /** Tells the person where the changes they made in read only away from the host are kept, warning when their local copy could not be written, or that they could not be kept apart and stay only in the plan open here. */
  #ownChangesKept(kept: Result<KeptOwnChanges, FileFailure>): void {
    const text = this.messages.collaboration;
    if (!kept.ok) {
      this.#notify('error', text.ownChangesNotKept, null, true);
      return;
    }
    if (!kept.value.localCopySaved) {
      this.#notify('warning', this.messages.notices.localCopyFailed);
    }
    this.#keptChanges = {
      planName: kept.value.planName,
      copyName: ownCopyName(kept.value.planName, text.ownCopyName),
    };
  }

  /** Tells the person that the host of the shared plan left and who hosts it now, this person or another. */
  #tellHostChanged(left: string | null, next: string | null): void {
    const text = this.messages.collaboration;
    const leaving = left ?? text.theHost;
    this.#notify(
      'info',
      next === null
        ? fillMessage(text.youHostNow, { left: leaving })
        : fillMessage(text.hostChanged, { left: leaving, next }),
    );
  }

  /** Reads the settings of this computer about shared plans unless read already, telling a failure to read them. */
  async #settingsRead(): Promise<boolean> {
    if (this.collaboration.settings !== null) {
      return true;
    }
    const read = await this.collaboration.loadSettings();
    this.#showResult(read);
    return read.ok;
  }

  /** Asks the main process to forget the PDF it kept back for this window, logging a failure since nothing else waits for it. */
  #discardHeldPdf(): void {
    this.#files.discardHeldPdf().then(
      (result) => {
        if (!result.ok) {
          console.error('The PDF kept back could not be forgotten:', result.error);
        }
      },
      (error: unknown) => {
        console.error('The PDF kept back could not be forgotten:', error);
      },
    );
  }

  /** Opens the settings of the open project, starting afresh. */
  openSettings(): void {
    if (this.project !== null) {
      this.settings.open();
    }
  }

  /** Applies a change of the project settings, returning why it was refused, naming the task whose hours per day or daily start no longer fit the working day, or null once applied. */
  editSettings(build: EditBuild): string | null {
    const refusal = this.#tryExplainedEdit(build, (issue, project) =>
      this.#settingsRefusal(project, issue),
    );
    if (refusal === null) {
      this.settings.release();
    }
    return refusal;
  }

  /** Freezes the plan as it is now as the baseline of the project, replacing the previous one, returning why it was refused or null, and tells in the settings how many tasks other than empty summaries could not be frozen, logging them. */
  setBaseline(): string | null {
    const current = this.currentSchedule;
    const calendar = this.calendar;
    let unfrozen: readonly SkippedTask[] = [];
    this.settings.tellBaseline(null);
    const refusal = this.editSettings((context) => {
      if (!current.ok) {
        return current;
      }
      if (current.value === null) {
        return failure('SCHEDULE_FAILED');
      }
      const takenAt = this.#baselineTime();
      if (takenAt === null || calendar === null) {
        return failure(takenAt === null ? 'CLOCK_OUT_OF_RANGE' : 'NOT_POSSIBLE');
      }
      const frozen = takeBaseline(context.project, current.value, calendar, takenAt);
      unfrozen = unfrozenTasks(frozen.skipped, context.project.tasks);
      return setBaseline(frozen.baseline);
    });
    if (refusal === null && unfrozen.length > 0) {
      console.error('Tasks could not be frozen in the baseline:', unfrozen);
      this.settings.tellBaseline(
        countMessage(this.messages.notices.baselineSkipped, unfrozen.length, this.locale),
      );
    }
    return refusal;
  }

  /** Returns the time a new baseline is taken at, the current quarter hour, or null after logging that the clock is outside the supported years. */
  #baselineTime(): ProjectHour | null {
    const moment = this.#context.now();
    const takenAt = localQuarterOf(moment);
    if (takenAt === null) {
      console.error('The clock is outside the supported years; the baseline is refused:', moment);
    }
    return takenAt;
  }

  /** Removes the baseline of the project, returning why it was refused or null. */
  clearBaseline(): string | null {
    this.settings.tellBaseline(null);
    return this.editSettings(() => clearBaseline());
  }

  /** Renames the project from its settings, returning why the name was refused or null, an unchanged name changing nothing. */
  renameFromSettings(text: string): string | null {
    const name = text.trim();
    return name === this.project?.name ? null : this.editSettings(() => renameProject(name));
  }

  /** Moves the start of the project, returning why it was refused or null, and tells in the settings how many tasks moved once the moved project is scheduled, counting a series of moves from the schedule before the first. */
  moveProjectStart(text: string): string | null {
    const previous = this.#startMove;
    const before = this.currentSchedule;
    const base =
      previous?.base ?? (before.ok && before.value !== null ? startsOf(before.value) : null);
    this.settings.tell(null);
    this.#startMove = base === null ? null : { base, project: null };
    const refusal = this.editSettings(() => setProjectStart(text));
    if (refusal !== null) {
      this.#startMove = previous;
    } else if (this.#startMove !== null) {
      this.#startMove = { base: this.#startMove.base, project: this.project };
    }
    return refusal;
  }

  /** Explains why a change of the settings was refused: a task whose hours per day or daily start no longer fit the working day is named, any other problem gets its own text. */
  #settingsRefusal(project: Project, issue: ValidationIssue): string {
    const id = taskOfCalendarIssue(issue);
    const task = project.tasks.find((candidate) => candidate.id === id);
    if (task?.kind !== 'task' || !isDailyWindowCode(issue.code)) {
      return issueMessage(this.messages, issue.code);
    }
    const text = this.messages.settings;
    return issue.code === 'INVALID_HOURS_PER_DAY'
      ? fillMessage(text.hoursPerDayTooLong, {
          name: task.name,
          hours: formatDuration(requiredHours(task.hoursPerDay), this.messages, (value) =>
            new Intl.NumberFormat(this.locale).format(value),
          ),
        })
      : fillMessage(text.dailyStartTooLate, {
          name: task.name,
          time: formatTimeOfDay(requiredHours(task.dailyStartHour)),
        });
  }

  /** Applies a change built from the current project, and returns null, or returns why it was refused, a refusal of the shared session being explained from its first problem and the project it was refused for. */
  #tryExplainedEdit(
    build: EditBuild,
    explain: (issue: ValidationIssue, project: Project) => string,
  ): string | null {
    const session = this.#session;
    const project = this.project;
    if (session === null || project === null) {
      return editErrorMessage(this.messages, 'NOT_POSSIBLE');
    }
    if (this.#fileActionRunning) {
      return this.messages.fileErrors.BUSY;
    }
    const readOnly = this.#readOnlyRefusal();
    if (readOnly !== null) {
      return readOnly;
    }
    const context = this.#editContext(project);
    if (context === null) {
      return editErrorMessage(this.messages, 'NOT_POSSIBLE');
    }
    const edit = build(context);
    if (!edit.ok) {
      return editErrorMessage(this.messages, edit.error);
    }
    const applied = session.applyAll(edit.value);
    if (!applied.ok) {
      return explain(applied.error[0], project);
    }
    this.#refresh();
    return null;
  }

  /** Opens the details panel of a task, or of the selected task. */
  openDetails(id: TaskId | null = this.#selectedTaskId): void {
    if (id !== null) {
      this.select(id);
      this.#detailsTaskId = id;
    }
  }

  /** Writes what a block of a task waits for, as in the task table. */
  blockWaitText(id: TaskId, block: number): string {
    return predecessorText(this.incoming.get(id), this.outline.wbsById, block);
  }

  /** Describes a task and the links that touch it, so that the details panel can tell whether it changed while open. */
  detailsBasis(id: TaskId): string {
    const project = this.project;
    return project === null ? '' : taskBasis(project, id);
  }

  /** Applies the details panel to its task, returning why it was refused, or null once applied. */
  saveDetails(draft: TaskDraft): string | null {
    const id = this.#detailsTaskId;
    const task = this.project?.tasks.find((candidate) => candidate.id === id);
    if (task === undefined) {
      return editErrorMessage(this.messages, 'NOT_POSSIBLE');
    }
    if (draft.basis !== this.detailsBasis(task.id)) {
      return editErrorMessage(this.messages, 'TASK_CHANGED');
    }
    const blockProblem = this.#blockProblem(draft);
    if (blockProblem !== null) {
      return blockProblem;
    }
    const refusal = this.tryEdit((context) => {
      const built = taskFromDraft(task, draft, context.dayHours, context.project.options);
      return built.ok ? replaceTask(context, built.value, draft.blocks) : built;
    });
    if (refusal === null) {
      this.#detailsTaskId = null;
    }
    return refusal;
  }

  /** Adds a task after the selected one, selects it and asks the table to edit its name, telling the user when the project refuses it. */
  addTask(): void {
    const added: TaskId[] = [];
    const applied = this.edit((context) => {
      const inserted = insertTask(context, this.#selectedTaskId, this.messages.table.newTask);
      added.push(inserted.taskId);
      return { ok: true, value: inserted.operations };
    });
    const [taskId] = added;
    if (applied && taskId !== undefined) {
      this.#selectedTaskId = taskId;
      this.#editRequest = { taskId, column: 'name' };
    }
  }

  /** Applies a change to the selected task, doing nothing when no task is selected. */
  editSelected(build: (context: EditContext, id: TaskId) => Edit): void {
    const id = this.#selectedTaskId;
    if (id !== null) {
      this.edit((context) => build(context, id));
    }
  }

  /** Deletes the selected task and everything under it, then selects the row that takes its place. */
  deleteSelected(): void {
    const id = this.#selectedTaskId;
    if (id === null) {
      return;
    }
    const index = this.outline.rowIndexById.get(id) ?? 0;
    if (this.edit((context) => deleteTasks(context, [id]))) {
      const rows = this.outline.rows;
      this.#selectedTaskId = rows[Math.min(index, rows.length - 1)]?.task.id ?? null;
    }
  }

  /** Undoes the latest local change, unless a file action runs. */
  undo(): void {
    if (this.#refuseWhileFileActionRuns() || this.#refuseInReadOnly()) {
      return;
    }
    this.settings.restart();
    this.#showHistoryStep(this.#session?.history.undo(), this.messages.notices.undoFailed);
  }

  /** Redoes the latest undone change, unless a file action runs. */
  redo(): void {
    if (this.#refuseWhileFileActionRuns() || this.#refuseInReadOnly()) {
      return;
    }
    this.settings.restart();
    this.#showHistoryStep(this.#session?.history.redo(), this.messages.notices.redoFailed);
  }

  /** Returns why the plan cannot change while this person is in read only in a shared plan, naming the host who can let them edit, or null. */
  #readOnlyRefusal(): string | null {
    if (!this.collaboration.isReadOnly) {
      return null;
    }
    const host = this.collaboration.hostName;
    return host === null
      ? this.messages.collaboration.readOnlyWithoutHost
      : fillMessage(this.messages.collaboration.readOnly, { host });
  }

  /** Tells the user that the plan cannot change while they are in read only in a shared plan, telling whether they are. */
  #refuseInReadOnly(): boolean {
    const refusal = this.#readOnlyRefusal();
    if (refusal !== null) {
      this.#notify('error', refusal);
    }
    return refusal !== null;
  }

  /** Tells the user that the project cannot change while a file action runs, telling whether one runs. */
  #refuseWhileFileActionRuns(): boolean {
    if (this.#fileActionRunning) {
      this.#notify('error', this.messages.fileErrors.BUSY);
    }
    return this.#fileActionRunning;
  }

  /** Tells the repairs an undone or redone step needed, or that the step could not be applied and the project was left as it was, logging why, a failed repair being an unexpected error. */
  #showHistoryStep(
    step: Result<readonly SharedRepair[], MergeFailure> | undefined,
    refusal: string,
  ): void {
    if (step === undefined) {
      return;
    }
    if (step.ok) {
      this.#notifyRepairs(step.value);
      return;
    }
    if (step.error.kind === 'repairFailed') {
      this.reportUnexpectedError(step.error.error);
      return;
    }
    console.error('The step could not be undone or redone:', step.error);
    this.#notify('warning', refusal);
  }

  /** Saves at once what is not saved yet, before the window closes. */
  flush(): Promise<void> {
    return this.#files.flush();
  }

  /** Tells the user that an action stopped on an unexpected error, which is logged for diagnosis. */
  reportUnexpectedError(error: unknown): void {
    console.error('Unexpected error:', error);
    this.#notify('error', this.messages.notices.unexpectedError);
  }

  /** Tells the user that the calendar to choose a date could not open, so the date has to be typed. */
  reportPickerUnavailable(error: unknown): void {
    console.error('The date picker could not open:', error);
    this.#notify('warning', this.messages.notices.pickerUnavailable);
  }

  /** Tells the user, once per part, that the timeline or the patterns of its bars cannot be drawn. */
  reportDrawingProblem(part: DrawingPart): void {
    if (this.#drawingProblems[part]) {
      return;
    }
    this.#drawingProblems[part] = true;
    console.error(`The ${part} could not be drawn: the canvas gave no drawing context or pattern.`);
    this.#notify('warning', this.messages.notices.drawingUnavailable[part]);
  }

  /** Shows the detailed list behind a message. */
  openReport(report: Report): void {
    this.#report = report;
  }

  /** Closes the detailed list of a message. */
  closeReport(): void {
    this.#report = null;
  }

  /** Removes a message. */
  dismiss(id: number): void {
    this.#notices = this.notices.filter((notice) => notice.id !== id);
  }

  /** Shows a project read from a file or joined, with its warnings and repairs, and returns it, or tells why it could not be read, a joined plan of a newer version of Tasklace in words of its own, and returns null. */
  async #load(
    opening: Promise<ActionResult<OpenedSession>>,
    joined = false,
  ): Promise<OpenedSession | null> {
    const opened = await opening;
    if (!opened.ok && joined && opened.error.code === 'NEWER_FORMAT') {
      this.#notify('error', this.messages.collaboration.newerJoin, null, true);
      return null;
    }
    if (!opened.ok) {
      this.#showResult(opened);
      return null;
    }
    this.#attach(opened.value.session);
    const { warnings } = opened.value;
    if (warnings.length > 0) {
      this.#notify(
        'warning',
        countMessage(this.messages.notices.importWarnings, warnings.length, this.locale),
        this.#issueReport(this.messages.report.importWarnings, warnings),
      );
    }
    this.#notifyRepairs(opened.value.session.openingRepairs);
    this.#tellLocalChanges(opened.value.localChanges);
    if (opened.value.newerLocalCopySetAside) {
      this.#notify('error', this.messages.notices.newerLocalCopySetAside, null, true);
    }
    await this.loadRecentProjects();
    return opened.value;
  }

  /** Tells what became of the changes the local copy of an opened file held: added, with the repairs they needed, or not added and set aside, or not even set aside. */
  #tellLocalChanges(outcome: LocalChangesOutcome): void {
    const text = this.messages.notices;
    if (outcome.kind === 'added') {
      this.#notify('info', text.localChangesAdded);
      this.#notifyRepairs(outcome.repairs);
    } else if (outcome.kind === 'notAdded') {
      const body = outcome.setAside ? text.localChangesNotAdded : text.localChangesLost;
      this.#notify('error', body, null, true);
    }
  }

  /** Returns what the editing commands need to know about the open project, or null, logged, when its calendar cannot be compiled, which the validation of every project rules out. */
  #editContext(project: Project): EditContext | null {
    if (this.calendar === null) {
      console.error('The calendar of the open project cannot be compiled; the change is refused.');
      return null;
    }
    return {
      project,
      outline: this.outline,
      createId: this.#context.createId,
      dayHours: this.calendar.workingHoursPerDay,
    };
  }

  /** Gives the outline of the tasks from the one shown last, building it again from nothing, and logging why, when following the changes throws. */
  #nextOutline(tasks: readonly Task[], collapsed: ReadonlySet<TaskId>): OutlineBasis {
    try {
      return nextPlanOutline(this.#outlineBasis, tasks, collapsed);
    } catch (error) {
      console.error('The outline of the plan is built again after an error:', error);
      return nextPlanOutline(null, tasks, collapsed);
    }
  }

  /** Gives the dependencies grouped by the task they lead to from the grouping shown last, grouping them again from nothing, and logging why, when following the changes throws. */
  #nextIncoming(dependencies: readonly Dependency[]): IncomingBasis {
    try {
      return nextIncoming(this.#incomingBasis, dependencies);
    } catch (error) {
      console.error('The dependencies of the plan are grouped again after an error:', error);
      return nextIncoming(null, dependencies);
    }
  }

  /** Follows the changes of a newly opened project. */
  #attach(session: SharedSession): void {
    this.#stopFollowing();
    this.#session = session;
    this.#outlineBasis = null;
    this.#incomingBasis = null;
    this.#computed = null;
    this.#peopleLines = [];
    this.#dateLines = [];
    this.#selectedTaskId = null;
    this.#editRequest = null;
    this.#revealRequest = null;
    this.#conflictsOpen = false;
    this.#forgetUnknownFloats();
    this.#detailsTaskId = null;
    this.closePdfExport();
    this.settings.close();
    this.#changedSinceOpened = false;
    this.#collapsed = NOTHING_COLLAPSED;
    this.#openedCount += 1;
    this.#stopFollowing = session.onChange(this.#queueRefresh);
    this.collaboration.attached(session);
    this.closeCollaborationWindow();
    this.#refresh();
    void this.#prepareTrialCopy(session);
  }

  /** Makes the trial copy of a newly opened session once the page has painted its plan, telling meanwhile that the plan is being got ready. */
  async #prepareTrialCopy(session: SharedSession): Promise<void> {
    this.#preparingFor = session;
    try {
      await this.#waitForPaint();
      if (this.#session === session) {
        session.prepareTrialCopy();
      }
    } catch (error) {
      console.error('The plan could not be got ready to take changes:', error);
    } finally {
      if (this.#preparingFor === session) {
        this.#preparingFor = null;
      }
    }
  }

  readonly #queueRefresh = (): void => {
    this.#changedSinceOpened = true;
    if (this.#refreshQueued) {
      return;
    }
    this.#refreshQueued = true;
    queueMicrotask(() => {
      this.#refreshQueued = false;
      this.#refresh();
    });
  };

  /** Reads the project of the session once for all the changes of a moment, asks for its schedule, and forgets the selection and the details of a task the project no longer has. */
  #refresh(): void {
    const session = this.#session;
    if (session === null) {
      return;
    }
    const project = session.project();
    if (project === this.project) {
      return;
    }
    this.#project = project;
    this.#hasFile = this.#files.hasFile();
    this.#canUndo = session.history.canUndo();
    this.#canRedo = session.history.canRedo();
    this.#scheduleStopped = false;
    this.#scheduler.request(project);
    if (this.#selectedTaskId !== null && !this.outline.wbsById.has(this.#selectedTaskId)) {
      this.#selectedTaskId = null;
    }
    if (this.#detailsTaskId !== null && !this.outline.wbsById.has(this.#detailsTaskId)) {
      this.#detailsTaskId = null;
    }
  }

  /** Gives the person or team conflicts the schedule worker described, or tells the user and logs why they could not be, listing none. */
  #describedPeople(description: ConflictDescription): readonly ConflictLine[] {
    if (description.people.ok) {
      return description.people.value;
    }
    console.error(
      'The conflicts of people and teams could not be described:',
      description.people.error,
    );
    this.#notify('error', this.messages.notices.peopleConflictsUnavailable);
    return [];
  }

  /** Gives the dates not met the schedule worker described, or tells the user and logs why they could not be, marking no task. */
  #describedDates(description: ConflictDescription): readonly DateConflictLine[] {
    if (description.dates.ok) {
      return description.dates.value;
    }
    console.error('The dates not met could not be described:', description.dates.error);
    this.#notify('error', this.messages.notices.dateConflictsUnavailable);
    return [];
  }

  /** Shows a computed schedule if it still belongs to the open project, with its conflicts, its unknown floats and the tasks a move of the project start moved, or explains why it failed. */
  #showSchedule(
    result: Result<Schedule, SchedulingFailure>,
    project: Project,
    description: ConflictDescription,
  ): void {
    if (project !== this.project) {
      return;
    }
    this.#computed = { project, schedule: result.ok ? result.value : null };
    this.#peopleLines = this.#describedPeople(description);
    this.#dateLines = this.#describedDates(description);
    if (this.conflictCount === 0) {
      this.#conflictsOpen = false;
    }
    const move = this.#startMove;
    this.#startMove = null;
    if (!result.ok) {
      this.#forgetUnknownFloats();
      this.#showScheduleFailure(result.error, project);
      return;
    }
    this.settings.clearAlert();
    this.#tellUnknownFloats(result.value);
    if (move !== null && (move.project === null || move.project === project)) {
      this.#tellMovedTasks(move.base, result.value);
    }
  }

  /** Removes the message about floats that cannot be worked out, as when another project opens or the schedule fails. */
  #forgetUnknownFloats(): void {
    const previous = this.#unknownFloatsNotice;
    this.#notices = this.notices.filter((notice) => notice.id !== previous?.id);
    this.#unknownFloatsNotice = null;
  }

  /** Tells, in one lasting message replaced when the count changes and removed once none is left, how many tasks have a float that cannot be worked out. */
  #tellUnknownFloats(schedule: Schedule): void {
    let unknown = 0;
    for (const taskFloat of schedule.floats?.values() ?? []) {
      if (taskFloat.totalFloatHours === null) {
        unknown += 1;
      }
    }
    const text =
      unknown === 0
        ? null
        : fillMessage(countMessage(this.messages.notices.unknownFloats, unknown, this.locale), {
            firstYear: String(MIN_PROJECT_YEAR),
          });
    if (text === (this.#unknownFloatsNotice?.text ?? null)) {
      return;
    }
    this.#forgetUnknownFloats();
    if (text !== null) {
      this.#unknownFloatsNotice = { text, id: this.#notify('warning', text, null, true) };
    }
  }

  /** Tells in the settings how many tasks a move of the project start moved, comparing their starts kept from the schedule before the move with the schedule of the moved project. */
  #tellMovedTasks(base: Starts, schedule: Schedule): void {
    const moved = movedTaskCount(base, schedule);
    this.settings.tell(countMessage(this.messages.settings.tasksMoved, moved, this.locale));
  }

  /** Tells the user why the schedule of a project could not be computed, with each problem and the task it concerns, and logs the cause. */
  #showScheduleFailure(failure: SchedulingFailure, project: Project): void {
    console.error('The schedule could not be computed:', failure);
    const names: Readonly<Record<string, string>> = Object.fromEntries(
      project.tasks.map((task) => [task.id, task.name]),
    );
    const { text, entries } = scheduleFailureText(
      this.messages,
      failure,
      (id) => (Object.hasOwn(names, id) ? names[id] : undefined) ?? null,
    );
    const report =
      entries.length === 0 ? null : { title: this.messages.report.scheduleFailed, entries };
    this.settings.alertIfOpen(text);
    this.#notify('error', text, report);
  }

  /** Tells whether a draft of the details panel works fewer hours a day than the project, so that a daily start time makes sense. */
  worksPartOfDay(draft: TaskDraft): boolean {
    const dayHours = this.calendar?.workingHoursPerDay;
    if (dayHours === undefined) {
      return false;
    }
    const hours = parseDuration(draft.hoursPerDay.trim(), dayHours);
    return hours !== null && hours < dayHours;
  }

  /** Returns a draft of the details panel with one more block of one working day, or the same draft, telling the user why, when the calendar of the project cannot be compiled. */
  withAddedBlock(draft: TaskDraft): TaskDraft {
    const project = this.project;
    const context = project === null ? null : this.#editContext(project);
    if (context === null) {
      this.#notify('error', editErrorMessage(this.messages, 'NOT_POSSIBLE'));
      return draft;
    }
    return withAddedBlock(draft, context.dayHours);
  }

  /** Tells which block of the details panel has a start date that cannot be read or waits for a task or block that does not exist, or null. */
  #blockProblem(draft: TaskDraft): string | null {
    const project = this.project;
    if (project === null || draft.blocks.length < 2) {
      return null;
    }
    const unreadable = findUnreadableBlockStart(draft);
    if (unreadable !== null) {
      return fillMessage(this.messages.details.blockError, {
        number: String(unreadable + 1),
        message: editErrorMessage(this.messages, 'INVALID_DATE'),
      });
    }
    const context = this.#editContext(project);
    if (context === null) {
      return editErrorMessage(this.messages, 'NOT_POSSIBLE');
    }
    const problem = findBlockWaitProblem(context, draft.blocks);
    return problem === null
      ? null
      : fillMessage(this.messages.details.blockError, {
          number: String(problem.block + 1),
          message: editErrorMessage(this.messages, problem.error),
        });
  }

  /** Computes the CSV table of a project in the regional format of the system, reusing the schedule already computed for that very project and computing it otherwise. */
  async #csvText(project: Project): Promise<string | null> {
    const computed = this.#computed;
    const known = computed?.project === project ? computed.schedule : null;
    const schedule = known === null ? scheduleProject(project) : success(known);
    if (!schedule.ok) {
      this.#showScheduleFailure(schedule.error, project);
      return null;
    }
    const format = await this.#context.bridge.regionalFormat();
    const text = exportProjectCsv(project, schedule.value, format);
    if (!text.ok) {
      this.#notify('error', this.messages.notices.exportFailed[text.error]);
      return null;
    }
    return text.value;
  }

  /** Tells the user why a file action failed, with the list of the problems found when there are any, a canceled action needing no message. */
  #showResult(result: ActionResult<unknown>): void {
    if (result.ok) {
      return;
    }
    const text = fileErrorMessage(this.messages, result.error.code);
    if (text === null) {
      return;
    }
    this.#notify('error', text, this.#failureReport(result.error));
  }

  /** Lists why a file action failed: the problems found in a file, or for a project that could not be saved before another, the failure of that save and its problems, or null when there is nothing more to tell. */
  #failureReport(failure: ActionFailure): Report | null {
    if (failure.code === 'UNSAVED_PROJECT') {
      return failure.cause === null ? null : this.#causeReport(failure.cause);
    }
    const issues = issuesOf(failure);
    return issues.length === 0 ? null : this.#issueReport(this.messages.report.fileFailed, issues);
  }

  /** Lists the failure of the save that kept the open project, then the problems it found. */
  #causeReport(cause: ActionFailure): Report {
    const issues = issuesOf(cause);
    const reason = fileErrorMessage(this.messages, cause.code);
    return {
      title: this.messages.report.saveFailed,
      entries: [
        ...(reason === null ? [] : [reason]),
        ...issues.map((issue) => issueText(this.messages, issue)),
      ],
    };
  }

  /** Tells the user that the project now starts earlier, so that a task placed before it fits. */
  #notifyStartMove(previousStart: ProjectHour): void {
    const start = this.project?.startDate;
    if (start !== undefined && start < previousStart) {
      const date = createDayFormatter(this.locale)(start);
      this.#notify('info', fillMessage(this.messages.notices.projectStartMoved, { date }));
    }
  }

  /** Tells the user that changes were adjusted to keep the project valid, with the list of each adjustment and the task it concerns. */
  #notifyRepairs(repairs: readonly SharedRepair[]): void {
    if (repairs.length === 0) {
      return;
    }
    const names: Readonly<Record<string, string>> = Object.fromEntries(
      this.project?.tasks.map((task) => [task.id, task.name]) ?? [],
    );
    const entries = repairs.map((repair) =>
      repairText(
        this.messages,
        repair,
        (id) => (Object.hasOwn(names, id) ? names[id] : undefined) ?? null,
      ),
    );
    this.#notify(
      'warning',
      countMessage(this.messages.notices.repairs, repairs.length, this.locale),
      { title: this.messages.report.repairs, entries },
    );
  }

  /** Builds the detailed list of the problems or warnings of a file, each with its place. */
  #issueReport(title: string, issues: readonly ReportedIssue[]): Report {
    return { title, entries: issues.map((issue) => issueText(this.messages, issue)) };
  }

  /** Shows the failure of an action the user did not start, such as an automatic save. */
  #reportError(error: unknown): void {
    if (error instanceof FileActionError) {
      this.#showResult({ ok: false, error: error.failure });
      return;
    }
    this.#notify('error', this.messages.fileErrors.TASK_FAILED);
    console.error('A file action failed unexpectedly:', error);
  }

  /** Adds a message and returns its identifier, replacing the same message already shown so that it is shown once with its latest details, a message with details, an action or asked to last staying until the user dismisses it. */
  #notify(
    kind: NoticeKind,
    text: string,
    report: Report | null = null,
    lasting = report !== null,
    action: NoticeAction | null = null,
  ): number {
    this.#nextNoticeId += 1;
    const others = this.notices.filter((notice) => notice.text !== text);
    const kept = lasting || action !== null;
    this.#notices = [
      ...others,
      { id: this.#nextNoticeId, kind, text, report, lasting: kept, action },
    ];
    return this.#nextNoticeId;
  }
}
