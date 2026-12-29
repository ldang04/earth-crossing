import { useCallback, useState } from "react";
import { cleanCode } from "@somewhere/shared";
import { Entry } from "./entry/Entry.tsx";
import { hostTrip, savedSeat, type Trip } from "./net/RoomClient.ts";
import { loadProfile, saveProfile, type Profile } from "./profile.ts";
import { World } from "./world/World.tsx";

const invitedCode = () => cleanCode(/[#&]join=([A-Za-z0-9]{5})/.exec(window.location.hash)?.[1] ?? "");

/** A refresh mid-visit walks straight back in. */
function returning(): Trip | null {
  const code = invitedCode();
  return code && savedSeat()?.code === code ? { kind: "join", code } : null;
}

export function App() {
  const [profile, setProfile] = useState<Profile>(loadProfile);
  const [trip, setTrip] = useState<Trip | null>(returning);
  const [notice, setNotice] = useState<string | null>(null);
  /** Every trip gets a world of its own, even back under the same code. */
  const [visit, setVisit] = useState(0);

  const change = (p: Profile) => {
    setProfile(p);
    saveProfile(p);
  };
  const leave = useCallback((message?: string) => {
    setTrip(null);
    setNotice(message ?? null);
  }, []);
  const go = useCallback((next: Trip) => {
    setNotice(null);
    setTrip(next);
    setVisit((n) => n + 1);
  }, []);

  if (trip) return <World key={visit} trip={trip} profile={profile} onLeave={leave} onTravel={go} />;
  return (
    <Entry
      profile={profile}
      onProfile={change}
      code={invitedCode()}
      notice={notice}
      onHost={(place) => go(hostTrip(place))}
      onVisit={(dest) => go(hostTrip(dest))}
      onJoin={(code) => go({ kind: "join", code })}
    />
  );
}
