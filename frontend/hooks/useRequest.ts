"use client";

import { useCallback, useRef, useState } from "react";

import { errorMessage } from "@/services/api";

export type Request<T, A extends unknown[]> = {
  data: T | undefined;
  error: string | undefined;
  loading: boolean;
  /** Run the request; only the latest run's result is kept. Resolves to the data, or undefined on failure. */
  run: (...args: A) => Promise<T | undefined>;
  reset: () => void;
};

/** A request made on demand (a button, a tab opened), with its loading and error state. */
export function useRequest<T, A extends unknown[]>(request: (...args: A) => Promise<T>): Request<T, A> {
  const [state, setState] = useState<{ data?: T; error?: string; loading: boolean }>({ loading: false });
  const latest = useRef(0);
  const run = useCallback(
    async (...args: A) => {
      const id = ++latest.current;
      setState((current) => ({ data: current.data, loading: true }));
      try {
        const data = await request(...args);
        if (id === latest.current) setState({ data, loading: false });
        return data;
      } catch (error) {
        if (id === latest.current) setState({ error: errorMessage(error), loading: false });
        return undefined;
      }
    },
    [request],
  );
  const reset = useCallback(() => {
    latest.current++;
    setState({ loading: false });
  }, []);
  return { data: state.data, error: state.error, loading: state.loading, run, reset };
}
