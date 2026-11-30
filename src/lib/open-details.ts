import { useEffect, useRef } from "react";

/**
 * Lets other parts of the page (the chatbot's cards) open a project's or certificate's details window,
 * which the Projects and Certificates sections own.
 */
type Kind = "project" | "certificate";
const eventName = (kind: Kind) => `portfolio:open-${kind}`;

export function requestOpenDetails(kind: Kind, id: string) {
  window.dispatchEvent(new CustomEvent(eventName(kind), { detail: { id } }));
}

/** Calls `open` with the id whenever something asks for that kind of details window */
export function useOpenDetailsRequest(kind: Kind, open: (id: string) => void) {
  const latest = useRef(open);
  latest.current = open;
  useEffect(() => {
    const onRequest = (e: Event) => {
      const id = (e as CustomEvent<{ id?: string }>).detail?.id;
      if (id) latest.current(id);
    };
    window.addEventListener(eventName(kind), onRequest);
    return () => window.removeEventListener(eventName(kind), onRequest);
  }, [kind]);
}
