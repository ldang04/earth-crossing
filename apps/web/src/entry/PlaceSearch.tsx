import { useEffect, useId, useRef, useState } from "react";
import { SEARCH_PLACEHOLDER, matchDestinations, type Destination, type PlaceHit } from "@somewhere/shared";
import { Arrow, Pin } from "../ui/icons.tsx";

type State = "idle" | "loading" | "ready" | "empty" | "failed";
/** A curated destination offered beside the ordinary results, never instead of them. */
type Entry = { curated: Destination } | { hit: PlaceHit };

const region = (() => {
  try {
    const names = new Intl.DisplayNames(undefined, { type: "region" });
    return (code: string) => names.of(code) ?? code;
  } catch {
    return (code: string) => code;
  }
})();

export function PlaceSearch({ onGo, onVisit }: { onGo: (place: PlaceHit) => void; onVisit?: (dest: Destination) => void }) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<PlaceHit[]>([]);
  const [active, setActive] = useState(-1);
  const [state, setState] = useState<State>("idle");
  const [attempt, setAttempt] = useState(0);
  const [nudge, setNudge] = useState(false);
  const wantsGo = useRef(false);
  const list = useId();

  useEffect(() => {
    const q = query.trim();
    setNudge(false);
    setActive(-1);
    if (q.length < 2) {
      setResults([]);
      setState("idle");
      return;
    }
    const abort = new AbortController();
    setState("loading");
    const timer = window.setTimeout(async () => {
      try {
        const response = await fetch(`/api/geocode?q=${encodeURIComponent(q)}`, { signal: abort.signal });
        const data = (await response.json()) as { results?: PlaceHit[] };
        if (!response.ok) throw new Error("search");
        const hits = data.results ?? [];
        setResults(hits);
        setState(hits.length ? "ready" : "empty");
        if (wantsGo.current && hits.length === 1 && !(onVisit && matchDestinations(q).length)) onGo(hits[0]);
        else if (wantsGo.current && hits.length) setNudge(true);
        wantsGo.current = false;
      } catch (error) {
        if ((error as Error).name === "AbortError") return;
        wantsGo.current = false;
        setResults([]);
        setState("failed");
      }
    }, attempt ? 0 : 280);
    return () => {
      window.clearTimeout(timer);
      abort.abort();
    };
  }, [query, attempt, onGo, onVisit]);

  const curated: Destination[] = onVisit ? matchDestinations(query.trim()) : [];
  const entries: Entry[] = [...curated.map((c) => ({ curated: c })), ...results.map((hit) => ({ hit }))];
  const pick = (e: Entry) => ("curated" in e ? onVisit!(e.curated) : onGo(e.hit));

  /** Several places share most names, so only a clear pick starts the trip. */
  const go = () => {
    if (active >= 0 && entries[active]) pick(entries[active]);
    else if (state === "ready" && entries.length === 1) pick(entries[0]);
    else if (state === "ready" || (state === "empty" && curated.length === 1)) {
      if (curated.length === 1 && results.length === 0) return pick(entries[0]);
      setNudge(true);
      setActive(0);
    } else if (state === "loading") wantsGo.current = true;
    else if (state === "failed") setAttempt((n) => n + 1);
  };

  // A failed search closes the list so the Retry offer stands alone; curated picks still show while loading or empty.
  const open = state === "ready" || (curated.length > 0 && (state === "loading" || state === "empty"));
  return (
    <form
      className="search"
      role="search"
      onSubmit={(e) => {
        e.preventDefault();
        go();
      }}
    >
      <div className={`field ${open ? "open" : ""}`}>
        <span className="field-pin"><Pin size={30} /></span>
        <input
          value={query}
          onChange={(e) => {
            setAttempt(0);
            setQuery(e.target.value);
          }}
          onKeyDown={(e) => {
            // Enter while composing Japanese or Vietnamese text confirms the word, not the trip.
            if (e.nativeEvent.isComposing || e.keyCode === 229) {
              if (e.key === "Enter") e.preventDefault();
              return;
            }
            if (e.key === "ArrowDown" && entries.length) {
              e.preventDefault();
              setActive((v) => (v + 1) % entries.length);
            } else if (e.key === "ArrowUp" && entries.length) {
              e.preventDefault();
              setActive((v) => (v <= 0 ? entries.length - 1 : v - 1));
            } else if (e.key === "Escape") setResults([]), setState("idle");
          }}
          placeholder={SEARCH_PLACEHOLDER}
          aria-label={SEARCH_PLACEHOLDER}
          role="combobox"
          aria-expanded={open}
          aria-controls={list}
          aria-activedescendant={active >= 0 ? `${list}-${active}` : undefined}
          autoComplete="off"
          spellCheck={false}
          autoFocus={window.matchMedia("(min-width: 860px)").matches}
        />
        <button type="submit" className="go" aria-label="Go there" disabled={query.trim().length < 2}><Arrow /></button>
        {open && (
          <ul id={list} role="listbox" className="matches">
            {nudge && <li className="matches-note" role="presentation">Which one do you mean?</li>}
            {entries.map((e, i) => {
              const key = "curated" in e ? `dest-${e.curated.id}` : e.hit.id;
              const label = "curated" in e ? e.curated.label : e.hit.label;
              const detail = "curated" in e ? `${e.curated.site} · ${region(e.curated.countryCode)}` : e.hit.detail;
              return (
                <li key={key} id={`${list}-${i}`} role="option" aria-selected={i === active}>
                  <button type="button" tabIndex={-1} className={`${i === active ? "active" : ""} ${"curated" in e ? "pc-curated" : ""}`} onPointerMove={() => setActive(i)} onClick={() => pick(e)}>
                    <Pin size={18} />
                    <span><strong>{label}</strong><small>{detail}</small></span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      <p className="hint" role="status">
        {state === "loading" && "Looking around the world…"}
        {state === "empty" && curated.length === 0 && "Nothing by that name. Try adding a city or country."}
        {state === "failed" && <>The search didn’t get through. <button type="button" className="textlink" onClick={() => setAttempt((n) => n + 1)}>Retry</button></>}
      </p>
    </form>
  );
}
