// Read and change a note's YAML frontmatter without disturbing anything else:
// key order, comments, quoting and the body are kept exactly. Keys are set in place,
// never appended, so a note never ends up with two `dateModified` lines.

import { Document, isMap, isScalar, isSeq, parseDocument, Scalar } from "yaml";
import { StrideError } from "./errors.ts";
import { localIso } from "./time.ts";
import { readText, writeTextAtomic } from "./vault.ts";

export interface Note {
  /** The YAML document, or null when the note has no frontmatter. */
  doc: Document | null;
  /** Frontmatter as plain data ({} when there is none). */
  data: Record<string, unknown>;
  /** Everything after the closing `---` line, byte for byte. */
  body: string;
  /** Line ending used by the frontmatter block. */
  eol: "\n" | "\r\n";
}

const OPEN = /^---(\r?\n)/;

/** Split and parse a note. Malformed YAML or a duplicate key throws: it is never rewritten. */
export function parseNote(text: string, label = "note"): Note {
  const open = OPEN.exec(text);
  if (!open) return { doc: null, data: {}, body: text, eol: "\n" };
  const eol = open[1] as "\n" | "\r\n";
  const start = open[0].length;
  // The closing fence is a line that is exactly `---` (or `...`).
  const close = /^(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/m;
  const rest = text.slice(start);
  const m = close.exec(rest);
  if (!m) return { doc: null, data: {}, body: text, eol };
  const yamlText = rest.slice(0, m.index);
  const body = rest.slice(m.index + m[0].length);

  const doc = parseDocument(yamlText, { uniqueKeys: true, keepSourceTokens: false });
  if (doc.errors.length > 0) {
    throw new StrideError(
      "frontmatter_invalid",
      `The frontmatter of ${label} can't be read: ${doc.errors[0].message.split("\n")[0]}`,
      "Fix the YAML by hand (look for a duplicated key or an unquoted colon), then try again. Nothing was changed.",
    );
  }
  if (doc.contents !== null && !isMap(doc.contents)) {
    throw new StrideError("frontmatter_invalid", `The frontmatter of ${label} isn't a list of key: value pairs.`, "Fix the YAML by hand, then try again. Nothing was changed.");
  }
  const data = (doc.toJS() ?? {}) as Record<string, unknown>;
  return { doc, data, body, eol };
}

export function readNote(path: string): Note | null {
  const text = readText(path);
  return text === null ? null : parseNote(text, path);
}

const HHMM = /^\d{1,2}:\d{2}$/;

/** A value ready for YAML: `HH:MM` strings are double-quoted so no reader mistakes them for numbers. */
function toNode(doc: Document, value: unknown): unknown {
  if (typeof value === "string" && HHMM.test(value)) {
    const s = new Scalar(value);
    s.type = Scalar.QUOTE_DOUBLE;
    return s;
  }
  return doc.createNode(value);
}

/**
 * Set (or, with `undefined`, delete) frontmatter keys. Existing keys keep their place;
 * new keys go at the end. Creates the frontmatter block if the note had none.
 */
export function setFields(note: Note, fields: Record<string, unknown>): Note {
  const doc = note.doc ?? new Document({});
  if (doc.contents === null) doc.contents = doc.createNode({}) as never;
  for (const [key, value] of Object.entries(fields)) {
    if (value === undefined) {
      doc.delete(key);
      continue;
    }
    const existing = doc.get(key, true);
    // Keep the existing quoting style when replacing a scalar with another string.
    if (isScalar(existing) && typeof value === "string" && !HHMM.test(value)) {
      existing.value = value;
    } else {
      doc.set(key, toNode(doc, value));
    }
  }
  return { ...note, doc, data: (doc.toJS() ?? {}) as Record<string, unknown> };
}

/** Append one item to a list key (creating the list if absent), without rewriting existing items. */
export function appendToList(note: Note, key: string, item: unknown): Note {
  const doc = note.doc ?? new Document({});
  if (doc.contents === null) doc.contents = doc.createNode({}) as never;
  const existing = doc.get(key, true);
  if (existing === undefined || existing === null || (isScalar(existing) && existing.value === null)) {
    doc.set(key, doc.createNode([item]));
  } else if (isSeq(existing)) {
    existing.add(doc.createNode(item));
  } else {
    throw new StrideError("frontmatter_not_a_list", `The \`${key}\` field isn't a list, so nothing was added.`, "Fix the field by hand, then try again.");
  }
  return { ...note, doc, data: (doc.toJS() ?? {}) as Record<string, unknown> };
}

/** Turn a note back into text. */
export function serializeNote(note: Note): string {
  if (note.doc === null) return note.body;
  let yamlText = note.doc.toString({ lineWidth: 0 });
  if (yamlText.trim() === "{}") yamlText = "";
  if (note.eol === "\r\n") yamlText = yamlText.replace(/\r?\n/g, "\r\n");
  return `---${note.eol}${yamlText}---${note.eol}${note.body}`;
}

/**
 * Change a note's frontmatter on disk. With `touch` (the default), `dateModified`
 * is set to now in local time, as the vault's task convention requires.
 */
export function updateNoteFields(path: string, fields: Record<string, unknown>, opts: { touch?: boolean; now?: Date } = {}): Note {
  const note = readNote(path);
  if (note === null) throw new StrideError("note_not_found", `No such note: ${path}`, "Check the name and try again.");
  const touch = opts.touch ?? true;
  const next = setFields(note, touch ? { ...fields, dateModified: localIso(opts.now ?? new Date()) } : fields);
  writeTextAtomic(path, serializeNote(next));
  return next;
}

/** The tags of a note as a list (TaskNotes allows a single string too), without leading `#`. */
export function tagsOf(data: Record<string, unknown>): string[] {
  const raw = data.tags;
  const list = Array.isArray(raw) ? raw : typeof raw === "string" ? raw.split(/[,\s]+/) : [];
  return list.filter((t): t is string => typeof t === "string" && t !== "").map((t) => t.replace(/^#/, ""));
}
