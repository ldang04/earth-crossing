import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { MAX_PROPS, PROP_SETS, PROP_SPECS, RIDE_KINDS, type EmoteKind, type PropKind } from "@somewhere/shared";
import { ERRORS, RoomClient, hostTrip, type HostTrip, type Trip } from "../net/RoomClient.ts";
import type { Profile } from "../profile.ts";
import { Bag, Camera, Check, Chevron, Close, Copy, Door, Link, Plane } from "../ui/icons.tsx";
import { sound } from "../ui/sound.ts";
import { Darkroom } from "../photo/Darkroom.tsx";
import type { Postcard } from "../photo/postcard.ts";
import { Chat, leavingChat } from "./Chat.tsx";
import { propPortraits } from "./Decor.ts";
import type { Game, GameEvents } from "./Game.ts";
import { CameraPanel } from "./CameraPanel.tsx";
import { EmotePicker, PICKER_KEY, emoteFor } from "./EmotePicker.tsx";
import { AFOOT, RIDE_KEY, RidePicker, hopWords, type Riding } from "./RidePicker.tsx";
import { PlacePill } from "./PlacePill.tsx";
import { WorldCanvas } from "./WorldCanvas.tsx";
import { stick, typing } from "./input.ts";
import { Moon, Sun } from "../ui/skyIcons.tsx";
import "./tray.css";

function Veil({ label, onBack }: { label: string; onBack: () => void }) {
  return (
    <div className="veil" role="status">
      <div className="veil-plane"><Plane size={96} /></div>
      <p>{label ? `Unfolding ${label}` : "Finding your friends"}</p>
      <button type="button" className="textlink" onClick={onBack}>Go back</button>
    </div>
  );
}

function RoomPill({ room, onLeave, say }: { room: RoomClient; onLeave: () => void; say: (t: string) => void }) {
  const view = useSyncExternalStore(room.subscribe, room.get);
  const [open, setOpen] = useState(false);
  const [sure, setSure] = useState(false);
  const [copied, setCopied] = useState(false);
  const [quiet, setQuiet] = useState(sound.muted);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return setSure(false);
    const away = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("pointerdown", away);
    window.addEventListener("keydown", esc);
    return () => {
      window.removeEventListener("pointerdown", away);
      window.removeEventListener("keydown", esc);
    };
  }, [open]);
  const copy = async (text: string, done: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1400);
      say(done);
      sound.pop();
    } catch {
      say(`The room code is ${view.code}`);
    }
  };
  const mine = view.host === view.me;
  return (
    <div className="room" ref={box}>
      <div className="pill">
        <button type="button" className="room-name" aria-expanded={open} aria-label={`Room ${view.code}. See who is here`} onClick={() => setOpen((v) => !v)}>
          <span>Room</span> <b data-testid="code">{view.code}</b>
        </button>
        <button type="button" className="room-copy" aria-label="Copy room code" onClick={() => copy(view.code, "Code copied")}>{copied ? <Check /> : <Copy />}</button>
      </div>
      {open && (
        <div className="card sheet">
          <ul className="guests">
            {view.players.map((p) => (
              <li key={p.id} className={p.online ? "" : "away"}>
                <i style={{ background: ["#D54835", "#5B84B5", "#8CC7B0", "#F3C15B"][view.players.indexOf(p) % 4] }} />
                <span>{p.name}{p.id === view.me && " (you)"}</span>
                <small>{!p.online ? "reconnecting" : p.host ? "host" : ""}</small>
              </li>
            ))}
          </ul>
          <button type="button" className="row" onClick={() => copy(`${location.origin}${location.pathname}#join=${view.code}`, "Invite link copied")}><Link /> Copy invite link</button>
          {mine && (
            <label className="row switch">
              <span>Friends can decorate</span>
              <input type="checkbox" checked={view.together} onChange={(e) => room.send({ t: "together", on: e.target.checked })} />
            </label>
          )}
          <label className="row switch">
            <span>Little sounds</span>
            <input type="checkbox" checked={!quiet} onChange={(e) => { sound.muted = !e.target.checked; setQuiet(sound.muted); }} />
          </label>
          {sure ? (
            <div className="sure">
              <p>{view.players.length > 1 ? "Head home? Your friends can stay." : "Head home? The room folds up behind you."}</p>
              <button type="button" className="solid" onClick={onLeave}>Leave</button>
              <button type="button" className="textlink" onClick={() => setSure(false)}>Stay</button>
            </div>
          ) : (
            <button type="button" className="row" onClick={() => setSure(true)}><Door /> Leave</button>
          )}
        </div>
      )}
    </div>
  );
}

