"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { pickType, recorderProblem, recordingUnavailable, type RecorderProblem } from "@/lib/recording";

// Recording an answer with the browser's own camera and microphone. Nothing leaves the device here: the page that
// uses this hook uploads the result once the person has watched it back and chosen to use it. The camera and the
// microphone are released the moment recording stops (the light goes off), and again if the page is left.

export type RecorderState = "idle" | "asking" | "ready" | "recording" | "recorded" | "problem";

/** What was recorded. For a video answer both: the picture with sound, and the sound alone (the part that is read). */
export type Recorded = { video: Blob | null; audio: Blob; durationMs: number };

type Options = {
  wanted: "video" | "voice";
  maxSeconds: number;
  /** The types the API takes ("video/webm", "audio/mp4"...), from the job's limits. */
  videoTypes: readonly string[];
  audioTypes: readonly string[];
};

const BARS = 32;
// About 1.3 Mbit/s for picture and sound: three minutes stay well inside the upload limit, and faces stay clear.
const VIDEO_BITS = 1_200_000;
const AUDIO_BITS = 64_000;
const MIN_MS = 1500;

type Live = {
  stream: MediaStream;
  context: AudioContext | null;
  frame: number;
  timer: number;
  startedAt: number;
  recorders: MediaRecorder[];
  video: Blob[];
  audio: Blob[];
  videoType: string | null;
  audioType: string;
  pending: number;
};

