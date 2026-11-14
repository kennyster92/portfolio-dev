import { createContext, useContext, useId, useMemo, useState, type ReactNode } from "react";
import { useSearchParams } from "react-router";
import { cv } from "../config/cv";
import { profile } from "../config/profile";

const contacts = [
  { label: profile.email, href: `mailto:${profile.email}` },
  { label: "kevinceni.ch", href: profile.links.website },
  { label: "GitHub", href: profile.links.github },
  { label: "LinkedIn", href: profile.links.linkedin },
  { label: "Instagram", href: profile.links.instagram },
];

/* ---------------------------------------------------------------------------
 * Search model
 * ------------------------------------------------------------------------- */

type Term = { raw: string; norm: string; color: number };
type Mode = "any" | "all";
type Search = { terms: Term[]; mode: Mode };

const SearchContext = createContext<Search>({ terms: [], mode: "any" });

// Literal class names so Tailwind can see them. One colour per search term, cycling.
const termColors = [
  { mark: "bg-accent/20 ring-accent/40", dot: "bg-accent", chip: "bg-accent/15 ring-accent/50" },
  { mark: "bg-accent-2/20 ring-accent-2/40", dot: "bg-accent-2", chip: "bg-accent-2/15 ring-accent-2/50" },
  { mark: "bg-success/20 ring-success/40", dot: "bg-success", chip: "bg-success/15 ring-success/50" },
  { mark: "bg-warning/25 ring-warning/50", dot: "bg-warning", chip: "bg-warning/15 ring-warning/50" },
  { mark: "bg-danger/20 ring-danger/40", dot: "bg-danger", chip: "bg-danger/15 ring-danger/50" },
] as const;

function normalize(text: string) {
  return text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
}

/** Comma-separated query → unique, non-empty terms. */
function parseTerms(query: string): Term[] {
  const seen = new Set<string>();
  const terms: Term[] = [];
  for (const part of query.split(",")) {
    const raw = part.trim();
    const norm = normalize(raw);
    if (!norm || seen.has(norm)) continue;
    seen.add(norm);
    terms.push({ raw, norm, color: terms.length % termColors.length });
  }
  return terms;
}

function matchingTerms(terms: Term[], texts: readonly (string | undefined)[]) {
  const folded = texts.filter((t): t is string => t !== undefined).map(normalize);
  return terms.filter((term) => folded.some((t) => t.includes(term.norm)));
}

/** Whether a group of texts satisfies the search: any term, or every term (spread across the texts). */
function satisfies({ terms, mode }: Search, texts: readonly (string | undefined)[]) {
  const hits = matchingTerms(terms, texts).length;
  return mode === "all" ? hits === terms.length : hits > 0;
}

function escapeRegExp(text: string) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

type Hit = { start: number; end: number; term: Term };

/**
 * Finds every occurrence of the terms in `text`, ignoring case and accents.
 * Returns indices into the code-point array of `text`, since accent folding can change string length.
 */
function findHits(text: string, terms: Term[]): { chars: string[]; hits: Hit[] } {
  const chars = [...text];
  if (terms.length === 0) return { chars, hits: [] };
  const folded = chars.map(normalize);
  const byNorm = new Map(terms.map((t) => [t.norm, t]));
  // Longest first so "Spring Boot" wins over "Spring" when both are searched.
  const pattern = [...byNorm.keys()].sort((a, b) => b.length - a.length).map(escapeRegExp).join("|");
  const re = new RegExp(pattern, "g");

  let charIdx = 0;
  let foldedIdx = 0;
  const toCharIndex = (target: number) => {
    while (foldedIdx < target && charIdx < chars.length) foldedIdx += folded[charIdx++].length;
    return charIdx;
  };

  const hits: Hit[] = [];
  for (const m of folded.join("").matchAll(re)) {
    const start = toCharIndex(m.index);
    const end = toCharIndex(m.index + m[0].length);
    hits.push({ start, end, term: byNorm.get(m[0])! });
  }
  return { chars, hits };
}

/* ---------------------------------------------------------------------------
 * Search index: every searchable string on the page, with where it lives.
 * ------------------------------------------------------------------------- */

