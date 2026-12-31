import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import { CHAT_MAX, chatLength, cleanChat } from "@somewhere/shared";
import type { RoomClient } from "../net/RoomClient.ts";
import { Send, Speech } from "../ui/chatIcons.tsx";
import { sound } from "../ui/sound.ts";
import type { Game } from "./Game.ts";
import { typing } from "./input.ts";
import "./chat.css";

/** The room answers in a blink. After this long without a word, the line is probably dead. */
const PATIENCE = 6000;
const cut = (text: string) => (chatLength(text) > CHAT_MAX ? [...text].slice(0, CHAT_MAX).join("") : text);

let leftAt = -Infinity;
/** A tap on the world while typing only puts the keyboard away. It does not also point at something. */
export function leavingChat() {
  const field = document.activeElement;
  const inside = field instanceof HTMLElement && field.matches(".chat input");
  if (inside) field.blur();
  return inside || performance.now() - leftAt < 400;
}

/** How far an on-screen keyboard comes up over the page. Browsers slide it over the top without telling the layout. */
function useKeyboard(on: boolean) {
  const [up, setUp] = useState(0);
  useEffect(() => {
    const v = window.visualViewport;
    if (!on || !v) return setUp(0);
    const fit = () => {
      const covered = document.documentElement.clientHeight - v.height - v.offsetTop;
      // A little is only the address bar, and a pinched page is zoomed and not covered.
      setUp(v.scale > 1.05 || covered < 80 ? 0 : Math.round(covered));
    };
    fit();
    v.addEventListener("resize", fit);
    v.addEventListener("scroll", fit);
    return () => {
      v.removeEventListener("resize", fit);
      v.removeEventListener("scroll", fit);
    };
  }, [on]);
  return up;
}

type Note = { text: string; until: "back" | number };