function Stick() {
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const from = useRef<{ x: number; y: number } | null>(null);
  const set = (x: number, y: number) => {
    const d = Math.max(1, Math.hypot(x, y) / 44);
    setKnob({ x: x / d, y: y / d });
    stick.x = x / d / 44;
    stick.y = y / d / 44;
  };
  useEffect(() => () => void ((stick.x = 0), (stick.y = 0)), []);
  const end = () => {
    from.current = null;
    set(0, 0);
  };
  return (
    <div
      className="stick"
      aria-hidden="true"
      onPointerDown={(e) => {
        const b = e.currentTarget.getBoundingClientRect();
        from.current = { x: b.left + b.width / 2, y: b.top + b.height / 2 };
        e.currentTarget.setPointerCapture(e.pointerId);
        set(e.clientX - from.current.x, e.clientY - from.current.y);
      }}
      onPointerMove={(e) => from.current && set(e.clientX - from.current.x, e.clientY - from.current.y)}
      onPointerUp={end}
      onPointerCancel={end}
    >
      <i style={{ transform: `translate(${knob.x}px, ${knob.y}px)` }} />
    </div>
  );
}

type Held = Parameters<GameEvents["onHeld"]>[0];

type SetId = (typeof PROP_SETS)[number]["id"];

/** Which set is on the tray. Opens upward, since the tray sits at the foot of the screen. */
function SetPicker({ value, pictures, onChange }: { value: SetId; pictures: ReadonlyMap<PropKind, string>; onChange: (id: SetId) => void }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    root.current?.querySelector<HTMLElement>("[aria-checked=true]")?.focus({ preventScroll: true });
    const away = (e: PointerEvent) => !root.current?.contains(e.target as Node) && setOpen(false);
    window.addEventListener("pointerdown", away, true);
    return () => window.removeEventListener("pointerdown", away, true);
  }, [open]);
  const close = (byKey: boolean) => {
    setOpen(false);
    // After a click, Enter should set the next thing down rather than open this again.
    if (byKey) button.current?.focus({ preventScroll: true });
    else (document.activeElement as HTMLElement | null)?.blur();
  };
  return (
    <div
      ref={root}
      className="set-picker"
      onKeyDown={(e) => {
        if (!open) return;
        // While the list is up, keys belong to it and not to walking or decorating.
        e.stopPropagation();
        if (e.key === "Tab") return setOpen(false);
        if (e.key === "Escape") return close(true);
        const items = [...root.current!.querySelectorAll<HTMLElement>("[role=menuitemradio]")];
        const at = items.indexOf(document.activeElement as HTMLElement);
        const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: items.length - 1 }[e.key];
        if (to === undefined) return;
        e.preventDefault();
        items[(to + items.length) % items.length].focus();
      }}
    >
      <button ref={button} type="button" className="set-button" aria-haspopup="menu" aria-expanded={open} aria-label={`Set: ${PROP_SETS.find((s) => s.id === value)!.label}`} onClick={() => { setOpen((v) => !v); sound.tap(); }}>
        <span>{PROP_SETS.find((s) => s.id === value)!.label}</span>
        <Chevron />
      </button>
      {open && (
        <div className="set-menu" role="menu" aria-label="Decoration sets">
          {PROP_SETS.map((s) => (
            <button key={s.id} type="button" role="menuitemradio" aria-checked={s.id === value} onClick={(e) => { onChange(s.id); close(e.detail === 0); }}>
              <img src={pictures.get(COVER[s.id])} alt="" draggable={false} />
              <span>{s.label}</span>
              {s.id === value && <Check />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
/** The one thing that says what a set is. */
const COVER: Record<SetId, PropKind> = { birthday: "cake", picnic: "basket", stargazing: "telescope", camping: "tent" };

function Tray({ game, held, count, allowed, set, onSet, onClose }: { game: Game; held: Held; count: number; allowed: boolean; set: SetId; onSet: (id: SetId) => void; onClose: () => void }) {
  const { kinds } = PROP_SETS.find((s) => s.id === set)!;
  const pictures = propPortraits(game.gl, [...kinds, ...Object.values(COVER)]);
  const pick = (kind: PropKind) => {
    if (held?.kind === kind && !held.moving) game.drop();
    else game.hold(kind);
  };
  const tip = !allowed ? "The host is decorating right now" : held && !held.ok ? held.why : null;
  return (
    <div className="arrange">
      {tip && <div className={`tip ${held ? "no" : ""}`} role="status">{tip}</div>}
      <div className="card shelf">
        <SetPicker value={set} pictures={pictures} onChange={(id) => { if (id !== set && held && !held.moving) game.drop(); onSet(id); sound.pop(); }} />
        <div className="props" role="toolbar" aria-label="Decorations">
          {kinds.map((k, i) => (
            <button key={k} type="button" className="prop" aria-pressed={held?.kind === k} aria-label={PROP_SPECS[k].label} title={`${PROP_SPECS[k].label} (${i + 1})`} disabled={!allowed || (count >= MAX_PROPS && !held?.moving)} onClick={() => pick(k)}>
              <img src={pictures.get(k)} alt="" draggable={false} />
            </button>
          ))}
        </div>
        <div className="shelf-end">
          <button type="button" className="rotate" disabled={!held} onClick={() => game.rotate()}><kbd>R</kbd> Rotate</button>
          {held?.moving && <button type="button" className="textlink" onClick={() => game.putAway()}>Put away</button>}
          <button type="button" className="solid" disabled={!held?.ok} onClick={() => game.commit()}>Place</button>
        </div>
        <button type="button" className="shelf-close" aria-label="Finish decorating" onClick={onClose}><Close /></button>
      </div>
    </div>
  );
}

type Props = {
  trip: Trip;
  profile: Profile;
  onLeave: (message?: string) => void;
  /** On to another world: the same room somewhere else, or a room of our own. */
  onTravel: (trip: Trip) => void;
};

export function World({ trip, profile, onLeave, onTravel }: Props) {
  const [room] = useState(() => new RoomClient(trip, profile));
  const view = useSyncExternalStore(room.subscribe, room.get);
  const [game, setGame] = useState<Game | null>(null);
  const [ready, setReady] = useState(false);
  /** Where the host has asked to take everyone, until the room answers. */
  const [bound, setBound] = useState<string | null>(null);
  const [street, setStreet] = useState<string | null>(null);
  const [toast, setToast] = useState<{ text: string; id: number } | null>(null);
  const [emotes, setEmotes] = useState(false);
  const [riding, setRiding] = useState<Riding>(AFOOT);
  const [garage, setGarage] = useState(false);
  const ridden = useRef(false);
  const [set, setSet] = useState<SetId>(PROP_SETS[0].id);
  const [coach, setCoach] = useState(true);
  const [mode, setMode] = useState<"walk" | "arrange" | "postcard">("walk");
  const [card, setCard] = useState<Postcard | null>(null);
  const [flash, setFlash] = useState(0);
  const [passed, setPassed] = useState("");
  const wasMine = useRef(false);
  const [held, setHeld] = useState<Held>(null);
  const [reach, setReach] = useState<Parameters<GameEvents["onReach"]>[0]>(null);
  const developing = useRef(false);
  const leavePhoto = useRef(() => {});
  const gone = useRef("");
  const mouse = useRef<{ x: number; y: number } | null>(null);
  const touch = window.matchMedia("(pointer: coarse)").matches;

  const say = useCallback((text: string) => setToast({ text, id: Math.random() }), []);
  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 3600);
    return () => window.clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    // One beat of patience, so a development double mount never opens two rooms.
    const t = window.setTimeout(() => room.start(), 0);
    return () => {
      window.clearTimeout(t);
      room.leave();
    };
  }, [room]);
  useEffect(() => {
    if (view.phase === "over") view.onward === null ? onLeave(view.ending ?? undefined) : onTravel({ kind: "join", code: view.code, label: view.onward });
    // A request made just as the line dropped may never have arrived.
    if (view.phase === "lost") setBound(null);
  }, [view.phase]);

  useEffect(
    () =>
      room.hear((m) => {
        if (m.t === "joined" && m.arriving && m.player.id !== room.view.me) say(`${m.player.name} is here`);
        else if (m.t === "gone") {
          say(m.name + " went home");
          gone.current = m.name;
          sound.leave();
        } else if (m.t === "host" && m.id === room.view.me) say(gone.current ? `${gone.current} went home. You’re the host now` : "You’re the host now");
        else if (m.t === "night") {
          sound.pop();
          const who = m.by !== room.view.me && room.view.players.find((p) => p.id === m.by)?.name;
          if (who) say(m.on ? `${who} brought out the stars` : `${who} brought back the sun`);
        } else if (m.t === "candles") {
          const cake = room.view.props.get(m.id)?.kind === "cake";
          if (cake && !m.lit) sound.blow();
          else if (!cake) sound.pop();
        }
        else if (m.t === "stay") {
          setBound(null);
          say(ERRORS[m.code] ?? ERRORS.server);
        } else if (m.t === "photo" && m.why) {
          say(m.why);
          if (!m.photo) leavePhoto.current();
        } else if (m.t === "photo" && !m.photo && !developing.current) leavePhoto.current();
        else if (m.t === "shutter" && m.photo.joined.includes(room.view.me)) {
          developing.current = true;
          setFlash(Math.random());
        }
      }),
    [room],
  );

  const arrange = (on: boolean) => {
    if (!game) return;
    game.arrange(on);
    setMode(on ? "arrange" : "walk");
    setEmotes(false);
    setCoach(false);
    sound.tap();
  };
  useEffect(() => {
    if (game) game.onRide = setRiding;
  }, [game]);
  useEffect(() => {
    if (!riding.on) return;
    setGarage(false);
    setCoach(false);
    if (!ridden.current && !touch) say("F to hop off. Hold Shift to go faster.");
    ridden.current = true;
  }, [riding.on]);
  const allowed = view.host === view.me || view.together;
  useEffect(() => {
    if (!allowed) game?.drop();
  }, [allowed]);

  const turnSky = () => allowed && room.send({ t: "night", on: !room.view.night });

  /** The host brings the whole room along. A guest sets off alone and leaves the others where they are. */
  const travel = (next: HostTrip) => {
    if (view.phase !== "open") return say("Reconnecting. Try again in a moment.");
    if (view.host !== view.me) return onTravel(next);
    setBound(next.place.short);
    const { lat, lon, short } = next.place;
    room.send({ t: "travel", place: { lat, lon, label: short }, ...(next.destination ? { destination: next.destination } : {}) });
  };
  const company = view.players.length < 2 ? null : view.host === view.me ? "Everyone comes with you." : "You’ll go on your own. Your friends stay here.";

  const photo = view.photo;
  const mine = photo?.by === view.me;
  const joined = Boolean(photo?.joined.includes(view.me));
  if (photo) wasMine.current = mine;
  const plant = () => {
    if (!game) return;
    if (photo && !joined) return room.send({ t: "photo", act: "join" });
    setCard(null);
    setEmotes(false);
    setCoach(false);
    setMode("postcard");
    wasMine.current = true;
    game.startPhoto();
    sound.tap();
  };
  const packUp = () => {
    if (photo && joined && !mine) room.send({ t: "photo", act: "decline" });
    game?.stopPhoto();
    setCard(null);
    setEmotes(false);
    setMode("walk");
  };
  leavePhoto.current = () => mode === "postcard" && !card && packUp();
  // Joining a friend's picture, and leaving when it is over, follow the room.
  useEffect(() => {
    if (!game) return;
    if (joined && !mine && mode !== "postcard") {
      game.arrange(false);
      setCard(null);
      setMode("postcard");
    } else if (mode === "postcard" && !card && photo && !joined) packUp();
  }, [photo, joined]);
  useEffect(() => () => void (card && URL.revokeObjectURL(card.url)), [card]);

  const emote = (kind: EmoteKind) => {
    game?.emote(kind);
    setEmotes(false);
  };

  useEffect(() => {
    if (!game || !ready) return;
    const key = (e: KeyboardEvent) => {
      if (typing(e.target) || e.isComposing || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
      const walking = game.rig.mode === "walk";
      if (/^(Key[WASD]|Arrow)/.test(e.code)) window.setTimeout(() => setCoach(false), 2500);
      if (e.code === "KeyN" && !card) return void turnSky();
      if (mode === "postcard") {
        const pose = emoteFor(e.key);
        if (e.key === "Escape") packUp();
        else if (card) return;
        else if (e.code === PICKER_KEY) setEmotes((v) => !v);
        else if (pose) emote(pose);
        else if (mine && (e.code === "KeyC" || (e.key === "Enter" && !(e.target instanceof HTMLButtonElement)))) game.take();
        return;
      }
      if (e.code === "KeyC") return plant();
      if (e.code === "KeyB") return arrange(mode !== "arrange");
      if (mode === "arrange") {
        const n = Number(e.key);
        const { kinds } = PROP_SETS.find((s) => s.id === set)!;
        if (n >= 1 && n <= kinds.length && allowed) game.hold(kinds[n - 1]);
        else if (e.code === "KeyR") game.rotate(e.shiftKey ? -1 : 1);
        else if (e.key === "Enter" && !(e.target instanceof HTMLButtonElement)) game.commit();
        else if ((e.key === "Delete" || e.key === "Backspace") && game.held) game.putAway();
        else if (e.key === "Escape") game.held ? game.drop() : arrange(false);
        return;
      }
      if (!walking) return;
      if (e.code === "KeyE" && game.interact()) return;
      if (e.code === RIDE_KEY) return riding.on ? game.hopOff() : setGarage((v) => !v);
      // The picker may still be opening, and a number is meant for it all the same.
      const ride = garage && RIDE_KINDS[Number(e.key) - 1];
      if (ride) {
        setGarage(false);
        return game.callRide(ride);
      }
      const hit = emoteFor(e.key);
      if (hit) emote(hit);
      else if (e.code === PICKER_KEY) setEmotes((v) => !v);
      else if (e.code === "KeyV") game.rig.jump();
      else if (e.code === "KeyP") {
        const spot = game.rig.locked ? { x: innerWidth / 2, y: innerHeight / 2 } : mouse.current;
        const at = spot && game.pick(spot.x, spot.y);
        if (at) game.point(at);
        else game.pointAhead();
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [game, ready, mode, allowed, photo, card, set, riding, garage]);

  if (view.phase === "over") return null;
  return (
    <div className="play" data-ready={ready}>
      {room.welcome && (
        <WorldCanvas
          room={room}
          avatar={profile.avatar}
          onGame={setGame}
          events={{
            onReady: ({ sparse, snapped }) => {
              setReady(true);
              if (sparse) say("Few buildings are mapped here, so it stays open country.");
              else if (snapped) say("You’re on the nearest open street.");
            },
            onFail: (message, retry) => {
              if (!retry) onLeave(message);
            },
            onStreet: setStreet,
            onHeld: setHeld,
            onReach: setReach,
            onSay: say,
            onPostcard: (c) => {
              developing.current = false;
              if (c) setCard(c);
              else packUp();
            },
          }}
          onTap={(g, x, y) => {
            if (mode === "arrange") {
              if (!g.held) return allowed ? g.grab(x, y) : undefined;
              g.aim(x, y);
              // A finger has no hover, so a tap aims and the button places.
              if (!touch) g.commit();
              return;
            }
            if (mode === "postcard" || leavingChat()) return;
            const at = g.ready && g.pick(x, y);
            if (at) g.point(at);
          }}
          onHover={(g, x, y) => {
            mouse.current = { x, y };
            if (mode === "arrange") g.aim(x, y);
          }}
        />
      )}
      {(!ready || bound !== null) && <Veil label={bound ?? view.label} onBack={() => onLeave()} />}
      {ready && (
        <div className="hud">
          {mode !== "postcard" && <PlacePill label={view.label} street={street} company={company} onGo={(place) => travel(hostTrip(place))} onVisit={(dest) => travel(hostTrip(dest))} />}
          {mode !== "postcard" && game && <CameraPanel game={game} walking={mode === "walk"} />}
          {mode !== "postcard" && <RoomPill room={room} say={say} onLeave={() => onLeave()} />}
          {view.phase === "lost" && <div className="pill lost" role="status">Reconnecting…</div>}
          {toast && <div key={toast.id} className="toast" role="status">{toast.text}</div>}
          {coach && !touch && <button type="button" className="coach" onClick={() => setCoach(false)}><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> walk <kbd>Shift</kbd> jog <span>Drag to look, click to point</span><Close /></button>}
          {touch && mode !== "arrange" && !card && <Stick />}
          {reach && mode === "walk" && <button type="button" className="pill reach" onClick={() => game?.interact()}><kbd>E</kbd> {{ blow: "Blow out the candles", light: "Light the candles", douse: "Put out the fire", kindle: "Light the fire" }[reach]}</button>}
          {!reach && riding.near && !riding.on && mode === "walk" && <button type="button" className="pill reach" onClick={(e) => { e.currentTarget.blur(); game?.interact(); }}><kbd>E</kbd> {hopWords(riding)}</button>}
          {game && <Chat room={room} game={game} mode={mode} />}
          {mode === "arrange" && game && <Tray game={game} held={held} count={view.props.size} allowed={allowed} set={set} onSet={setSet} onClose={() => arrange(false)} />}
          {mode === "postcard" && game && <Darkroom room={room} game={game} photo={photo} mine={photo ? mine : wasMine.current} card={card} touch={touch} onClose={packUp} onAgain={plant} />}
          {mode === "postcard" && !card && <EmotePicker camera open={emotes} onOpen={setEmotes} onPick={emote} />}
          {flash > 0 && <div key={flash} className="flash" />}
          {photo && !joined && mode !== "postcard" && passed !== photo.id && (
            <div className="pill ask" role="status">
              <Camera size={20} /><span>{view.players.find((p) => p.id === photo.by)?.name} is taking a photo</span>
              <button type="button" className="solid" onClick={plant}>Join photo</button>
              <button type="button" className="textlink" onClick={() => setPassed(photo.id)}>Not now</button>
            </div>
          )}
          {mode === "walk" && <div className="tools">
            <EmotePicker open={emotes} onOpen={setEmotes} onPick={emote} />
            {game && <RidePicker game={game} riding={riding} open={garage} onOpen={setGarage} />}
            {allowed && <button type="button" className="round" aria-label={view.night ? "Make it day" : "Make it night"} title={`${view.night ? "Day" : "Night"} for everyone (N)`} onClick={turnSky}>{view.night ? <Sun /> : <Moon />}</button>}
            <button type="button" className="round" aria-label="Decorate" title="Decorate (B)" onClick={() => arrange(true)}><Bag /></button>
            <button type="button" className="round" aria-label="Postcard camera" title="Postcard camera (C)" onClick={plant}><Camera /></button>
          </div>}
          <p className="credits">© OpenStreetMap contributors, OpenFreeMap, OpenMapTiles, Overture Maps, Microsoft, Google Open Buildings. Terrain: Mapzen, AWS</p>
        </div>
      )}
    </div>
  );
}
