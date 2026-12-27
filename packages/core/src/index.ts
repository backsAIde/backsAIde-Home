/** Product name and licence of backsAIde Home (AGPL-3.0 § 13: the source code stays reachable). */
export const PRODUCT = 'backsAIde Home' as const;
export const LICENSE_ID = 'AGPL-3.0-or-later' as const;

export { parseFrontMatter, propertyType, type FrontMatter, type PropertyType, type PropertyValue } from './frontmatter.js';
export { bareLines, cleanTagName, extractMeta, footMarks, footnoteSpans, proseLines, renameTag, splitLink, tagPrefixes, type Heading, type LinkRef, type NoteMeta, type Task } from './meta.js';
export { LinkResolver, aliasCandidates, baseOf, dirOf, joinPath, noteName, titleOf, resolveSubpath, stripHeading, type Subpath } from './links.js';
export { merge3, type MergeResult } from './merge.js';
export * from './query/index.js';
export { MAX_SNIPPET, MAX_SNIPPETS, allowedCssUrl, cleanCssClass, sanitizeCss, unescapeCss, unescapeCssFully, type SanitizedCss } from './css.js';
export { MAX_FORMAT, addDays, addDuration, addUnit, formatDate, parseDate, parseDuration, setWeekday, startOfDay, weekOfYear, weekStart, type DateLocale, type Duration } from './datefmt.js';
export {
  DEFAULT_DAILY, DEFAULT_UNIQUE, DEFAULT_WEEKLY, TEMPLATE_LIMITS, insertCapture, noNewProperties, periodicDate, periodicPath, renderFormat, renderTemplate, uniquePath,
  type Ask, type AskRequest, type CapturePosition, type FormatContext, type PeriodicSettings, type RenderResult, type TemplateContext,
} from './template.js';
export {
  CANVAS_LIMITS, CanvasError, EMPTY_PINNWAND, LIST, PINNWAND_FORMAT, PINNWAND_VERSION, canonicalPinnwand, canvasOutline, emptyPinnwand, fieldOf, fileRefs, isPinnwandText,
  parsePinnwand, renameFileRefs, serializePinnwand, type CanvasDoc, type CanvasItem, type Json,
} from './pinnwand/format.js';
export {
  addNode, boardId, boardText, bounds, connect, EMPTY_BOARD, facing, freePlace, LEAST, moveNodes, moveOnBoard, readBoard, removeItems, resizeNode, setEdge, setNode, sidePoint, snapMove, snapSize, toBack, toFront, withContents, writeBoard,
  type BoardEdge, type BoardNode, type Box, type CanvasBoard, type Side,
} from './pinnwand/board.js';
export { EXTRA, exportJsonCanvas, importJsonCanvas, isJsonCanvasPath } from './pinnwand/jsoncanvas.js';
export { NOTE_FILE, isPinnwandPath, jsonCanvasMeta, pinnwandMeta, textCards } from './pinnwand/meta.js';
export { CANVAS_ROOTS, FIELD, JSON_FIELD, applyCanvasToY, canvasFromY, deleteField, entryValue, fieldName, itemObject, setField, type YModule } from './pinnwand/ydoc.js';
export * from './export/index.js';
export { MAX_ASSIGNEES, assignedTo, assigneeKey, taskAssignees } from './assign.js';
export { changeTask, isDay, nextDate, reminderOf, repeatOf, replaceLine, tickTask, withoutReminder, withoutRepeat, type TaskChange, type Ticked } from './tasks-edit.js';
export * from './list-item.js';
export * from './parts.js';
export * from './keywords.js';
export * from './spoken.js';
export { sending } from './sending.js';
export { LANG, LANGS, REGION, type Lang } from './lang.js';
