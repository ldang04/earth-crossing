import { useCallback, useState } from "react";
import { cleanCode, type Destination } from "@somewhere/shared";
import { Entry } from "./entry/Entry.tsx";
import { savedSeat, type Trip } from "./net/RoomClient.ts";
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

  const change = (p: Profile) => {
    setProfile(p);
    saveProfile(p);
  };
  const leave = useCallback((message?: string) => {
    setTrip(null);
    setNotice(message ?? null);
  }, []);
  const go = (next: Trip) => {
    setNotice(null);
    setTrip(next);
  };

  if (trip) return <World trip={trip} profile={profile} onLeave={leave} />;
  return (
    <Entry
      profile={profile}
      onProfile={change}
      code={invitedCode()}
      notice={notice}
      onHost={(place) => go({ kind: "host", place })}
      onVisit={(dest) => {
        const at = dest.arrival ?? dest.locator;
        go({ kind: "host", destination: dest.id, place: { id: `dest:${dest.id}`, label: dest.label, detail: dest.site, lat: at.lat, lon: at.lon, kind: "destination", short: dest.label } });
      }}
      onJoin={(code) => go({ kind: "join", code })}
    />
  );
}
