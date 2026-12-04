// Sound loops on map items (shared/mapZones.ts): each plays while a listener's character is within
// its radius, louder closer. The board listens for every player's character; a phone for its own.
// Only direct audio files play here (the music player handles YouTube and SoundCloud links).
import { useEffect, useRef } from "react";
import { soundsHeard } from "../../../shared/mapZones.ts";
import type { MapInfo } from "../../../shared/types.ts";

export function MapSounds({ map, listeners, volume = 1, muted = false }: { map: MapInfo; listeners: { x: number; y: number }[]; volume?: number; muted?: boolean }) {
  const playing = useRef(new Map<string, HTMLAudioElement>());
  const heard = soundsHeard(map, listeners);
  const key = JSON.stringify(heard.map((h) => [h.id, h.url, h.level]));
  useEffect(() => {
    const now = new Map(heard.map((h) => [h.id, h]));
    for (const [id, audio] of playing.current) {
      if (!now.has(id) || now.get(id)!.url !== audio.dataset.url) {
        audio.pause();
        playing.current.delete(id);
      }
    }
    for (const h of heard) {
      let audio = playing.current.get(h.id);
      if (!audio) {
        audio = new Audio(h.url);
        audio.loop = true;
        audio.dataset.url = h.url;
        playing.current.set(h.id, audio);
        // Browsers may refuse until someone has tapped the page; it starts on the next change after that.
        audio.play().catch(() => playing.current.delete(h.id));
      }
      audio.volume = muted ? 0 : Math.max(0, Math.min(1, h.level * volume));
    }
  }, [key, volume, muted]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => playing.current.forEach((a) => a.pause()), []);
  return null;
}
