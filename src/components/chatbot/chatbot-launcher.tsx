import { lazy, Suspense, useEffect, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { MessageCircle } from "lucide-react";
import { useChatStore } from "./chat-store";

// The panel, its models and their data load only when someone opens the chat
const loadPanel = () => import("./chatbot-panel");
const ChatbotPanel = lazy(loadPanel);
// A floating panel needs enough room for both the conversation and the page behind it.
// The floating window wherever it fits beside the page (tablets and up, including laptops at 125-150% display
// scaling, whose browsers are only 600-700px tall); phones and very short windows get the full-screen sheet
const dockedQuery = "(min-width: 768px) and (min-height: 480px)";

export function ChatbotLauncher() {
  const open = useChatStore((s) => s.open);
  const setOpen = useChatStore((s) => s.setOpen);
  const [hasOpened, setHasOpened] = useState(false);
  const [docked, setDocked] = useState(() => window.matchMedia(dockedQuery).matches);
  const label = "Chat with Cristan";

  useEffect(() => {
    const query = window.matchMedia(dockedQuery);
    const sync = () => setDocked(query.matches);
    sync();
    query.addEventListener("change", sync);
    return () => query.removeEventListener("change", sync);
  }, []);

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(nextOpen) => {
        if (nextOpen) setHasOpened(true);
        setOpen(nextOpen);
      }}
      modal={!docked}
    >
      <Dialog.Trigger
        type="button"
        onPointerEnter={() => void loadPanel()}
        onFocus={() => void loadPanel()}
        aria-label={label}
        title={label}
        style={open ? { display: "none" } : undefined}
        className="group fixed bottom-[calc(5rem+env(safe-area-inset-bottom))] right-4 z-40 size-12 rounded-full shadow-[0_6px_20px_rgba(0,0,0,0.35)] transition-transform hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background md:bottom-6 md:right-6 motion-safe:animate-in motion-safe:fade-in motion-safe:zoom-in-75 motion-safe:duration-300"
      >
        {/* My photo (the same one the chat uses), with a small chat badge so it reads as "message me" */}
        <img
          src="/messenger-avatar.jpg"
          alt=""
          width={48}
          height={48}
          decoding="async"
          className="size-12 rounded-full object-cover ring-2 ring-primary/40 transition-[box-shadow] group-hover:ring-primary/70"
        />
        <span className="absolute -bottom-0.5 -right-0.5 grid size-5 place-items-center rounded-full bg-primary text-primary-foreground ring-2 ring-background">
          <MessageCircle className="size-3" strokeWidth={2.5} aria-hidden="true" />
        </span>
      </Dialog.Trigger>

      {hasOpened && (
        <Suspense fallback={null}>
          <ChatbotPanel open={open} docked={docked} />
        </Suspense>
      )}
    </Dialog.Root>
  );
}
