import { createPortal } from "react-dom";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { api } from "../api";
import { lineSpan } from "../lib/format";
import { parseMarkdown, renderBlock } from "../lib/markdown";
import { markClass, sectionOf, splitMatches, type Terms } from "../lib/text";
import type { Hit, Mode } from "../types";
import { Metrics, staleLong } from "./Results";

interface Props {
  hit: Hit;
  /** The ranking mode the hit came from: decides which scores apply. */
  mode: Mode;
  /** Where the passage stood in the Words + meaning ranking (Words and Meaning only); "new" when it was not there. */
  was: number | "new" | null;
  /** The evidence line the list showed for this result, so the two always say the same thing. */
  found: string | null;
  /** Where this result sits in the list behind the reader. */
  position: { at: number; of: number };
  /** Open the next (1) or previous (-1) result of that list. */
  onStep: (delta: 1 | -1) => void;
  terms: string[];
  /** False while the panel is sliding out. */
  visible: boolean;
  /** Beside the list, not over it: the page behind stays usable, so nothing here takes the focus or dims it. */
  docked: boolean;
  onClose: () => void;
}

type Load = { state: "loading" } | { state: "ready"; text: string } | { state: "offline" };

export function Reader({ hit, mode, was, found, position, onStep, terms, visible, docked, onClose }: Props) {
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const panel = useRef<HTMLElement>(null);
  const marked = useRef<HTMLDivElement | null>(null);
  const body = useRef<HTMLDivElement>(null);
  const marks = useRef<HTMLElement[]>([]);
  const [nav, setNav] = useState({ count: 0, current: -1 });
  // J and K step through the matches in the matched chunk; "whole file" widens that to every match.
  const [wholeFile, setWholeFile] = useState(false);
  const [inFile, setInFile] = useState(0);
  const currentMark = useRef<HTMLElement | null>(null);
  // Where the J/K scope line renders: inside the matched chunk, which is built once per document.
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  // Lives here, not in the rebuilt passage, so Scores stays open while you step through results.
  const [scoresOpen, setScoresOpen] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    setLoad({ state: "loading" });
    api
      .document(hit.file_path, controller.signal)
      .then((doc) => setLoad({ state: "ready", text: doc.text }))
      .catch((e: unknown) => {
        if (!(e instanceof DOMException && e.name === "AbortError")) setLoad({ state: "offline" });
      });
    return () => controller.abort();
  }, [hit.file_path]);

  useEffect(() => {
    if (!docked) panel.current?.focus({ preventScroll: true });
  }, [docked]);

  const { source, firstLine } = useMemo(
    () => (load.state === "ready" ? { source: load.text, firstLine: 1 } : { source: hit.text, firstLine: hit.start_line }),
    [load, hit],
  );


  // The matched section is the run of blocks that overlap the hit's line span.
  const content = useMemo(() => {
    // Word forms the analyzer matched are marked too, but only in the lines they were found in.
    const termsFor = (from: number, to: number): Terms => {
      const forms = (hit.match_spans ?? []).filter((m) => to >= m.start_line && from <= m.end_line).map((m) => m.text.toLowerCase());
      // A typed word that is also a matched form stays a typed word.
      return forms.length ? Object.assign([...terms, ...forms], { forms: new Set(forms.filter((f) => !terms.includes(f))) }) : terms;
    };
    if (hit.code) {
      // A source file is shown as written: numbered lines, no markdown. The matched lines sit in the same set-apart
      // section a note's passage does, so stepping through matches and Scores work the same.
      const lines = source.split(/\r?\n/);
      // The newline that ends a file does not start another line.
      if (lines.length > 1 && lines.at(-1) === "") lines.pop();
      const piece = (from: number, to: number) => (
        <pre key={`code-${from}`} className="code" translate="no">
          <code>
            {lines.slice(from - firstLine, to - firstLine + 1).map((line, i) => {
              const n = from + i;
              const t = termsFor(n, n);
              return (
                <span key={n} className="code-line">
                  <span className="ln num" aria-hidden="true">{n}</span>
                  {splitMatches(line, t).map((part, j) =>
                    part.hit ? (
                      <mark key={j} className={markClass(part)} data-form={t.forms?.has(part.text.toLowerCase()) || undefined}>{part.text}</mark>
                    ) : (
                      part.text
                    ),
                  )}
                  {"\n"}
                </span>
              );
            })}
          </code>
        </pre>
      );
      const last = firstLine + lines.length - 1;
      const start = Math.max(firstLine, hit.start_line);
      const end = Math.min(last, hit.end_line);
      return [
        start > firstLine && piece(firstLine, start - 1),
        <div key="hit" className="section-hit" ref={marked}>
          <p className="match-tag num">
            Matched passage <span aria-hidden="true">·</span> {lineSpan(hit.start_line, hit.end_line)}
          </p>
          {found && <p className="found">{found}</p>}
          <div ref={setSlot} />
          {piece(start, end)}
          <details className="scores" open={scoresOpen} onToggle={(e) => setScoresOpen(e.currentTarget.open)}>
            <summary>Scores</summary>
            <Metrics hit={hit} mode={mode} was={was} />
          </details>
        </div>,
        end < last && piece(end + 1, last),
      ];
    }
    const blocks = parseMarkdown(source, firstLine);
    const out: ReactNode[] = [];
    let run: ReactNode[] = [];
    let first = true;
    const flush = () => {
      if (!run.length) return;
      out.push(
        <div key={`hit-${out.length}`} className="section-hit" ref={first ? marked : undefined}>
          {first && (
            <p className="match-tag num">
              Matched passage <span aria-hidden="true">·</span> {lineSpan(hit.start_line, hit.end_line)}
            </p>
          )}
          {first && hit.stale && !hit.code && <p className="found stale">{staleLong(hit.stale)}</p>}
          {first && found && <p className="found">{found}</p>}
          {first && <div ref={setSlot} />}
          {run}
          {first && (
            <details className="scores" open={scoresOpen} onToggle={(e) => setScoresOpen(e.currentTarget.open)}>
              <summary>Scores</summary>
              <Metrics hit={hit} mode={mode} was={was} />
            </details>
          )}
        </div>,
      );
      first = false;
      run = [];
    };
    blocks.forEach((block, i) => {
      const node = <Fragment key={i}>{renderBlock(block, termsFor(block.start, block.end), 1)}</Fragment>;
      if (block.end >= hit.start_line && block.start <= hit.end_line) run.push(node);
      else {
        flush();
        out.push(node);
      }
    });
    flush();
    return out;
  }, [source, firstLine, hit, mode, was, found, terms, scoresOpen]);

  useEffect(() => {
    if (load.state !== "loading") marked.current?.scrollIntoView({ block: "center" });
  }, [load.state, content]);

  // The highlighted occurrences J and K step through: the matched chunk's own, or the whole note's.
  // A chunk with none of its own falls back to the whole note, so the stepper is never dead while marks exist.
  useEffect(() => {
    const all = [...(body.current?.querySelectorAll<HTMLElement>("mark") ?? [])];
    const local = all.filter((m) => m.closest(".section-hit"));
    const list = wholeFile || !local.length ? all : local;
    // Widening or narrowing the scope keeps you on the same highlighted word when it is still in the list.
    const kept = currentMark.current ? list.indexOf(currentMark.current) : -1;
    marks.current = list;
    setInFile(all.length);
    setNav({ count: list.length, current: kept >= 0 ? kept : list.length ? Math.max(0, list.findIndex((m) => m.closest(".section-hit"))) : -1 });
    // load.state too: when the file turns out to be offline the content is unchanged but the DOM is not.
  }, [content, load.state, wholeFile]);

  useEffect(() => {
    marks.current.forEach((m, i) => m.toggleAttribute("data-current", i === nav.current));
    currentMark.current = marks.current[nav.current] ?? null;
  }, [nav]);

  const go = useCallback(
    (delta: 1 | -1) => {
      if (!nav.count) return;
      const next = (nav.current + delta + nav.count) % nav.count;
      const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      marks.current[next]?.scrollIntoView({ block: "center", behavior: reduced ? "auto" : "smooth" });
      setNav({ count: nav.count, current: next });
    },
    [nav],
  );

  // J goes to the next match, K to the previous one; with Shift, to the next or previous result. The
  // arrow keys are left to scroll the note.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.target instanceof HTMLElement && event.target.matches("input, textarea, select")) return;
      const key = event.key.toLowerCase();
      if (key !== "j" && key !== "k") return;
      event.preventDefault();
      const delta = key === "j" ? 1 : -1;
      if (event.shiftKey) onStep(delta);
      else if (nav.count) go(delta);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go, nav.count, onStep]);

  const scopeLine =
    inFile > 0 ? (
      <p className="match-scope">
        {wholeFile || nav.count === inFile
          ? `Stepping through all ${inFile} ${inFile === 1 ? "match" : "matches"} in this note.`
          : `Stepping through the ${nav.count} ${nav.count === 1 ? "match" : "matches"} in this passage.`}{" "}
        {nav.count !== inFile || wholeFile ? (
          <button type="button" className="link" onClick={() => setWholeFile((v) => !v)}>
            {wholeFile ? "Only this passage" : `All ${inFile} in the note`}
          </button>
        ) : null}
      </p>
    ) : null;

  const title = hit.code?.symbol ?? sectionOf(hit.heading_context).title;

  return (
    <div className="reader-layer" data-visible={visible || undefined} data-docked={docked || undefined}>
      {!docked && <div className="scrim" onClick={onClose} aria-hidden="true" />}
      <article
        ref={panel}
        className="reader"
        role={docked ? "complementary" : "dialog"}
        aria-modal={docked ? undefined : true}
        aria-label={title || hit.file_path}
        tabIndex={-1}
      >
        <header>
          {/* What you opened: the section's own title, then the note it lives in. The full path is the tooltip. */}
          <p className="where">
            {title && <span className="doc-title">{title}</span>}
            <span className="file num" title={hit.file_path} translate="no">
              {hit.file_path.split("/").at(-1)}
            </span>
            {position.at >= 0 && (
              <span className="of num">
                <button type="button" onClick={() => onStep(-1)} disabled={position.at === 0} aria-label="Previous result" aria-keyshortcuts="Shift+K">
                  <span aria-hidden="true">↑</span>
                </button>
                <span aria-hidden="true">
                  <span className="of-word">Result </span>
                  {position.at + 1} of {position.of}
                </span>
                <button type="button" onClick={() => onStep(1)} disabled={position.at === position.of - 1} aria-label="Next result" aria-keyshortcuts="Shift+J">
                  <span aria-hidden="true">↓</span>
                </button>
              </span>
            )}
          </p>
          {/* Said aloud when Shift+J / Shift+K moves to another result. */}
          <span className="visually-hidden" aria-live="polite">
            {position.at >= 0 ? `Result ${position.at + 1} of ${position.of}: ${title || hit.file_path}` : ""}
          </span>
          <div className="matchnav" role="group" aria-label="Matches in this note">
            <button type="button" onClick={() => go(-1)} disabled={!nav.count} aria-label="Previous match" aria-keyshortcuts="k">
              <span aria-hidden="true">↑</span>
            </button>
            <span className="count num" aria-hidden="true">
              {nav.count ? `Match ${nav.current + 1} of ${nav.count}` : "No matches"}
            </span>
            <span className="visually-hidden" aria-live="polite">
              {nav.count ? `Match ${nav.current + 1} of ${nav.count} ${nav.count === inFile ? "in this note" : "in this passage"}` : "No matches"}
            </span>
            <button type="button" onClick={() => go(1)} disabled={!nav.count} aria-label="Next match" aria-keyshortcuts="j">
              <span aria-hidden="true">↓</span>
            </button>
          </div>
          <button type="button" className="close" onClick={onClose}>
            <span className="wide">
              Close <kbd>Esc</kbd>
            </span>
            <span className="narrow">← Back to results</span>
          </button>
        </header>
        <div className="reader-body" ref={body}>
          {load.state === "offline" && (
            <p className="note muted">The full file isn’t available here, so this shows the matched section on its own.</p>
          )}
          {slot && scopeLine && createPortal(scopeLine, slot)}
          <div className="prose prose-reader">{load.state === "loading" ? <p className="muted">Opening file…</p> : content}</div>
        </div>
      </article>
    </div>
  );
}
