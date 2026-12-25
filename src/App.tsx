import { useEffect } from "react";
import { useGame } from "./game/store";
import { GameCanvas } from "./scene/GameCanvas";
import { ArtistSelect } from "./ui/ArtistSelect";
import { Calibration } from "./ui/Calibration";
import { MainMenu } from "./ui/MainMenu";
import { PlayScreen } from "./ui/PlayScreen";
import { Results } from "./ui/Results";
import { SongSelect } from "./ui/SongSelect";
import { TrophyToasts } from "./ui/Trophies";
import { Studio } from "./ui/studio/Studio";

export function App() {
  const screen = useGame((s) => s.screen);
  const runId = useGame((s) => s.runId);
  const init = useGame((s) => s.init);

  useEffect(() => {
    void init();
  }, [init]);

  return (
    <div className="relative h-full w-full overflow-hidden bg-black">
      <GameCanvas />
      <div className="pointer-events-none absolute inset-0">
        {screen === "menu" && <MainMenu />}
        {screen === "artist" && <ArtistSelect />}
        {screen === "song" && <SongSelect />}
        {screen === "calibration" && <Calibration />}
        {screen === "playing" && <PlayScreen key={runId} />}
        {screen === "results" && <Results />}
        {screen === "studio" && <Studio />}
      </div>
      <TrophyToasts />
    </div>
  );
}
