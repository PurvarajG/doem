"use client";

import { Fragment, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ClipboardEvent, KeyboardEvent } from "react";
import Icon from "@/components/ui/Icon";
import BrainDumpPreview, { chipClass, parsedChips } from "@/components/BrainDumpPreview";
import type { Chip } from "@/components/BrainDumpPreview";
import { fmtDate } from "@/lib/format";
import { parseQuickAdd, toISODate } from "@/lib/parse";
import { projectQuery, projectTag, suggestProjects } from "@/lib/project-suggest";
import { useTasks } from "@/lib/store-context";
import { LINE_MAX, TITLE_MAX } from "@/lib/validate";
import { projectColorVar, type Project } from "@/lib/types";
import { undatedPlace } from "@/lib/undated-place";
import { withSettingsDefaults } from "@/lib/store-context/use-tracking-config";

export default function QuickAdd({
  id,
  projectId,
  autoFocus = true,
  defaultScheduled,
  onSaved,
  onEscape,
  saveOnWindowBlur = false,
  dumpPreview = true,
  placeholder,
  inlineSuggestions = false,
}: {
  id?: string;
  projectId?: string;
  autoFocus?: boolean;
  /** Placeholder text for the field. Undefined keeps the default. */
  placeholder?: string;
  /** Day for a task typed with no day token. Undefined means today, null means the inbox. */
  defaultScheduled?: string | null;
  /** Called after a task was added. `stay` is true for Shift+Enter. */
  onSaved?: (info: { stay: boolean }) => void;
  /** Called on Esc in the field, and on window blur with nothing typed. */
  onEscape?: () => void;
  /** When the window loses focus: save non-empty text, or call onEscape when empty. */
  saveOnWindowBlur?: boolean;
  /** False keeps a multi-line paste in the field instead of opening the brain dump preview. */
  dumpPreview?: boolean;
  /** True lets the project list take up room below the field instead of floating over the page. */
  inlineSuggestions?: boolean;
}) {
  const { addTask, addTasks, trashTask, offerUndo, dismissUndo, announce, projects, settings } = useTasks();
  const dateOrder = withSettingsDefaults(settings).dateOrder;
  const [text, setText] = useState("");
  const [dropped, setDropped] = useState<string | null>(null);
  const [dump, setDump] = useState<string[] | null>(null);
  const busyRef = useRef(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const marksRef = useRef<HTMLSpanElement>(null);
  const takenId = useId();
  const listId = useId();
  const [caret, setCaret] = useState(0);
  const [highlight, setActive] = useState(0);
  // Where the # sits whose list was closed with Esc, so typing on doesn't reopen it.
  const [dismissed, setDismissed] = useState<number | null>(null);
  const [blurred, setBlurred] = useState(false);
  const caretAfterChoice = useRef<number | null>(null);
  const [chosen, setChosen] = useState<Project | null>(null);

  const today = toISODate(new Date());
  const fallbackDay = defaultScheduled === undefined ? today : defaultScheduled;

  function read(raw: string) {
    const p = parseQuickAdd(raw, new Date(), { dateOrder, projects });
    const { chips, unknownProject } = parsedChips(p, projects);
    const newProject = unknownProject && dropped !== unknownProject.toLowerCase() ? unknownProject : null;
    // A line that is only details keeps all its words as the title.
    const taken = p.title === raw.trim() ? [] : p.taken;
    const [length, max] = raw.trim().length > LINE_MAX ? [raw.trim().length, LINE_MAX] : [p.title.length, TITLE_MAX];
    const tooLong = length > max ? `${length.toLocaleString("en-US")} of ${max.toLocaleString("en-US")} characters` : null;
    return { chips, newProject, taken, tooLong };
  }

  const live = useMemo(
    () => (text.trim() ? read(text) : { chips: [] as Chip[], newProject: null, taken: [], tooLong: null }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [text, projects, dropped, dateOrder],
  );

  const query = projectQuery(text, caret);
  const suggestions = query && query.start !== dismissed && !blurred ? suggestProjects(query.query, projects) : [];
  const listOpen = suggestions.length > 0;
  const active = Math.min(highlight, suggestions.length - 1);

  function choose(project: Project) {
    if (!query) return;
    // The rest of a word the caret sits in belongs to the name being replaced.
    const rest = text.slice(caret).replace(/^\S+/, "").trimStart();
    const head = `${text.slice(0, query.start)}${projectTag(project, projects)} `;
    setChosen(project);
    setText(head + rest);
    setCaret(head.length);
    inputRef.current?.focus();
    caretAfterChoice.current = head.length;
  }

  // The marks sit behind the field's own text, so they follow it when a long line scrolls.
  function followScroll() {
    if (marksRef.current) marksRef.current.style.transform = `translateX(-${inputRef.current?.scrollLeft ?? 0}px)`;
  }
  useLayoutEffect(() => {
    // Before the next key can arrive, or it would land in the wrong place.
    const at = caretAfterChoice.current;
    caretAfterChoice.current = null;
    if (at !== null) inputRef.current?.setSelectionRange(at, at);
    followScroll();
  }, [text]);

  const blurRef = useRef<() => void>(() => {});
  useEffect(() => {
    blurRef.current = () => {
      if (text.trim()) void submit(false);
      else onEscape?.();
    };
  });
  useEffect(() => {
    if (!saveOnWindowBlur) return;
    const onBlur = () => blurRef.current();
    window.addEventListener("blur", onBlur);
    return () => window.removeEventListener("blur", onBlur);
  }, [saveOnWindowBlur]);

  function dropNewProject() {
    if (!live.newProject) return;
    setDropped(live.newProject.toLowerCase());
    inputRef.current?.focus();
  }

  async function submit(stay = false) {
    const typed = text.trim();
    if (!typed || live.tooLong || busyRef.current) return;
    let raw = typed;
    let parsed = parseQuickAdd(raw, new Date(), { dateOrder, projects });
    const tag = parsed.taken.find((t) => t.project);
    if (tag && dropped === parsed.projectName?.toLowerCase()) {
      raw = `${raw.slice(0, tag.start).trimEnd()} ${raw.slice(tag.end).trimStart()}`.trim();
      if (!raw) return;
      parsed = parseQuickAdd(raw, new Date(), { dateOrder, projects });
    }
    setText("");
    setDropped(null);
    setChosen(null);
    busyRef.current = true;
    try {
      const created = await addTask(raw, {
        projectId: chosen && chosen.name === parsed.projectName ? chosen.id : projectId,
        scheduled: parsed.scheduled === undefined ? fallbackDay : undefined,
      });
      const wordsLeftOut = raw !== typed || (parsed.taken.length > 0 && parsed.title !== raw);
      if (created && (created.scheduled !== today || wordsLeftOut)) {
        const where =
          created.scheduled === today
            ? "Today"
            : created.scheduled
              ? fmtDate(created.scheduled, today)
              : undatedPlace([created], projects);
        offerUndo(`Added to ${where}`, async () => {
          await trashTask(created.id);
          dismissUndo();
          // The line as typed, unless the next one has been started.
          if (wordsLeftOut) setText((now) => (now.trim() ? now : typed));
        });
      } else if (created) announce(`Added “${created.title}” to today.`);
      if (created) onSaved?.({ stay });
    } catch {
      setText(raw);
    } finally {
      busyRef.current = false;
      inputRef.current?.focus();
    }
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (listOpen && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
      e.preventDefault();
      const step = e.key === "ArrowDown" ? 1 : -1;
      setActive((active + step + suggestions.length) % suggestions.length);
    } else if (listOpen && (e.key === "Enter" || (e.key === "Tab" && !e.shiftKey))) {
      e.preventDefault();
      choose(suggestions[active]);
    } else if (listOpen && e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      setDismissed(query!.start);
    } else if (e.key === "Enter") {
      e.preventDefault();
      void submit(e.shiftKey);
    } else if (e.key === "Escape" && onEscape) {
      e.preventDefault();
      onEscape();
    } else if (
      e.key === "Backspace" &&
      live.newProject &&
      e.currentTarget.selectionStart === 0 &&
      e.currentTarget.selectionEnd === 0
    ) {
      e.preventDefault();
      dropNewProject();
    }
  }

  function onPaste(e: ClipboardEvent<HTMLInputElement>) {
    const lines = e.clipboardData
      .getData("text")
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length < 2 || !dumpPreview) return;
    e.preventDefault();
    setDump(lines);
  }

  async function addDump() {
    const lines = dump;
    if (!lines || busyRef.current) return;
    busyRef.current = true;
    setDump(null);
    try {
      await addTasks(lines, { defaultScheduled: fallbackDay, projectId });
    } catch {
      setDump(lines);
    } finally {
      busyRef.current = false;
      inputRef.current?.focus();
    }
  }

  function cancelDump() {
    setDump(null);
    inputRef.current?.focus();
  }

  return (
    <form
      className="relative"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <div className="composer-frame flex h-13 items-center gap-3 rounded-composer bg-surface pl-4 pr-2">
        <Icon name="plus" size={18} className="text-ink-3" />
        <span className="relative flex min-w-0 flex-1 overflow-hidden text-body">
          {live.taken.length > 0 && (
            <span aria-hidden="true" className="pointer-events-none absolute inset-0 flex items-center whitespace-pre text-transparent">
              <span ref={marksRef} data-part="marks">
                {live.taken.map((t, i) => (
                  <Fragment key={t.start}>
                    {text.slice(live.taken[i - 1]?.end ?? 0, t.start)}
                    <mark className="rounded-pdot bg-accent-soft text-transparent shadow-[0_0_0_2px_var(--color-accent-soft)]">
                      {text.slice(t.start, t.end)}
                    </mark>
                  </Fragment>
                ))}
              </span>
            </span>
          )}
          <input
            ref={inputRef}
            id={id}
            autoFocus={autoFocus}
            value={text}
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={listOpen}
            aria-controls={listOpen ? listId : undefined}
            aria-activedescendant={listOpen ? `${listId}-${active}` : undefined}
            onChange={(e) => {
              const at = e.target.selectionStart ?? e.target.value.length;
              setText(e.target.value);
              setCaret(at);
              setActive(0);
              if (!projectQuery(e.target.value, at)) setDismissed(null);
            }}
            onSelect={(e) => setCaret(e.currentTarget.selectionStart ?? 0)}
            onFocus={() => setBlurred(false)}
            onBlur={() => setBlurred(true)}
            onKeyDown={onKeyDown}
            onPaste={onPaste}
            onScroll={followScroll}
            placeholder={placeholder ?? "Add a task. Try: Call printer 20m tomorrow #MSM26"}
            aria-label="New task"
            aria-invalid={live.tooLong ? true : undefined}
            aria-describedby={live.taken.length > 0 ? takenId : undefined}
            className="relative min-w-0 flex-1 bg-transparent text-body text-ink placeholder:text-ink-3"
          />
        </span>
        {live.taken.length > 0 && (
          <span id={takenId} className="sr-only">
            Left out of the title: {live.taken.map((t) => text.slice(t.start, t.end)).join(", ")}
            {live.newProject ? `. New project: ${live.newProject}` : ""}
          </span>
        )}
        {live.tooLong && (
          <span role="alert" className="shrink-0 whitespace-nowrap text-meta text-hi">
            Too long: {live.tooLong}
          </span>
        )}
        {!live.tooLong && (live.chips.length > 0 || live.newProject) && (
          <span data-part="live-chips" tabIndex={-1} className="pane-scroll flex max-w-[45%] items-center gap-1 overflow-x-auto whitespace-nowrap">
            {live.chips.map((c) => (
              <span key={c.key} className={chipClass()}>
                {c.text}
              </span>
            ))}
            {live.newProject && (
              <button
                type="button"
                aria-label="Remove new project name"
                title="Remove new project name"
                onClick={dropNewProject}
                onKeyDown={(e) => {
                  if (e.key === "Backspace" || e.key === "Delete") {
                    e.preventDefault();
                    dropNewProject();
                  }
                }}
                className={`${chipClass("accent")} cursor-pointer`}
              >
                New project: {live.newProject}
              </button>
            )}
          </span>
        )}
        <span data-part="hint-chips" aria-hidden="true" className={`${live.chips.length > 1 || live.newProject ? "hidden" : "flex"} shrink-0 items-center gap-1 whitespace-nowrap`}>
          {["20m", "p1", "#project"].map((hint) => (
            <span key={hint} className={chipClass()}>
              {hint}
            </span>
          ))}
        </span>
      </div>

      {listOpen && (
        <div
          id={listId}
          role="listbox"
          aria-label="Projects"
          className={`${inlineSuggestions ? "" : "absolute inset-x-0 top-full z-20"} mt-1.5 rounded-row bg-surface p-1 shadow-md ring-1 ring-line`}
        >
          {suggestions.map((p, i) => (
            <button
              key={p.id}
              id={`${listId}-${i}`}
              type="button"
              role="option"
              tabIndex={-1}
              aria-selected={i === active}
              // Keeps the caret in the field, which closing the list depends on.
              onMouseDown={(e) => e.preventDefault()}
              onMouseEnter={() => setActive(i)}
              onClick={() => choose(p)}
              className={`flex h-9 w-full items-center gap-2 rounded-tab px-3 text-left text-secondary text-ink ${i === active ? "bg-sunk" : ""}`}
            >
              <span aria-hidden="true" className="size-3.5 shrink-0 rounded-sm" style={{ background: projectColorVar(p.color) }} />
              <span className="truncate">{p.name}</span>
            </button>
          ))}
        </div>
      )}

      {dump && <BrainDumpPreview lines={dump} onAdd={() => void addDump()} onCancel={cancelDump} />}
    </form>
  );
}