export function useRecorder({ wanted, maxSeconds, videoTypes, audioTypes }: Options) {
  const [state, setState] = useState<RecorderState>("idle");
  const [problem, setProblem] = useState<RecorderProblem | null>(null);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [levels, setLevels] = useState<number[]>(() => Array(BARS).fill(0));
  const [recorded, setRecorded] = useState<Recorded | null>(null);
  const live = useRef<Live | null>(null);
  const session = useRef(0);

  /** Stop the camera and microphone and everything listening to them. */
  const release = useCallback(() => {
    const current = live.current;
    live.current = null;
    if (!current) return;
    window.clearInterval(current.timer);
    cancelAnimationFrame(current.frame);
    for (const recorder of current.recorders) {
      recorder.ondataavailable = null;
      recorder.onstop = null;
      if (recorder.state !== "inactive") {
        try {
          recorder.stop();
        } catch {
          // Already stopping.
        }
      }
    }
    for (const track of current.stream.getTracks()) track.stop();
    void current.context?.close().catch(() => undefined);
    setStream(null);
  }, []);

  useEffect(() => release, [release]);

  const fail = useCallback(
    (error: unknown) => {
      release();
      setProblem(recorderProblem(error, wanted));
      setState("problem");
    },
    [release, wanted],
  );

  /** Ask for the camera and microphone (the browser shows its own prompt) and start the preview. */
  const open = useCallback(async () => {
    const mine = ++session.current;
    release();
    setRecorded(null);
    setProblem(null);
    setElapsedMs(0);
    const unavailable = recordingUnavailable({
      isSecureContext: window.isSecureContext,
      hasMediaDevices: typeof navigator.mediaDevices?.getUserMedia === "function",
      hasRecorder: typeof MediaRecorder !== "undefined",
    });
    if (unavailable) return fail({ name: unavailable });
    const supported = (type: string) => MediaRecorder.isTypeSupported(type);
    const audioType = pickType("audio", audioTypes, supported);
    const videoType = wanted === "video" ? pickType("video", videoTypes, supported) : null;
    if (!audioType || (wanted === "video" && !videoType)) return fail({ name: "Unsupported" });
    setState("asking");
    let media: MediaStream;
    try {
      media = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
        video: wanted === "video" ? { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: "user" } : false,
      });
    } catch (error) {
      if (mine === session.current) fail(error);
      return;
    }
    if (mine !== session.current) {
      for (const track of media.getTracks()) track.stop(); // the page moved on while the prompt was open
      return;
    }
    const current: Live = { stream: media, context: null, frame: 0, timer: 0, startedAt: 0, recorders: [], video: [], audio: [], videoType, audioType, pending: 0 };
    live.current = current;
    // A device unplugged, or permission taken away in the browser's settings, part-way through.
    for (const track of media.getTracks()) {
      track.onended = () => {
        if (live.current !== current) return;
        if (current.recorders.some((recorder) => recorder.state === "recording")) finish(current);
        else fail({ name: "NotReadableError" });
      };
    }
    meter(current);
    setStream(media);
    setState("ready");
  }, [audioTypes, videoTypes, wanted, release, fail]);

  /** The microphone's level, so the person can see they are being heard before and while they record. */
  function meter(current: Live) {
    try {
      const context = new AudioContext();
      const analyser = context.createAnalyser();
      analyser.fftSize = 512;
      context.createMediaStreamSource(new MediaStream(current.stream.getAudioTracks())).connect(analyser);
      current.context = context;
      const samples = new Uint8Array(analyser.fftSize);
      let last = 0;
      const tick = (now: number) => {
        if (live.current !== current) return;
        current.frame = requestAnimationFrame(tick);
        if (now - last < 80) return;
        last = now;
        analyser.getByteTimeDomainData(samples);
        let sum = 0;
        for (const sample of samples) sum += ((sample - 128) / 128) ** 2;
        const level = Math.min(1, Math.sqrt(sum / samples.length) * 4);
        setLevels((previous) => [...previous.slice(1), level]);
      };
      current.frame = requestAnimationFrame(tick);
    } catch {
      // No level meter in this browser: recording works without it.
    }
  }

  const start = useCallback(() => {
    const current = live.current;
    if (!current || current.recorders.length) return;
    try {
      const sound = new MediaRecorder(new MediaStream(current.stream.getAudioTracks()), { mimeType: current.audioType, audioBitsPerSecond: AUDIO_BITS });
      sound.ondataavailable = (event) => event.data.size && current.audio.push(event.data);
      current.recorders.push(sound);
      if (current.videoType) {
        const picture = new MediaRecorder(current.stream, { mimeType: current.videoType, videoBitsPerSecond: VIDEO_BITS, audioBitsPerSecond: AUDIO_BITS });
        picture.ondataavailable = (event) => event.data.size && current.video.push(event.data);
        current.recorders.push(picture);
      }
      current.pending = current.recorders.length;
      for (const recorder of current.recorders) {
        recorder.onstop = () => {
          current.pending -= 1;
          if (current.pending === 0) settle(current);
        };
        recorder.onerror = () => fail({ name: "NotReadableError" });
        recorder.start(1000);
      }
    } catch {
      return fail({ name: "Unsupported" });
    }
    current.startedAt = performance.now();
    setElapsedMs(0);
    current.timer = window.setInterval(() => {
      const elapsed = performance.now() - current.startedAt;
      setElapsedMs(elapsed);
      if (elapsed >= maxSeconds * 1000) finish(current);
    }, 200);
    setState("recording");
    // eslint-disable-next-line react-hooks/exhaustive-deps -- finish and settle read only refs and setters
  }, [fail, maxSeconds]);

  /** Stop recording: the recorders hand over what they have, then `settle` runs. */
  function finish(current: Live) {
    window.clearInterval(current.timer);
    for (const recorder of current.recorders) {
      if (recorder.state !== "inactive") recorder.stop();
    }
  }

  /** Every recorder has stopped: keep the result and let go of the camera and microphone. */
  function settle(current: Live) {
    if (live.current !== current) return;
    const durationMs = Math.round(performance.now() - current.startedAt);
    const audio = new Blob(current.audio, { type: current.audioType });
    const video = current.videoType ? new Blob(current.video, { type: current.videoType }) : null;
    release();
    setElapsedMs(durationMs);
    if (durationMs < MIN_MS || audio.size === 0 || (video !== null && video.size === 0)) {
      setProblem({ code: "failed", title: "That recording was too short to use", message: "Record again and take your time, or answer another way." });
      setState("problem");
      return;
    }
    setRecorded({ video, audio, durationMs });
    setState("recorded");
  }

  const stop = useCallback(() => {
    if (live.current) finish(live.current);
  }, []);

  /** Throw the recording away and let go of the devices. Nothing was sent anywhere. */
  const discard = useCallback(() => {
    session.current += 1;
    release();
    setRecorded(null);
    setProblem(null);
    setElapsedMs(0);
    setState("idle");
  }, [release]);

  return { state, problem, stream, elapsedMs, levels, recorded, open, start, stop, discard };
}
