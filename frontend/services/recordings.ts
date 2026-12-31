import { readRanges, type RangeAnswer } from "@/lib/recording";
import { ApiError, apiResponse } from "@/services/api";

// Reading a recording: the candidate's own (services/intake.ts, myRecordingPath) or, while the API allows it, an
// applicant's by the hiring team (services/evidence.ts, recordingPath). Always with the reader's own sign-in and
// range by range, so the API checks who is asking each time. There is no address that opens one.

/** One range, [start, start + length). Null when the recording ends before `start`. */
export async function recordingRange(
  path: string,
  start: number,
  length: number,
  signal?: AbortSignal,
  headers: Record<string, string> = {},
): Promise<RangeAnswer | null> {
  try {
    const response = await apiResponse(path, { headers: { ...headers, Range: `bytes=${start}-${start + length - 1}` }, signal });
    return { bytes: await response.blob(), contentRange: response.headers.get("Content-Range"), contentType: response.headers.get("Content-Type") };
  } catch (error) {
    if (error instanceof ApiError && error.status === 416) return null;
    throw error;
  }
}

/**
 * The whole recording as a Blob in this page's memory. Rejects with the API's refusal (403 recording_not_available...).
 * `headers`: a guest's application token (services/video-applications.ts), sent with every range.
 */
export function readRecording(
  path: string,
  {
    signal,
    onProgress,
    headers,
  }: { signal?: AbortSignal; onProgress?: (readBytes: number, totalBytes: number | null) => void; headers?: Record<string, string> } = {},
): Promise<Blob> {
  return readRanges({
    range: (start, length) => recordingRange(path, start, length, signal, headers),
    aborted: () => Boolean(signal?.aborted),
    onProgress,
  });
}

/** Why the API wouldn't open a recording, when it said (details.reason of recording_not_available). */
export function refusalReason(error: unknown): string | null {
  if (!(error instanceof ApiError) || error.code !== "recording_not_available") return null;
  const reason = (error.details as { reason?: unknown } | undefined)?.reason;
  return typeof reason === "string" ? reason : null;
}