type Entry = { id: string; section: string; label: string; text: string };

const index: Entry[] = [
  { id: "cv-summary", section: "Summary", label: "Summary", text: cv.summary },
  ...cv.experience.flatMap((j, i) => {
    const id = `cv-exp-${i}`;
    const label = `${j.role} · ${j.company}`;
    return [
      { id, section: "Experience", label, text: j.role },
      { id, section: "Experience", label, text: j.company },
      ...j.highlights.map((text) => ({ id, section: "Experience", label, text })),
    ];
  }),
  ...cv.education.flatMap((e, i) => {
    const id = `cv-edu-${i}`;
    const label = `${e.degree} · ${e.school}`;
    return [
      { id, section: "Education", label, text: e.degree },
      { id, section: "Education", label, text: e.school },
      ...e.highlights.map((text) => ({ id, section: "Education", label, text })),
    ];
  }),
  ...cv.projects.flatMap((p, i) => [
    { id: `cv-proj-${i}`, section: "Project", label: p.title, text: p.title },
    { id: `cv-proj-${i}`, section: "Project", label: p.title, text: p.description },
  ]),
  ...cv.skills.flatMap((s) => s.items.map((text) => ({ id: "cv-skills", section: "Skill", label: s.group, text }))),
  ...cv.languages.map((l) => ({ id: "cv-languages", section: "Language", label: l.label, text: l.name })),
  ...cv.certificates.flatMap((c, i) => [
    { id: `cv-cert-${i}`, section: "Certificate", label: c.title, text: c.title },
    { id: `cv-cert-${i}`, section: "Certificate", label: c.title, text: c.detail },
  ]),
  ...cv.interests.map((text) => ({ id: "cv-interests", section: "Interest", label: "Personal interests", text })),
];

// Texts grouped by CV item, for counting how many items satisfy the search.
const itemTexts = [
  ...index.reduce((byId, e) => byId.set(e.id, [...(byId.get(e.id) ?? []), e.text]), new Map<string, string[]>()).values(),
];

const allSkills = cv.skills.flatMap((s) => s.items);

/* ---------------------------------------------------------------------------
 * Page
 * ------------------------------------------------------------------------- */

