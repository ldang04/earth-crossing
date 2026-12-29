import { useEffect, useRef, useState } from "react";
import type { EmoteKind, PhotoState } from "@somewhere/shared";
import type { RoomClient } from "../net/RoomClient.ts";
import { Camera, Close } from "../ui/icons.tsx";
import { sound } from "../ui/sound.ts";
import type { Game } from "../world/Game.ts";
import { FILTERS } from "../world/Pipeline.ts";
import { RATIO, frameShare, type Postcard } from "./postcard.ts";

const SWATCH = ["linear-gradient(135deg,#bcd6ed,#f3c15b)", "linear-gradient(135deg,#f6b45f,#e0795a)", "linear-gradient(135deg,#e3cfb4,#b9a99b)", "linear-gradient(135deg,#bfe6d3,#8cc7b0)"];

function useCount(photo: PhotoState | null, room: RoomClient) {
  const [n, setN] = useState<number | null>(null);
  const last = useRef<number | null>(null);
  useEffect(() => {
    if (!photo?.countAt) {
      last.current = null;
      return setN(null);
    }
    const at = photo.countAt;
    const t = window.setInterval(() => {
      const left = Math.max(1, Math.min(3, Math.ceil((at - room.now()) / 1000)));
      if (left !== last.current) sound.tick();
      last.current = left;
      setN(left);
    }, 50);
    return () => window.clearInterval(t);
  }, [photo?.countAt]);
  return n;
}

/** The frame, the lens controls and the countdown. The place itself is always the live world behind it. */
export function Darkroom({ room, game, photo, mine, card, poses, onPose, onClose, onAgain }: { room: RoomClient; game: Game; photo: PhotoState | null; mine: boolean; card: Postcard | null; poses: Array<{ kind: EmoteKind; label: string; face: string }> | null; onPose: (kind: EmoteKind) => void; onClose: () => void; onAgain: () => void }) {
  const [filter, setFilter] = useState(game.filter);
  const [stamp, setStamp] = useState(game.stamp);
  const [size, setSize] = useState({ w: window.innerWidth, h: window.innerHeight });
  const count = useCount(photo, room);
  const close = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    const fit = () => setSize({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, []);
  useEffect(() => close.current?.focus(), [card]);
  const h = size.h * frameShare(size.w, size.h);
  const others = photo ? photo.joined.filter((id) => id !== room.view.me).length : 0;
  const waiting = room.view.players.filter((p) => p.online && p.here).length - 1 - others;

  if (card)
    return (
      <div className="developed" role="dialog" aria-label="Your postcard">
        <figure><img src={card.url} width={card.width} height={card.height} alt={`A postcard from ${room.view.label}`} /></figure>
        <div className="developed-actions">
          <a ref={close} className="solid" href={card.url} download={card.name}>Save postcard</a>
          {mine && <button type="button" className="pill" onClick={onAgain}><Camera size={20} /> Another</button>}
          <button type="button" className="textlink" onClick={onClose}>Back to walking</button>
        </div>
      </div>
    );
  return (
    <div className="darkroom">
      <div className="frame" style={{ width: h * RATIO, height: h }}><i /><i /><i /><i /></div>
      {count !== null && <div key={count} className="count" role="status">{count}</div>}
      <button type="button" className="round shut" aria-label="Put the camera away" onClick={onClose}><Close /></button>
      {poses && <div className="poses">{poses.map((p) => <button key={p.kind} type="button" className="round" aria-label={p.label} onClick={() => onPose(p.kind)}>{p.face}</button>)}</div>}
      <div className="lens">
        {mine ? (
          <>
            <div className="films" role="radiogroup" aria-label="Film">
              {FILTERS.map((name, i) => <button key={name} type="button" role="radio" aria-checked={filter === i} disabled={count !== null} title={name} aria-label={name} style={{ background: SWATCH[i] }} onClick={() => { game.filter = i; setFilter(i); sound.tap(); }} />)}
            </div>
            <button type="button" className="shutter" aria-label="Take the picture" disabled={!photo || photo.countAt !== null} onClick={() => game.take()}><i /></button>
            <label className="switch stampy"><input type="checkbox" checked={stamp} disabled={count !== null} onChange={(e) => { game.stamp = e.target.checked; setStamp(e.target.checked); }} /><span>Place and date</span></label>
          </>
        ) : poses ? <p>Walk into the picture and strike a pose</p> : <p>Walk into the picture, and strike a pose with <kbd>E</kbd> <kbd>1</kbd> <kbd>2</kbd> <kbd>3</kbd></p>}
      </div>
      {mine && <p className="lens-note">{count !== null ? "The camera is set. Stay as you are, or strike a pose!" : others ? `${others === 1 ? "One friend is" : `${others} friends are`} in the picture` : waiting > 0 ? "Your friends have been asked to join" : poses ? "Drag to look around" : "Drag to orbit, scroll to zoom, Shift-drag to slide"}</p>}
    </div>
  );
}
