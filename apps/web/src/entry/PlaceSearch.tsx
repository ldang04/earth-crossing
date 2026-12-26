import { useEffect, useId, useRef, useState } from "react";
import type { PlaceHit } from "@somewhere/shared";
import { Arrow, Pin } from "../ui/icons.tsx";

type State = "idle" | "loading" | "ready" | "empty" | "failed";

export function PlaceSearch({ onGo }: { onGo: (place: PlaceHit) => void }) {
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
        if (wantsGo.current && hits.length === 1) onGo(hits[0]);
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
  }, [query, attempt]);

  /** Several places share most names, so only a clear pick starts the trip. */
  const go = () => {
    if (active >= 0 && results[active]) onGo(results[active]);
    else if (state === "ready" && results.length === 1) onGo(results[0]);
    else if (state === "ready") {
      setNudge(true);
      setActive(0);
    } else if (state === "loading") wantsGo.current = true;
    else if (state === "failed") setAttempt((n) => n + 1);
  };

  const open = state === "ready";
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
            if (e.key === "ArrowDown" && results.length) {
              e.preventDefault();
              setActive((v) => (v + 1) % results.length);
            } else if (e.key === "ArrowUp" && results.length) {
              e.preventDefault();
              setActive((v) => (v <= 0 ? results.length - 1 : v - 1));
            } else if (e.key === "Escape") setResults([]), setState("idle");
          }}
          placeholder="An address, a landmark, a town"
          aria-label="Where do you want to go?"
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
            {results.map((r, i) => (
              <li key={r.id} id={`${list}-${i}`} role="option" aria-selected={i === active}>
                <button type="button" tabIndex={-1} className={i === active ? "active" : ""} onPointerMove={() => setActive(i)} onClick={() => onGo(r)}>
                  <Pin size={18} />
                  <span><strong>{r.label}</strong><small>{r.detail}</small></span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <p className="hint" role="status">
        {state === "loading" && "Looking around the world…"}
        {state === "empty" && "Nothing by that name. Try adding a city or country."}
        {state === "failed" && <>The search didn’t get through. <button type="button" className="textlink" onClick={() => setAttempt((n) => n + 1)}>Retry</button></>}
        {state === "idle" && "Anywhere on Earth. Coordinates like 35.0037, 135.7788 work too."}
      </p>
    </form>
  );
}