export function CvPage() {
  const [params, setParams] = useSearchParams();
  const query = params.get("q") ?? "";
  const mode: Mode = params.get("mode") === "all" ? "all" : "any";
  const terms = useMemo(() => parseTerms(query), [query]);
  const search = useMemo(() => ({ terms, mode }), [terms, mode]);

  const update = (changes: Record<string, string>) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        for (const [key, value] of Object.entries(changes)) {
          if (value) next.set(key, value);
          else next.delete(key);
        }
        return next;
      },
      { replace: true },
    );

  const setQuery = (value: string) => update({ q: value });
  const setMode = (value: Mode) => update({ mode: value === "all" ? "all" : "" });
  const setTerms = (list: string[]) => setQuery(list.join(", "));

  /** Chip click: add the skill as a term, or remove it if already searched. */
  const toggleTerm = (item: string) => {
    const norm = normalize(item);
    const raws = terms.map((t) => t.raw);
    setTerms(terms.some((t) => t.norm === norm) ? terms.filter((t) => t.norm !== norm).map((t) => t.raw) : [...raws, item]);
  };

  return (
    <SearchContext.Provider value={search}>
      <article className="mx-auto max-w-5xl">
        <header className="flex flex-col gap-6 border-b border-border pb-8 md:flex-row md:items-end md:justify-between">
          <div>
            <p className="font-mono text-xs tracking-widest text-accent uppercase print:hidden">Curriculum vitae</p>
            <h1 className="mt-2 text-4xl font-bold tracking-tight">{profile.name}</h1>
            <p className="mt-1 text-lg text-muted">{cv.headline}</p>
            <ul className="mt-4 flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted">
              <li>{profile.location}</li>
              {contacts.map((c) => (
                <li key={c.href}>
                  <a href={c.href} target="_blank" rel="noreferrer" className="transition hover:text-fg">
                    {c.label}
                  </a>
                </li>
              ))}
            </ul>
          </div>
          <div className="flex flex-wrap gap-3 print:hidden">
            <a
              href={cv.pdf.href}
              download={cv.pdf.fileName}
              className="rounded-xl bg-accent px-5 py-3 text-sm font-medium text-white transition hover:opacity-90"
            >
              Download PDF
            </a>
            <a
              href={cv.pdf.href}
              target="_blank"
              rel="noreferrer"
              className="rounded-xl border border-border bg-surface px-5 py-3 text-sm font-medium transition hover:bg-surface-2"
            >
              Open PDF
            </a>
          </div>
        </header>

        <SkillSearch query={query} onQueryChange={setQuery} onTermsChange={setTerms} onModeChange={setMode} />

        <div className="mt-10 grid gap-12 lg:grid-cols-[minmax(0,1fr)_18rem] print:grid-cols-[minmax(0,1fr)_14rem]">
          <div className="space-y-12">
            <CvSection title="Summary" id="cv-summary">
              <p className="leading-relaxed text-muted text-pretty">
                <Highlight text={cv.summary} />
              </p>
            </CvSection>

            <CvSection title="Work experience">
              <Timeline
                idPrefix="cv-exp"
                entries={cv.experience.map((j) => ({ ...j, title: j.role, subtitle: j.company }))}
              />
            </CvSection>

            <CvSection title="Education">
              <Timeline idPrefix="cv-edu" entries={cv.education.map((e) => ({ ...e, title: e.degree, subtitle: e.school }))} />
            </CvSection>

            <CvSection title="Personal projects">
              <ul className="space-y-6">
                {cv.projects.map((p, i) => (
                  <Dimmable key={p.title} id={`cv-proj-${i}`} texts={[p.title, p.description]} className="break-inside-avoid">
                    <div className="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4">
                      <h3 className="font-semibold">
                        <Highlight text={p.title} />
                      </h3>
                      {p.period && <p className="shrink-0 font-mono text-xs text-muted">{p.period}</p>}
                    </div>
                    <p className="mt-2 text-sm leading-relaxed text-muted">
                      <Highlight text={p.description} />
                    </p>
                  </Dimmable>
                ))}
              </ul>
            </CvSection>
          </div>

          <aside className="space-y-10">
            <CvSection title="Languages" id="cv-languages">
              <ul className="space-y-2.5 text-sm">
                {cv.languages.map((l) => (
                  <li key={l.name} className="flex items-center justify-between gap-4">
                    <span>
                      <Highlight text={l.name} /> <span className="text-muted">({l.label})</span>
                    </span>
                    <span className="flex gap-1" aria-label={`${l.level} of 5`}>
                      {[1, 2, 3, 4, 5].map((n) => (
                        <span key={n} className={`size-2 rounded-full ${n <= l.level ? "bg-accent" : "bg-border"}`} />
                      ))}
                    </span>
                  </li>
                ))}
              </ul>
            </CvSection>

            <CvSection title="Skills" id="cv-skills">
              <div className="space-y-5">
                {cv.skills.map((s) => (
                  <div key={s.group}>
                    <h3 className="text-sm font-semibold">{s.group}</h3>
                    <Chips items={s.items} onSelect={toggleTerm} />
                  </div>
                ))}
              </div>
            </CvSection>

            <CvSection title="Certificates">
              <ul className="space-y-4 text-sm">
                {cv.certificates.map((c, i) => (
                  <Dimmable key={c.title} id={`cv-cert-${i}`} texts={[c.title, c.detail]} className="break-inside-avoid">
                    <p className="font-medium">
                      <Highlight text={c.title} />
                    </p>
                    <p className="mt-0.5 text-muted">
                      <Highlight text={c.detail} />
                    </p>
                  </Dimmable>
                ))}
              </ul>
            </CvSection>

            <CvSection title="Personal interests" id="cv-interests">
              <Chips items={cv.interests} onSelect={toggleTerm} />
            </CvSection>
          </aside>
        </div>

        <p className="mt-12 text-xs text-muted">Last updated {cv.updated}</p>
      </article>
    </SearchContext.Provider>
  );
}

