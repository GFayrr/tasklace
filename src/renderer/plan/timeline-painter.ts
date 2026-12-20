import type { CompiledCalendar } from '../../core/calendar/compile-calendar';
import { isWorkingDay } from '../../core/calendar/working-time';
import type { DayRange } from '../../core/model/calendar';
import type { BaselineEntry, Dependency, TagId, TaskId } from '../../core/model/project';
import type { TaskFloat } from '../../core/scheduling/backward-pass';
import type { Schedule } from '../../core/scheduling/schedule-project';
import { valueAt } from '../../core/table-value';
import type { TagPattern } from '../../core/tags/tag-appearance';
import {
  dayIndexOf,
  fromQuarters,
  HOURS_PER_DAY,
  QUARTER_HOUR,
  QUARTERS_PER_DAY,
  startOfDay,
  type ProjectHour,
} from '../../core/time';
import { barEdgeOf } from '../theme/bar-edge';
import { isDarkTheme } from '../../core/theme/contrast';
import type { Theme } from '../../core/theme/theme';
import type { PatternInk } from './bar-patterns';
import type { PlanRow, TaskLookup } from './plan-outline';
import { paleOn, type TagStyle } from './tag-styles';
import type { ScaleTicks, ZoomLevel } from './time-scale';
import {
  LINK_HANDLE_RADIUS,
  linkHandleCenter,
  linkHandles,
  type DragPreview,
} from './timeline-gestures';
import {
  BAR_HEIGHT,
  deadlineOf,
  dependencyArrow,
  hourAt,
  MILESTONE_SIZE,
  ROW_HEIGHT,
  rowShape,
  SUMMARY_HEIGHT,
  xOf,
  type Point,
  type RowShape,
  type TimelineFrame,
} from './timeline-geometry';

/** The drawing calls the body of the timeline makes, which the screen canvas and the print canvas both provide. */
export type TimelineBodyContext = Pick<
  CanvasRenderingContext2D,
  | 'fillStyle'
  | 'strokeStyle'
  | 'lineWidth'
  | 'save'
  | 'restore'
  | 'translate'
  | 'scale'
  | 'setLineDash'
  | 'beginPath'
  | 'moveTo'
  | 'lineTo'
  | 'closePath'
  | 'arc'
  | 'roundRect'
  | 'fill'
  | 'stroke'
  | 'fillRect'
  | 'strokeRect'
  | 'clip'
>;