/** The long field at the foot of the screen, and everything said in the room while we are in it. */
export function Chat({ room, game, mode }: { room: RoomClient; game: Game; mode: "walk" | "arrange" | "postcard" }) {
  const phase = useSyncExternalStore(room.subscribe, () => room.view.phase);
  const [draft, setDraft] = useState("");
  const [note, setNote] = useState<Note | null>(null);
  const [heard, setHeard] = useState<Array<{ n: number; text: string }>>([]);
  const [focused, setFocused] = useState(false);
  const [under, setUnder] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const log = useRef<HTMLDivElement>(null);
  /** Sent, and not yet heard back about. */
  const waiting = useRef(new Map<number, { text: string; timer: number }>());
  const count = useRef(0);
  /** The key that brought us here, which may still be held down. */
  const opener = useRef("");
  const latest = useRef(draft);
  latest.current = draft;
  const walking = mode === "walk";
  const up = useKeyboard(focused);

  const settle = (ref: number) => {
    const sent = waiting.current.get(ref);
    if (sent) window.clearTimeout(sent.timer);
    waiting.current.delete(ref);
    return sent;
  };
  /** It did not get through. The words go back in the field, unless something new is already there. */
  const giveBack = (ref: number, why: string, until: Note["until"] = 6000) => {
    const sent = settle(ref);
    if (!sent) return;
    game.bubbles.unsay(room.view.me, ref);
    const free = !latest.current.trim();
    if (free) setDraft((latest.current = sent.text));
    setNote({ text: free ? why : `${why} Not sent: “${sent.text}”`, until });
    sound.nope();
  };

  useEffect(
    () =>
      room.hear((m) => {
        if (m.t === "unsaid") giveBack(m.ref, m.reason === "slow" ? "One moment, that was a lot at once. Try again in a second." : "That message can’t be sent. Try fewer or simpler words.");
        else if (m.t === "gone") game.bubbles.clear(m.id);
        else if (m.t === "say") {
          if (m.ref !== undefined) return void settle(m.ref);
          game.bubbles.say(m.id, m.text);
          sound.chat();
          const name = room.view.players.find((p) => p.id === m.id)?.name ?? "A friend";
          const n = ++count.current;
          setHeard((all) => [...all.slice(-3), { n, text: `${name} says: ${m.text}` }]);
          window.setTimeout(() => setHeard((all) => all.filter((h) => h.n !== n)), 15_000);
        }
      }),
    [room, game],
  );
  useEffect(() => {
    if (phase === "lost") for (const ref of [...waiting.current.keys()]) giveBack(ref, "The connection dropped before that got through. Your message is kept here.", "back");
    if (phase === "open") setNote((n) => (n?.until === "back" ? null : n));
  }, [phase]);
  useEffect(() => () => {
    for (const { timer } of waiting.current.values()) window.clearTimeout(timer);
  }, []);
  useEffect(() => {
    if (!note || note.until === "back") return;
    const t = window.setTimeout(() => setNote(null), note.until);
    return () => window.clearTimeout(t);
  }, [note]);

  const send = () => {
    const text = cut(cleanChat(draft)).trim();
    // Enter on an empty field is how people say they are done.
    if (!text) {
      setDraft("");
      return field.current?.blur();
    }
    if (phase !== "open") {
      setNote({ text: "Reconnecting. Your message is kept here, so send it again in a moment.", until: "back" });
      return sound.nope();
    }
    const ref = ++count.current;
    waiting.current.set(ref, { text, timer: window.setTimeout(() => giveBack(ref, "That may not have got through. Your message is kept here."), PATIENCE) });
    room.send({ t: "say", ref, text });
    game.bubbles.say(room.view.me, text, ref);
    setDraft("");
    setNote(null);
    sound.tap();
    // Straight back to walking. Enter or / opens the field again.
    field.current?.blur();
  };

  useEffect(() => {
    // A field that is taken away while in use never says that it lost the focus.
    if (!walking) return setFocused(false);
    let clicked: Element | null = null;
    const click = (e: MouseEvent) => void (clicked = e.detail ? (e.target as Element).closest("button, a") : null);
    const key = (e: KeyboardEvent) => {
      if (e.key === "Tab") clicked = null;
      if ((e.key !== "/" && e.key !== "Enter") || e.defaultPrevented || typing(e.target) || e.isComposing || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
      // Enter still presses a button somebody tabbed to. One left focused by a click should not swallow it.
      const button = e.target instanceof Element && e.target.closest("button, a");
      if (e.key === "Enter" && button && button !== clicked) return;
      // Otherwise the slash that opens the field is typed into it.
      e.preventDefault();
      opener.current = e.key;
      field.current?.focus({ preventScroll: true });
    };
    window.addEventListener("click", click, true);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("click", click, true);
      window.removeEventListener("keydown", key);
    };
  }, [walking]);

  // Names at the foot of the screen, and what their owners say, keep above whatever stands there.
  useLayoutEffect(() => {
    const hud = log.current!.closest(".hud")!;
    const fit = () => {
      const foot = hud.getBoundingClientRect().bottom;
      const tops = [...hud.querySelectorAll(".chat, .tools, .stick, .shelf, .coach")].map((el) => el.getBoundingClientRect().top);
      game.markers.floor = Math.max(40, Math.round(foot - Math.min(foot, ...tops)));
    };
    fit();
    // The hints and the buttons come and go on their own.
    const t = window.setInterval(fit, 300);
    return () => window.clearInterval(t);
  }, [game, mode, up]);

  // Jogging straight ahead carries the doll to the foot of the screen, behind the field. Nobody should lose sight of their feet.
  useEffect(() => {
    if (!walking || focused) return setUnder(false);
    const t = window.setInterval(() => {
      const box = field.current?.form?.getBoundingClientRect();
      if (!box) return;
      const at = (lift: number) => {
        const p = game.doll.root.position.clone();
        p.y += lift;
        p.project(game.camera);
        return { x: (p.x * 0.5 + 0.5) * window.innerWidth, y: (0.5 - p.y * 0.5) * window.innerHeight };
      };
      const feet = at(0);
      setUnder(feet.y > box.top && at(1.9).y < box.bottom && feet.x > box.left - 20 && feet.x < box.right + 20);
    }, 100);
    return () => window.clearInterval(t);
  }, [walking, focused, game]);

  const left = CHAT_MAX - chatLength(draft);
  return (
    <>
      {walking && (
        <form
          className={`chat ${under ? "under" : ""}`}
          data-up={up > 0 || undefined}
          style={{ "--up": `${up}px` } as CSSProperties}
          onSubmit={(e) => {
            e.preventDefault();
            send();
          }}
        >
          <span className="chat-mark"><Speech size={23} /></span>
          <input
            ref={field}
            value={draft}
            onChange={(e) => setDraft((e.nativeEvent as InputEvent).isComposing ? e.target.value : cut(e.target.value))}
            onCompositionEnd={(e) => setDraft(cut(e.currentTarget.value))}
            onKeyDown={(e) => {
              // Enter while composing Vietnamese or Japanese finishes the word, not the message.
              if (e.nativeEvent.isComposing || e.keyCode === 229) {
                if (e.key === "Enter") e.preventDefault();
                return;
              }
              if (e.key === "Escape") e.currentTarget.blur();
              else if (e.key === "Enter") {
                e.preventDefault();
                if (!e.repeat) send();
              } else if (e.repeat && e.key === opener.current) e.preventDefault();
              else opener.current = "";
            }}
            onFocus={() => setFocused(true)}
            onBlur={() => {
              leftAt = performance.now();
              setFocused(false);
            }}
            dir="auto"
            placeholder="Say something…"
            aria-label="Say something to everyone here"
            autoComplete="off"
            enterKeyHint="send"
          />
          {left <= 20 && <small className={left ? "" : "full"} aria-hidden="true">{left}</small>}
          {!focused && !draft && <kbd aria-hidden="true">/</kbd>}
          {/* Pressing it must not take the focus first, or a phone's keyboard drops and the button moves away. */}
          <button type="submit" aria-label="Send" disabled={!draft.trim()} onPointerDown={(e) => e.preventDefault()} onMouseDown={(e) => e.preventDefault()}><Send /></button>
          <p className="chat-note" role="status">{note?.text}</p>
        </form>
      )}
      <div ref={log} className="chat-log" role="log" aria-live="polite" aria-relevant="additions" aria-label="Messages">
        {heard.map((h) => <p key={h.n}>{h.text}</p>)}
      </div>
    </>
  );
}