/* ---------------------------------------------------------------------------
 * Search panel
 * ------------------------------------------------------------------------- */

const suggestions = ["React", "TypeScript", "Python", "Docker", "DICOM", "CI/CD", "Teamwork"];

function SkillSearch({
  query,
  onQueryChange,
  onTermsChange,
  onModeChange,
}: {
  query: string;
  onQueryChange: (value: string) => void;
  onTermsChange: (terms: string[]) => void;
  onModeChange: (mode: Mode) => void;
}) {
  const inputId = useId();
  const listId = useId();
  const search = useContext(SearchContext);
  const { terms, mode } = search;
  const places = useMemo(() => itemTexts.filter((texts) => terms.length > 0 && satisfies(search, texts)).length, [search, terms]);

  return (
    <section className="mt-8 rounded-2xl border border-border bg-surface p-4 print:hidden" aria-label="Search the CV">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label htmlFor={inputId} className="font-mono text-xs tracking-widest text-accent uppercase">
          Search by skills or abilities
        </label>
        {terms.length > 1 && (
          <div role="radiogroup" aria-label="Match mode" className="flex rounded-lg border border-border p-0.5 text-xs">
            {(["any", "all"] as const).map((m) => (
              <button
                key={m}
                type="button"
                role="radio"
                aria-checked={mode === m}
                onClick={() => onModeChange(m)}
                className={`rounded-md px-2.5 py-1 transition ${mode === m ? "bg-accent text-white" : "text-muted hover:text-fg"}`}
              >
                {m === "any" ? "Match any" : "Match all"}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="relative mt-2">
        <svg
          aria-hidden
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted"
        >
          <circle cx="9" cy="9" r="6" />
          <path d="m14 14 4 4" strokeLinecap="round" />
        </svg>
        <input
          id={inputId}
          type="search"
          list={listId}
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") onQueryChange("");
            // Enter commits the current term and starts a new one.
            if (e.key === "Enter" && query.trim() && !query.trimEnd().endsWith(",")) {
              e.preventDefault();
              onQueryChange(`${query.trimEnd()}, `);
            }
          }}
          placeholder="Separate several with commas, e.g. React, Python, teamwork"
          autoComplete="off"
          className="w-full rounded-xl border border-border bg-bg py-2.5 pr-20 pl-9 text-sm outline-none transition placeholder:text-muted focus:border-accent focus:ring-2 focus:ring-accent/25"
        />
        <datalist id={listId}>
          {allSkills.map((s) => (
            <option key={s} value={s} />
          ))}
        </datalist>
        {query && (
          <button
            type="button"
            onClick={() => onQueryChange("")}
            className="absolute top-1/2 right-2 -translate-y-1/2 rounded-lg px-2.5 py-1 text-xs text-muted transition hover:bg-surface-2 hover:text-fg"
          >
            Clear
          </button>
        )}
      </div>

      {terms.length === 0 ? (
        <div className="mt-3 flex flex-wrap items-center gap-1.5 text-sm text-muted">
          <span className="mr-1">Try:</span>
          {suggestions.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => onTermsChange([s])}
              className="rounded-md border border-border px-2 py-0.5 text-xs transition hover:border-accent hover:text-fg"
            >
              {s}
            </button>
          ))}
          <span className="ml-1">or click any skill on the page to add it.</span>
        </div>
      ) : (
        <>
          <ul className="mt-3 flex flex-wrap gap-1.5" aria-label="Active search terms">
            {terms.map((t) => (
              <li key={t.norm}>
                <button
                  type="button"
                  onClick={() => onTermsChange(terms.filter((x) => x.norm !== t.norm).map((x) => x.raw))}
                  title={`Remove “${t.raw}”`}
                  className={`flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs text-fg ring-1 transition hover:opacity-75 ${termColors[t.color].chip}`}
                >
                  <span aria-hidden className={`size-2 rounded-full ${termColors[t.color].dot}`} />
                  {t.raw}
                  <span aria-hidden className="text-muted">
                    ×
                  </span>
                </button>
              </li>
            ))}
          </ul>

          <p className="mt-3 text-sm text-muted" aria-live="polite">
            {places > 0 ? (
              <>
                <span className="font-medium text-fg">{places}</span> place{places === 1 ? "" : "s"} in the CV{" "}
                {places === 1 ? "matches" : "match"}{" "}
                {terms.length === 1 ? `“${terms[0].raw}”` : mode === "all" ? "all terms" : "at least one term"}.
              </>
            ) : (
              <>No place in the CV matches {mode === "all" && terms.length > 1 ? "all of these terms together" : "these terms"}.</>
            )}
          </p>

          <div className="mt-3 space-y-2">
            {terms.map((t) => (
              <TermMatches key={t.norm} term={t} />
            ))}
          </div>
        </>
      )}
    </section>
  );
}