export interface Viewport {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

export interface TimelineScene {
  readonly frame: TimelineFrame;
  readonly zoom: ZoomLevel;
  readonly rows: readonly PlanRow[];
  readonly rowIndexById: TaskLookup<number>;
  readonly schedule: Schedule | null;
  readonly dependencies: readonly Dependency[];
  readonly calendar: CompiledCalendar | null;
  readonly nonWorkingPeriods: readonly DayRange[];
  readonly theme: Theme;
  readonly tagStyles: ReadonlyMap<TagId, TagStyle>;
  readonly conflictTaskIds: ReadonlySet<TaskId>;
  readonly deadlines: DeadlineMarks | null;
  readonly baseline: ReadonlyMap<TaskId, BaselineEntry> | null;
  readonly selectedTaskId: TaskId | null;
  readonly presence: ReadonlyMap<TaskId, string>;
  readonly today: ProjectHour | null;
  readonly showFloatLines: boolean;
  readonly preview: DragPreview | null;
  readonly patternFor: (pattern: TagPattern, ink: PatternInk) => CanvasPattern | null;
}

export interface DeadlineMarks {
  readonly missedTaskIds: ReadonlySet<TaskId>;
}

export interface RowRange {
  readonly first: number;
  readonly last: number;
}

export interface HourInterval {
  readonly start: ProjectHour;
  readonly end: ProjectHour;
}

interface PixelInterval {
  readonly start: number;
  readonly end: number;
}

interface BarLook {
  readonly color: string;
  readonly edge: string;
  readonly pale: string;
  readonly pattern: CanvasPattern | null;
  readonly palePattern: CanvasPattern | null;
  readonly top: number;
  readonly outlined: boolean;
}

const HALF = 2;
const BAR_RADIUS = 5;
const SUMMARY_TIP = 6;
const ARROW_HEAD = 5;
const ARROW_WIDTH = 1.5;
const OUTLINE_WIDTH = 2;
const CRITICAL_MARK_HEIGHT = 3;
const CRITICAL_MARK_GAP = 2;
const FLOAT_DASH = [4, 3];
const FLOAT_LINE_WIDTH = 1.5;
const TODAY_WIDTH = 2;
const GHOST_HEIGHT = 3;
const GHOST_INSET = 2;
const GHOST_MIN_WIDTH = 2;
const GHOST_MILESTONE_SIZE = 6;
const GHOST_OUTLINE_WIDTH = 1.5;
const DEADLINE_WIDTH = 2;
const DEADLINE_INSET = 2;
const DEADLINE_HEAD_WIDTH = 10;
const DEADLINE_HEAD_HEIGHT = 6;
const PREVIEW_DASH = [4, 3];
const HALF_PIXEL = 0.5;
const PRESENCE_BAND_GROUND_SHARE = 0.92;
const PRESENCE_EDGE_GROUND_SHARE = 0.45;
const PRESENCE_EDGE_HEIGHT = 1;
const DAY_OFF_HEIGHT = 6;
const SPLIT_GAP_DASH = [2, 3];
const BLOCK_TARGET_MARGIN = 3;
const SPLIT_GAP_WIDTH = 1.5;
const SCALE_ROW_HEIGHT = 24;
const LABEL_PADDING = 6;
const UPPER_FONT = '600 12px Jost, "Segoe UI", sans-serif';
const LOWER_FONT = '11px Jost, "Segoe UI", sans-serif';

/** Returns the rows that a viewport shows, at least partly. */
export function visibleRows(viewport: Viewport, rowCount: number): RowRange {
  const first = Math.max(0, Math.floor(viewport.top / ROW_HEIGHT));
  const last = Math.min(rowCount - 1, Math.floor((viewport.top + viewport.height) / ROW_HEIGHT));
  return { first, last };
}

/** Lists the non-working periods between two instants: whole days off and, at the hour zoom, the hours outside the working hours, and at the month zoom, where a day is only a few pixels wide, only the periods off entered by the user. */
export function nonWorkingIntervals(
  calendar: CompiledCalendar,
  periods: readonly DayRange[],
  from: ProjectHour,
  to: ProjectHour,
  zoom: ZoomLevel,
): HourInterval[] {
  if (zoom === 'month') {
    return mergeIntervals(
      [...periods]
        .sort((left, right) => left.firstDay - right.firstDay)
        .map((period) => ({
          start: startOfDay(period.firstDay),
          end: startOfDay(period.lastDay + 1),
        }))
        .filter((interval) => interval.end > from && interval.start < to),
    );
  }
  const intervals: HourInterval[] = [];
  for (let day = dayIndexOf(from); startOfDay(day) < to; day += 1) {
    const dayStart = startOfDay(day);
    if (!isWorkingDay(calendar, day)) {
      intervals.push({ start: dayStart, end: dayStart + HOURS_PER_DAY });
    } else if (zoom === 'hour') {
      intervals.push(...offHours(calendar.workingQuarterStartHours, dayStart));
    }
  }
  return mergeIntervals(intervals);
}

/** Splits a time span into the parts on working days and the whole days off between them, such as a weekend inside a task. */
export function splitAtDaysOff(
  calendar: CompiledCalendar,
  start: ProjectHour,
  end: ProjectHour,
): { readonly parts: HourInterval[]; readonly daysOff: HourInterval[] } {
  const parts: HourInterval[] = [];
  const daysOff: HourInterval[] = [];
  let partStart = start;
  for (let day = dayIndexOf(start); startOfDay(day) < end; day += 1) {
    if (isWorkingDay(calendar, day)) {
      continue;
    }
    const offStart = Math.max(start, startOfDay(day));
    const offEnd = Math.min(end, startOfDay(day + 1));
    if (offStart > partStart) {
      parts.push({ start: partStart, end: offStart });
    }
    daysOff.push({ start: offStart, end: offEnd });
    partStart = offEnd;
  }
  if (partStart < end) {
    parts.push({ start: partStart, end });
  }
  return { parts, daysOff: mergeIntervals(daysOff) };
}

/** Draws the rows of the timeline that a viewport shows: non-working periods, row lines, selection, links, baseline ghosts, bars, deadlines, link handles, the dragged preview and the today line when the scene has one. */
export function paintTimelineBody(
  context: TimelineBodyContext,
  scene: TimelineScene,
  viewport: Viewport,
): void {
  context.save();
  context.fillStyle = scene.theme.surface;
  context.fillRect(0, 0, viewport.width, viewport.height);
  context.translate(-viewport.left, -viewport.top);
  paintNonWorking(context, scene, viewport);
  const range = visibleRows(viewport, scene.rows.length);
  paintRowLines(context, scene, viewport, range);
  paintPresence(context, scene, viewport, range);
  const shapes = visibleShapes(scene, range);
  paintSelection(context, scene, viewport);
  paintArrows(context, scene, range);
  paintBaseline(context, scene, range);
  shapes.forEach((shape) => {
    paintShape(context, scene, shape);
  });
  paintDeadlines(context, scene, range);
  paintLinkHandles(context, scene, shapes);
  paintPreview(context, scene);
  paintToday(context, scene, viewport);
  context.restore();
}

/** Draws the two rows of labels of the time scale, the labels of long periods staying in view. */
export function paintTimelineHeader(
  context: CanvasRenderingContext2D,
  scene: TimelineScene,
  viewport: Viewport,
  ticks: ScaleTicks,
): void {
  const { theme, frame } = scene;
  context.save();
  context.fillStyle = theme.background;
  context.fillRect(0, 0, viewport.width, viewport.height);
  context.translate(-viewport.left, 0);
  context.strokeStyle = theme.border;
  context.lineWidth = 1;
  context.textBaseline = 'middle';
  context.font = UPPER_FONT;
  context.fillStyle = theme.text;
  for (const tick of ticks.upper) {
    const start = xOf(frame, tick.start);
    const end = xOf(frame, tick.end);
    verticalLine(context, end, 0, SCALE_ROW_HEIGHT);
    const labelX = Math.max(start, viewport.left) + LABEL_PADDING;
    if (labelX + context.measureText(tick.label).width < end - LABEL_PADDING) {
      context.fillText(tick.label, labelX, SCALE_ROW_HEIGHT / HALF);
    }
  }
  context.font = LOWER_FONT;
  context.fillStyle = theme.textSecondary;
  context.textAlign = 'center';
  for (const tick of ticks.lower) {
    const start = xOf(frame, tick.start);
    const end = xOf(frame, tick.end);
    verticalLine(context, start, SCALE_ROW_HEIGHT, SCALE_ROW_HEIGHT * HALF);
    if (context.measureText(tick.label).width + LABEL_PADDING < end - start) {
      context.fillText(tick.label, (start + end) / HALF, SCALE_ROW_HEIGHT * 1.5);
    }
  }
  context.beginPath();
  context.moveTo(viewport.left, SCALE_ROW_HEIGHT + 0.5);
  context.lineTo(viewport.left + viewport.width, SCALE_ROW_HEIGHT + 0.5);
  context.moveTo(viewport.left, viewport.height - 0.5);
  context.lineTo(viewport.left + viewport.width, viewport.height - 0.5);
  context.stroke();
  context.restore();
}

/** Shades the days off and, at the hour zoom, the hours outside the working hours. */
function paintNonWorking(
  context: TimelineBodyContext,
  scene: TimelineScene,
  viewport: Viewport,
): void {
  if (scene.calendar === null) {
    return;
  }
  const from = hourAt(scene.frame, viewport.left);
  const to = hourAt(scene.frame, viewport.left + viewport.width);
  context.fillStyle = scene.theme.nonWorking;
  const intervals = nonWorkingIntervals(
    scene.calendar,
    scene.nonWorkingPeriods,
    from,
    to,
    scene.zoom,
  );
  for (const interval of intervals) {
    const start = xOf(scene.frame, interval.start);
    context.fillRect(start, viewport.top, xOf(scene.frame, interval.end) - start, viewport.height);
  }
}

/** Draws a thin line under each visible row. */
function paintRowLines(
  context: TimelineBodyContext,
  scene: TimelineScene,
  viewport: Viewport,
  range: RowRange,
): void {
  context.strokeStyle = scene.theme.gridLine;
  context.lineWidth = 1;
  context.beginPath();
  for (let row = range.first; row <= range.last; row += 1) {
    const y = (row + 1) * ROW_HEIGHT - 0.5;
    context.moveTo(viewport.left, y);
    context.lineTo(viewport.left + viewport.width, y);
  }
  context.stroke();
}

/** Draws a faint band in the color of a person across each visible row another person is on, with a thin edge above and below. */
function paintPresence(
  context: TimelineBodyContext,
  scene: TimelineScene,
  viewport: Viewport,
  range: RowRange,
): void {
  for (let row = range.first; row <= range.last; row += 1) {
    const color = scene.presence.get(valueAt(scene.rows, row).task.id);
    if (color === undefined) {
      continue;
    }
    const top = row * ROW_HEIGHT;
    const height = ROW_HEIGHT - 1;
    context.fillStyle = paleOn(scene.theme, color, PRESENCE_BAND_GROUND_SHARE);
    context.fillRect(viewport.left, top, viewport.width, height);
    context.fillStyle = paleOn(scene.theme, color, PRESENCE_EDGE_GROUND_SHARE);
    context.fillRect(viewport.left, top, viewport.width, PRESENCE_EDGE_HEIGHT);
    context.fillRect(
      viewport.left,
      top + height - PRESENCE_EDGE_HEIGHT,
      viewport.width,
      PRESENCE_EDGE_HEIGHT,
    );
  }
}

/** Highlights the row of the selected task. */
function paintSelection(
  context: TimelineBodyContext,
  scene: TimelineScene,
  viewport: Viewport,
): void {
  const row =
    scene.selectedTaskId === null ? undefined : scene.rowIndexById.get(scene.selectedTaskId);
  if (row === undefined) {
    return;
  }
  context.fillStyle = scene.theme.selection;
  context.fillRect(viewport.left, row * ROW_HEIGHT, viewport.width, ROW_HEIGHT - 1);
}

/** Computes the shapes of the visible rows. */
function visibleShapes(scene: TimelineScene, range: RowRange): RowShape[] {
  const shapes: RowShape[] = [];
  for (let index = range.first; index <= range.last; index += 1) {
    const shape = shapeAt(scene, index);
    if (shape !== null) {
      shapes.push(shape);
    }
  }
  return shapes;
}

/** Computes the shape of one row, or null when the row has no dates yet. */
function shapeAt(scene: TimelineScene, index: number): RowShape | null {
  const row = scene.rows[index];
  return row === undefined || scene.schedule === null
    ? null
    : rowShape(row, index, scene.schedule, scene.frame);
}

/** Draws one bar, milestone or summary, outlining a bar or milestone whose task is in a person or team conflict or misses one of its dates. */
function paintShape(context: TimelineBodyContext, scene: TimelineScene, shape: RowShape): void {
  const top = shape.row * ROW_HEIGHT;
  if (shape.kind === 'summary') {
    paintSummary(context, scene.theme.text, shape.start, shape.end, top);
    return;
  }
  const task = scene.rows[shape.row]?.task;
  const tagId = task !== undefined && task.kind !== 'summary' ? task.tagId : null;
  const style = tagId === null ? undefined : scene.tagStyles.get(tagId);
  const outlined = scene.conflictTaskIds.has(shape.taskId);
  const taskFloat = scene.schedule?.floats?.get(shape.taskId);
  if (shape.kind === 'milestone') {
    const color = style?.color ?? scene.theme.text;
    paintMilestone(context, color, barEdgeOf(scene.theme, color), shape.x, top);
    if (outlined) {
      paintMilestoneOutline(context, scene.theme.error, shape.x, top);
    }
    paintFloat(context, scene, taskFloat, [{ start: shape.x, end: shape.x }], top);
    return;
  }
  const color = style?.color ?? scene.theme.bar;
  const pale = paleOn(scene.theme, color);
  const edge = barEdgeOf(scene.theme, color);
  const barTop = top + (ROW_HEIGHT - BAR_HEIGHT) / HALF;
  shape.segments.slice(1).forEach((segment, index) => {
    const previous = shape.segments[index];
    const gapStart = previous === undefined ? segment.x : previous.x + previous.width;
    paintSplitGap(context, edge, gapStart, segment.x, top + ROW_HEIGHT / HALF);
  });
  const patterns = patternsOf(scene, style?.pattern ?? null);
  const bar = { color, edge, pale, ...patterns, top: barTop, outlined };
  for (const segment of shape.segments) {
    const fillEnd = segment.x + segment.filled;
    const pieces = piecesOf(scene, segment.x, segment.x + segment.width);
    pieces.daysOff.forEach((dayOff) => {
      context.fillStyle = pale;
      context.fillRect(
        dayOff.start,
        top + (ROW_HEIGHT - DAY_OFF_HEIGHT) / HALF,
        dayOff.end - dayOff.start,
        DAY_OFF_HEIGHT,
      );
    });
    pieces.parts.forEach((part) => {
      paintBarPart(context, scene, bar, part, fillEnd);
    });
  }
  const blocks = shape.segments.map((segment) => ({
    start: segment.x,
    end: segment.x + segment.width,
  }));
  paintFloat(context, scene, taskFloat, blocks, top);
}

/** Gives the pattern of a tag for the filled part of a bar and for its pale part, whose ground is dark on a dark theme and so takes a light ink. */
function patternsOf(
  scene: TimelineScene,
  pattern: TagPattern | null,
): Pick<BarLook, 'pattern' | 'palePattern'> {
  if (pattern === null) {
    return { pattern: null, palePattern: null };
  }
  const filled = scene.patternFor(pattern, 'dark');
  return {
    pattern: filled,
    palePattern: isDarkTheme(scene.theme) ? scene.patternFor(pattern, 'light') : filled,
  };
}

/** Underlines each block of a critical task in the action color, or, with float lines shown, draws the total float of a task that can slip as a dash from the end of its last block to a later latest finish, nothing without critical path. */
function paintFloat(
  context: TimelineBodyContext,
  scene: TimelineScene,
  taskFloat: TaskFloat | undefined,
  blocks: readonly PixelInterval[],
  top: number,
): void {
  if (taskFloat === undefined) {
    return;
  }
  const barBottom = top + (ROW_HEIGHT + BAR_HEIGHT) / HALF;
  if (taskFloat.isCritical) {
    context.fillStyle = scene.theme.action;
    for (const block of blocks) {
      const width = Math.max(block.end - block.start, MILESTONE_SIZE);
      const left = block.start + (block.end - block.start - width) / HALF;
      context.fillRect(left, barBottom + CRITICAL_MARK_GAP, width, CRITICAL_MARK_HEIGHT);
    }
    return;
  }
  if (!scene.showFloatLines) {
    return;
  }
  const end = blocks.reduce((last, block) => Math.max(last, block.end), Number.NEGATIVE_INFINITY);
  const latest = xOf(scene.frame, taskFloat.lateFinish);
  if (latest <= end) {
    return;
  }
  const middle = top + ROW_HEIGHT / HALF;
  context.strokeStyle = scene.theme.textSecondary;
  context.lineWidth = FLOAT_LINE_WIDTH;
  context.setLineDash(FLOAT_DASH);
  context.beginPath();
  context.moveTo(end, middle);
  context.lineTo(latest, middle);
  context.stroke();
  context.setLineDash([]);
}

/** Splits the horizontal extent of a block into the parts worked and the days off it spans, in pixels. */
function piecesOf(
  scene: TimelineScene,
  left: number,
  right: number,
): { readonly parts: readonly PixelInterval[]; readonly daysOff: readonly PixelInterval[] } {
  if (scene.calendar === null) {
    return { parts: [{ start: left, end: right }], daysOff: [] };
  }
  const split = splitAtDaysOff(
    scene.calendar,
    hourAt(scene.frame, left),
    hourAt(scene.frame, right),
  );
  /** Converts a period of hours into pixels on the timeline. */
  const toPixels = (interval: HourInterval): PixelInterval => ({
    start: xOf(scene.frame, interval.start),
    end: xOf(scene.frame, interval.end),
  });
  return { parts: split.parts.map(toPixels), daysOff: split.daysOff.map(toPixels) };
}

/** Draws the pattern of a bar over one of its parts, at once when its filled and pale parts share one ink. */
function paintPatterns(
  context: TimelineBodyContext,
  { pattern, palePattern, top }: BarLook,
  start: number,
  filledWidth: number,
  width: number,
): void {
  const split = pattern === palePattern ? width : filledWidth;
  if (pattern !== null && split > 0) {
    context.fillStyle = pattern;
    context.fillRect(start, top, split, BAR_HEIGHT);
  }
  if (palePattern !== null && split < width) {
    context.fillStyle = palePattern;
    context.fillRect(start + split, top, width - split, BAR_HEIGHT);
  }
}

/** Draws one worked part of a block: pale ground, progress up to its end, pattern, outline and conflict outline. */
function paintBarPart(
  context: TimelineBodyContext,
  scene: TimelineScene,
  bar: BarLook,
  part: PixelInterval,
  fillEnd: number,
): void {
  const width = Math.max(part.end - part.start, 1);
  context.save();
  roundedRectangle(context, part.start, bar.top, width, BAR_HEIGHT);
  context.clip();
  context.fillStyle = bar.pale;
  context.fillRect(part.start, bar.top, width, BAR_HEIGHT);
  const filledWidth = Math.max(0, Math.min(fillEnd, part.end) - part.start);
  context.fillStyle = bar.color;
  context.fillRect(part.start, bar.top, filledWidth, BAR_HEIGHT);
  paintPatterns(context, bar, part.start, filledWidth, width);
  context.restore();
  context.strokeStyle = bar.edge;
  context.lineWidth = 1;
  roundedRectangle(
    context,
    part.start + HALF_PIXEL,
    bar.top + HALF_PIXEL,
    Math.max(width - 1, 1),
    BAR_HEIGHT - 1,
  );
  context.stroke();
  if (bar.outlined) {
    context.strokeStyle = scene.theme.error;
    context.lineWidth = OUTLINE_WIDTH;
    roundedRectangle(
      context,
      part.start - 1,
      bar.top - 1,
      width + OUTLINE_WIDTH,
      BAR_HEIGHT + OUTLINE_WIDTH,
    );
    context.stroke();
  }
}

/** Draws the pause between two blocks of a split task as a dotted line. */
function paintSplitGap(
  context: TimelineBodyContext,
  color: string,
  start: number,
  end: number,
  middle: number,
): void {
  context.save();
  context.setLineDash(SPLIT_GAP_DASH);
  context.strokeStyle = color;
  context.lineWidth = SPLIT_GAP_WIDTH;
  context.beginPath();
  context.moveTo(start, middle);
  context.lineTo(end, middle);
  context.stroke();
  context.restore();
}

/** Draws a summary as a thin bar with a tip at each end. */
function paintSummary(
  context: TimelineBodyContext,
  color: string,
  start: number,
  end: number,
  top: number,
): void {
  const barTop = top + (ROW_HEIGHT - SUMMARY_HEIGHT) / HALF - SUMMARY_TIP / HALF;
  context.fillStyle = color;
  context.fillRect(start, barTop, Math.max(end - start, 1), SUMMARY_HEIGHT);
  context.beginPath();
  context.moveTo(start, barTop + SUMMARY_HEIGHT);
  context.lineTo(start + SUMMARY_TIP, barTop + SUMMARY_HEIGHT);
  context.lineTo(start, barTop + SUMMARY_HEIGHT + SUMMARY_TIP);
  context.moveTo(end, barTop + SUMMARY_HEIGHT);
  context.lineTo(end - SUMMARY_TIP, barTop + SUMMARY_HEIGHT);
  context.lineTo(end, barTop + SUMMARY_HEIGHT + SUMMARY_TIP);
  context.fill();
}

/** Draws a milestone as a diamond centred on its date, with an edge around it when its edge has another color. */
function paintMilestone(
  context: TimelineBodyContext,
  color: string,
  edge: string,
  x: number,
  top: number,
): void {
  const middle = top + ROW_HEIGHT / HALF;
  const half = MILESTONE_SIZE / HALF;
  context.fillStyle = color;
  context.beginPath();
  context.moveTo(x, middle - half);
  context.lineTo(x + half, middle);
  context.lineTo(x, middle + half);
  context.lineTo(x - half, middle);
  context.closePath();
  context.fill();
  if (edge !== color) {
    context.strokeStyle = edge;
    context.lineWidth = 1;
    context.stroke();
  }
}

/** Draws where each visible task was planned in the baseline, as a thin pale bar at the top of its row or a small hollow diamond for a milestone, drawing nothing without a baseline shown. */
function paintBaseline(context: TimelineBodyContext, scene: TimelineScene, range: RowRange): void {
  const entries = scene.baseline;
  if (entries === null) {
    return;
  }
  const color = paleOn(scene.theme, scene.theme.textSecondary);
  for (let index = range.first; index <= range.last; index += 1) {
    const task = valueAt(scene.rows, index).task;
    const entry = entries.get(task.id);
    if (entry !== undefined) {
      paintGhost(context, scene, color, entry, index * ROW_HEIGHT);
    }
  }
}

/** Draws the ghost of one baseline entry on its row, a bar for a frozen period and a diamond for a frozen instant. */
function paintGhost(
  context: TimelineBodyContext,
  scene: TimelineScene,
  color: string,
  entry: BaselineEntry,
  top: number,
): void {
  const start = xOf(scene.frame, entry.start);
  const ghostTop = top + GHOST_INSET;
  if (entry.end > entry.start) {
    const width = Math.max(xOf(scene.frame, entry.end) - start, GHOST_MIN_WIDTH);
    context.fillStyle = color;
    context.fillRect(start, ghostTop, width, GHOST_HEIGHT);
    return;
  }
  const half = GHOST_MILESTONE_SIZE / HALF;
  const middle = ghostTop + GHOST_HEIGHT / HALF;
  context.fillStyle = scene.theme.surface;
  context.strokeStyle = scene.theme.textSecondary;
  context.lineWidth = GHOST_OUTLINE_WIDTH;
  context.beginPath();
  context.moveTo(start, middle - half);
  context.lineTo(start + half, middle);
  context.lineTo(start, middle + half);
  context.lineTo(start - half, middle);
  context.closePath();
  context.fill();
  context.stroke();
}

/** Draws the red outline of a milestone that misses one of its dates. */
function paintMilestoneOutline(
  context: TimelineBodyContext,
  color: string,
  x: number,
  top: number,
): void {
  const middle = top + ROW_HEIGHT / HALF;
  const half = MILESTONE_SIZE / HALF + OUTLINE_WIDTH;
  context.strokeStyle = color;
  context.lineWidth = OUTLINE_WIDTH;
  context.beginPath();
  context.moveTo(x, middle - half);
  context.lineTo(x + half, middle);
  context.lineTo(x, middle + half);
  context.lineTo(x - half, middle);
  context.closePath();
  context.stroke();
}

/** Draws the deadline of each visible task or milestone that has one, as an upright line through its row topped by a small triangle, in red when the task ends later, drawing nothing while deadlines are hidden. */
function paintDeadlines(context: TimelineBodyContext, scene: TimelineScene, range: RowRange): void {
  const marks = scene.deadlines;
  if (marks === null) {
    return;
  }
  for (let index = range.first; index <= range.last; index += 1) {
    const task = valueAt(scene.rows, index).task;
    const deadline = deadlineOf(task);
    if (deadline !== null) {
      const color = marks.missedTaskIds.has(task.id) ? scene.theme.error : scene.theme.action;
      paintDeadline(context, color, xOf(scene.frame, deadline), index * ROW_HEIGHT);
    }
  }
}

/** Draws one deadline marker on a row. */
function paintDeadline(context: TimelineBodyContext, color: string, x: number, top: number): void {
  const lineTop = top + DEADLINE_INSET;
  context.fillStyle = color;
  context.fillRect(
    x - DEADLINE_WIDTH / HALF,
    lineTop,
    DEADLINE_WIDTH,
    ROW_HEIGHT - DEADLINE_INSET * HALF,
  );
  context.beginPath();
  context.moveTo(x - DEADLINE_HEAD_WIDTH / HALF, lineTop);
  context.lineTo(x + DEADLINE_HEAD_WIDTH / HALF, lineTop);
  context.lineTo(x, lineTop + DEADLINE_HEAD_HEIGHT);
  context.closePath();
  context.fill();
}

/** Draws the arrows of the dependencies that cross the visible rows. */
function paintArrows(context: TimelineBodyContext, scene: TimelineScene, range: RowRange): void {
  context.strokeStyle = scene.theme.textSecondary;
  context.fillStyle = scene.theme.textSecondary;
  context.lineWidth = ARROW_WIDTH;
  for (const dependency of scene.dependencies) {
    const from = scene.rowIndexById.get(dependency.predecessorId);
    const to = scene.rowIndexById.get(dependency.successorId);
    if (
      from === undefined ||
      to === undefined ||
      Math.max(from, to) < range.first ||
      Math.min(from, to) > range.last
    ) {
      continue;
    }
    const fromShape = shapeAt(scene, from);
    const toShape = shapeAt(scene, to);
    if (fromShape !== null && toShape !== null) {
      paintArrow(context, dependencyArrow(dependency, fromShape, toShape));
    }
  }
}

/** Draws a polyline ending with an arrow head. */
function paintArrow(context: TimelineBodyContext, points: readonly Point[]): void {
  const [first, ...rest] = points;
  const last = points.at(-1);
  const beforeLast = points.at(-2);
  if (first === undefined || last === undefined || beforeLast === undefined) {
    return;
  }
  context.beginPath();
  context.moveTo(first.x, first.y);
  rest.forEach((point) => {
    context.lineTo(point.x, point.y);
  });
  context.stroke();
  const direction = Math.sign(last.x - beforeLast.x) || 1;
  context.beginPath();
  context.moveTo(last.x, last.y);
  context.lineTo(last.x - direction * ARROW_HEAD, last.y - ARROW_HEAD);
  context.lineTo(last.x - direction * ARROW_HEAD, last.y + ARROW_HEAD);
  context.closePath();
  context.fill();
}

/** Draws the handles of the selected task from which a link is dragged: one at the end of each block but the last, and one after the bar. */
function paintLinkHandles(
  context: TimelineBodyContext,
  scene: TimelineScene,
  shapes: readonly RowShape[],
): void {
  const shape = shapes.find((candidate) => candidate.taskId === scene.selectedTaskId);
  if (shape === undefined || shape.kind === 'summary') {
    return;
  }
  context.fillStyle = scene.theme.surface;
  context.strokeStyle = scene.theme.action;
  context.lineWidth = OUTLINE_WIDTH;
  for (const { center } of linkHandles(shape)) {
    context.beginPath();
    context.arc(center.x, center.y, LINK_HANDLE_RADIUS, 0, Math.PI * HALF);
    context.fill();
    context.stroke();
  }
}

/** Draws the line of a dragged link and the row, and the block, it would be dropped on. */
function paintLinkPreview(
  context: TimelineBodyContext,
  scene: TimelineScene,
  preview: Extract<DragPreview, { kind: 'link' }>,
): void {
  const from = linkHandleCenter(preview.shape, preview.block);
  context.beginPath();
  context.moveTo(from.x, from.y);
  context.lineTo(preview.pointer.x, preview.pointer.y);
  context.stroke();
  if (preview.target === null) {
    return;
  }
  const { row, end } = preview.target;
  const top = row * ROW_HEIGHT;
  context.strokeRect(0, top + 1, xOf(scene.frame, scene.frame.end), ROW_HEIGHT - 2);
  const target = shapeAt(scene, row);
  const block =
    end.block === null || target?.kind !== 'task' ? undefined : target.segments[end.block];
  if (block !== undefined) {
    const barTop = top + (ROW_HEIGHT - BAR_HEIGHT) / HALF - BLOCK_TARGET_MARGIN;
    const height = BAR_HEIGHT + BLOCK_TARGET_MARGIN * HALF;
    context.strokeRect(
      block.x - BLOCK_TARGET_MARGIN,
      barTop,
      block.width + BLOCK_TARGET_MARGIN * HALF,
      height,
    );
  }
}

/** Draws where a dragged bar or link would go, as a dashed outline. */
function paintPreview(context: TimelineBodyContext, scene: TimelineScene): void {
  const preview = scene.preview;
  if (preview === null) {
    return;
  }
  context.save();
  context.setLineDash(PREVIEW_DASH);
  context.strokeStyle = scene.theme.action;
  context.lineWidth = OUTLINE_WIDTH;
  const top = preview.shape.row * ROW_HEIGHT;
  if (preview.kind === 'link') {
    paintLinkPreview(context, scene, preview);
  } else if (preview.shape.kind === 'milestone') {
    const half = MILESTONE_SIZE / HALF;
    const x = preview.shape.x + preview.offset;
    const middle = top + ROW_HEIGHT / HALF;
    context.beginPath();
    context.moveTo(x, middle - half);
    context.lineTo(x + half, middle);
    context.lineTo(x, middle + half);
    context.lineTo(x - half, middle);
    context.closePath();
    context.stroke();
  } else {
    const span = previewSpan(preview.shape, preview);
    roundedRectangle(
      context,
      span.start,
      top + (ROW_HEIGHT - BAR_HEIGHT) / HALF,
      span.width,
      BAR_HEIGHT,
    );
    context.stroke();
  }
  context.restore();
}

/** Returns where a dragged bar would go: the bar widened or narrowed when stretched, one of its blocks shifted when moved alone, the whole bar shifted otherwise. */
export function previewSpan(
  shape: Extract<RowShape, { kind: 'task' }>,
  preview: Exclude<DragPreview, { kind: 'link' }>,
): { readonly start: number; readonly width: number } {
  if (preview.kind === 'stretch') {
    const end = Math.max(shape.end + preview.offset, shape.start + 1);
    return { start: shape.start, width: end - shape.start };
  }
  const block = preview.block === null ? undefined : shape.segments[preview.block];
  if (block !== undefined) {
    return { start: block.x + preview.offset, width: block.width };
  }
  return { start: shape.start + preview.offset, width: shape.end - shape.start };
}

/** Draws the vertical line of the current time, unless the scene has none, as on a printed page. */
function paintToday(context: TimelineBodyContext, scene: TimelineScene, viewport: Viewport): void {
  if (scene.today === null) {
    return;
  }
  context.fillStyle = scene.theme.error;
  context.fillRect(
    xOf(scene.frame, scene.today) - TODAY_WIDTH / HALF,
    viewport.top,
    TODAY_WIDTH,
    viewport.height,
  );
}

/** Traces a rectangle with rounded corners. */
function roundedRectangle(
  context: TimelineBodyContext,
  x: number,
  y: number,
  width: number,
  height: number,
): void {
  context.beginPath();
  context.roundRect(x, y, width, height, Math.min(BAR_RADIUS, width / HALF));
}

/** Draws a crisp vertical line of one pixel. */
function verticalLine(context: TimelineBodyContext, x: number, top: number, bottom: number): void {
  context.beginPath();
  context.moveTo(Math.round(x) + 0.5, top);
  context.lineTo(Math.round(x) + 0.5, bottom);
  context.stroke();
}

/** Lists the quarter hours of a working day that are not worked, as intervals. */
function offHours(workingQuarters: readonly number[], dayStart: ProjectHour): HourInterval[] {
  const working = new Set(workingQuarters);
  const intervals: HourInterval[] = [];
  for (let quarter = 0; quarter < QUARTERS_PER_DAY; quarter += 1) {
    const start = fromQuarters(quarter);
    if (!working.has(start)) {
      intervals.push({ start: dayStart + start, end: dayStart + start + QUARTER_HOUR });
    }
  }
  return intervals;
}

/** Joins intervals that follow one another. */
function mergeIntervals(intervals: readonly HourInterval[]): HourInterval[] {
  const merged: HourInterval[] = [];
  for (const interval of intervals) {
    const last = merged.at(-1);
    if (last?.end === interval.start) {
      merged[merged.length - 1] = { start: last.start, end: interval.end };
    } else {
      merged.push(interval);
    }
  }
  return merged;
}
