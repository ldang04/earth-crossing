import { useState } from "react";
import type { Destination, PlaceHit } from "@somewhere/shared";
import type { Profile } from "../profile.ts";
import { Launcher } from "../launcher/Launcher.tsx";
import { DollStudio } from "./DollStudio.tsx";

type Props = {
  profile: Profile;
  onProfile: (p: Profile) => void;
  onHost: (place: PlaceHit) => void;
  onVisit: (dest: Destination) => void;
  onJoin: (code: string) => void;
  code: string;
  notice: string | null;
};

/** The opening screen: the doll studio on the left, the Planet Crossing launcher on the right. */
export function Entry({ profile, onProfile, onHost, onVisit, onJoin, code, notice }: Props) {
  // On a phone the studio starts folded to a preview; one tap opens the full dressing room.
  const [open, setOpen] = useState(false);
  // One launch at a time: a second tap while a room is opening does nothing. A failure remounts Entry, which resets this.
  const [pending, setPending] = useState(false);
  const once = <T,>(f: (v: T) => void) => (v: T) => {
    if (pending) return;
    setPending(true);
    f(v);
  };
  return (
    <main className="entry">
      <div className={`pc-left ${open ? "pc-open" : ""}`}>
        <DollStudio profile={profile} onChange={onProfile} />
        <button type="button" className="pc-edit" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          {open ? "Done" : "Edit your doll"}
        </button>
      </div>
      <Launcher onHost={once(onHost)} onVisit={once(onVisit)} onJoin={once(onJoin)} code={code} notice={notice} pending={pending} />
    </main>
  );
}