/** Every string in the CV containing one term, each with its location and a highlighted snippet. */
function TermMatches({ term }: { term: Term }) {
  const [open, setOpen] = useState(true);
  const rows = useMemo(
    () => index.map((entry) => ({ entry, ...findHits(entry.text, [term]) })).filter((r) => r.hits.length > 0),
    [term],
  );
  const occurrences = rows.reduce((n, r) => n + r.hits.length, 0);

  return (
    <div className="rounded-xl border border-border bg-bg">
      <button
        type="button"
        aria-expanded={open}
        disabled={rows.length === 0}
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm"
      >
        <span aria-hidden className={`size-2 shrink-0 rounded-full ${termColors[term.color].dot}`} />
        <span className="font-medium">“{term.raw}”</span>
        <span className="text-muted">
          {occurrences === 0
            ? "· no matches"
            : `· ${occurrences} occurrence${occurrences === 1 ? "" : "s"} in ${rows.length} string${rows.length === 1 ? "" : "s"}`}
        </span>
        {rows.length > 0 && (
          <span aria-hidden className={`ml-auto text-muted transition ${open ? "rotate-90" : ""}`}>
            ›
          </span>
        )}
      </button>
      {open && rows.length > 0 && (
        <ul className="max-h-80 divide-y divide-border overflow-y-auto border-t border-border">
          {rows.map(({ entry, chars, hits }, i) => (
            <li key={`${entry.id}-${i}`}>
              <a
                href={`#${entry.id}`}
                onClick={(e) => {
                  e.preventDefault();
                  jumpTo(entry.id);
                }}
                className="block px-3 py-2 text-sm transition hover:bg-surface-2"
              >
                <span className="flex flex-wrap items-baseline gap-x-2 text-xs">
                  <span className="font-mono tracking-wide text-accent uppercase">{entry.section}</span>
                  <span className="truncate text-muted">{entry.label}</span>
                </span>
                <span className="mt-0.5 block leading-relaxed text-muted">
                  <Snippet chars={chars} hits={hits} />
                </span>
              </a>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Scrolls a CV item into view and briefly flashes it. */
function jumpTo(id: string) {
  const el = document.getElementById(id);
  if (!el) return;
  el.scrollIntoView({ behavior: "smooth", block: "center" });
  el.animate(
    [{ backgroundColor: "color-mix(in oklch, var(--color-accent) 18%, transparent)" }, { backgroundColor: "transparent" }],
    { duration: 1400, easing: "ease-out" },
  );
}

const SNIPPET_CONTEXT = 70;

/** Long strings are trimmed to the region around their matches. */
function Snippet({ chars, hits }: { chars: string[]; hits: Hit[] }) {
  const from = Math.max(0, hits[0].start - SNIPPET_CONTEXT);
  const to = Math.min(chars.length, hits[hits.length - 1].end + SNIPPET_CONTEXT);
  return (
    <>
      {from > 0 && "…"}
      <Marked chars={chars} hits={hits} from={from} to={to} />
      {to < chars.length && "…"}
    </>
  );
}

function Marked({ chars, hits, from = 0, to = chars.length }: { chars: string[]; hits: Hit[]; from?: number; to?: number }) {
  const parts: ReactNode[] = [];
  let last = from;
  for (const h of hits) {
    if (h.start > last) parts.push(chars.slice(last, h.start).join(""));
    parts.push(
      <mark key={h.start} className={`rounded-sm px-0.5 text-fg ring-1 ${termColors[h.term.color].mark}`}>
        {chars.slice(h.start, h.end).join("")}
      </mark>,
    );
    last = h.end;
  }
  if (last < to) parts.push(chars.slice(last, to).join(""));
  return <>{parts}</>;
}

/* ---------------------------------------------------------------------------
 * Building blocks
 * ------------------------------------------------------------------------- */

/** Marks every search term found in `text`, each in its own colour. */
function Highlight({ text }: { text: string }) {
  const { terms } = useContext(SearchContext);
  const { chars, hits } = useMemo(() => findHits(text, terms), [text, terms]);
  if (hits.length === 0) return <>{text}</>;
  return <Marked chars={chars} hits={hits} />;
}

/** Fades an item out while a search is active and the item doesn't satisfy it. */
function Dimmable({
  id,
  texts,
  className = "",
  children,
}: {
  id: string;
  texts: readonly string[];
  className?: string;
  children: ReactNode;
}) {
  const search = useContext(SearchContext);
  const dimmed = search.terms.length > 0 && !satisfies(search, texts);
  return (
    <li
      id={id}
      className={`${className} -mx-2 scroll-mt-24 rounded-lg px-2 transition-opacity duration-200 ${dimmed ? "opacity-35 print:opacity-100" : ""}`}
    >
      {children}
    </li>
  );
}

function CvSection({ title, id, children }: { title: string; id?: string; children: ReactNode }) {
  return (
    <section id={id} className="scroll-mt-24 rounded-lg">
      <h2 className="mb-4 font-mono text-xs tracking-widest text-accent uppercase">{title}</h2>
      {children}
    </section>
  );
}

type TimelineEntry = {
  title: string;
  subtitle: string;
  location: string;
  period: string;
  highlights: readonly string[];
};

function Timeline({ entries, idPrefix }: { entries: TimelineEntry[]; idPrefix: string }) {
  return (
    <ol className="space-y-8 border-l border-border pl-5">
      {entries.map((e, i) => (
        <Dimmable
          key={`${e.subtitle}-${e.period}`}
          id={`${idPrefix}-${i}`}
          texts={[e.title, e.subtitle, ...e.highlights]}
          className="relative break-inside-avoid"
        >
          {/* -left offset accounts for Dimmable's -mx-2/px-2 flash padding. */}
          <span aria-hidden className="absolute top-1.5 -left-[17px] size-2.5 rounded-full border-2 border-accent bg-bg" />
          <div className="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4">
            <h3 className="font-semibold">
              <Highlight text={e.title} />
            </h3>
            <p className="shrink-0 font-mono text-xs text-muted">{e.period}</p>
          </div>
          <p className="text-sm text-accent">
            <Highlight text={e.subtitle} /> <span className="text-muted">· {e.location}</span>
          </p>
          <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-muted marker:text-accent">
            {e.highlights.map((h) => (
              <li key={h}>
                <Highlight text={h} />
              </li>
            ))}
          </ul>
        </Dimmable>
      ))}
    </ol>
  );
}

function Chips({ items, onSelect }: { items: readonly string[]; onSelect: (item: string) => void }) {
  const { terms } = useContext(SearchContext);
  return (
    <ul className="mt-2 flex flex-wrap gap-1.5">
      {items.map((item) => {
        const selected = terms.some((t) => t.norm === normalize(item));
        const hit = matchingTerms(terms, [item])[0];
        const state = selected
          ? "bg-accent text-white"
          : hit
            ? `text-fg ring-1 ${termColors[hit.color].chip}`
            : terms.length > 0
              ? "bg-surface-2 text-muted opacity-50 print:opacity-100"
              : "bg-surface-2 text-muted hover:text-fg";
        return (
          <li key={item}>
            <button
              type="button"
              aria-pressed={selected}
              title={selected ? `Remove “${item}” from the search` : `Add “${item}” to the search`}
              onClick={() => onSelect(item)}
              className={`rounded-md px-2 py-1 text-xs transition print:pointer-events-none ${state}`}
            >
              {item}
            </button>
          </li>
        );
      })}
    </ul>
  );
}
