import { useEffect, useState } from "react";
import { useChatStore } from "@/components/chatbot/chat-store";

/** false while the tab is in the background, so looping work can pause */
export function usePageVisible() {
  const [visible, setVisible] = useState(() => typeof document === "undefined" || !document.hidden);

  useEffect(() => {
    const onChange = () => setVisible(!document.hidden);
    document.addEventListener("visibilitychange", onChange);
    return () => document.removeEventListener("visibilitychange", onChange);
  }, []);

  return visible;
}

/**
 * false while the tab is in the background or the chat is open, for the page's ambient animation (floating skill
 * icons, the tools orbit). Behind the chat window it gained nothing and made the browser redraw the window over it
 * every frame: chatting beside My Skills ran ~100fps on integrated graphics instead of ~140. It resumes on close.
 */
export function usePageInFocus() {
  const visible = usePageVisible();
  const chatOpen = useChatStore((s) => s.open);
  return visible && !chatOpen;
}
