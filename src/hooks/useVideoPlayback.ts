import { useEffect, useState } from 'react';
import type { RefObject } from 'react';

export function useVideoPlayback(videoRef: RefObject<HTMLVideoElement | null>, videoUrl: string | null) {
  const [playback, setPlayback] = useState({ duration: 0, time: 0, source: '', playing: false });

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !videoUrl) return;

    const update = () => {
      const ready = video.currentSrc === videoUrl && video.readyState >= 1
        && Number.isFinite(video.duration) && video.duration > 0;
      setPlayback({
        duration: ready ? video.duration : 0,
        time: ready ? video.currentTime : 0,
        source: videoUrl,
        playing: ready && !video.paused && !video.ended,
      });
    };
    const events = ['loadedmetadata', 'durationchange', 'timeupdate', 'seeking', 'seeked', 'emptied', 'play', 'pause', 'ended'];
    events.forEach(event => video.addEventListener(event, update));
    update();
    return () => events.forEach(event => video.removeEventListener(event, update));
  }, [videoRef, videoUrl]);

  const canSeek = playback.source === videoUrl && playback.duration > 0;
  const seek = (seconds: number) => {
    const video = videoRef.current;
    if (!canSeek || !video || video.currentSrc !== videoUrl) return;
    video.currentTime = Math.min(playback.duration, Math.max(0, seconds));
  };
  return {
    time: canSeek ? playback.time : 0,
    duration: canSeek ? playback.duration : 0,
    playing: canSeek && playback.playing,
    canSeek,
    seek,
  };
}
