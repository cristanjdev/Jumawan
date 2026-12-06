import { Fragment, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { ArrowRight, ArrowUpRight, Award, Bot, BriefcaseBusiness, ChevronRight, CircleAlert, Code2, Cpu, FolderOpen, Github, MessageCircle, RotateCcw, SendHorizontal, ShieldCheck, X, Zap } from "lucide-react";
import { browserBot, type BrowserBundle } from "@/lib/chatbot/bot";
import type { Card, ChatEngine, Reply, ReplyLink } from "@/lib/chatbot/engine";
import { BrandLogo } from "@/components/ui/brand-logo";
import { MessengerChat, MessengerIcon } from "@/components/ui/messenger-chat";
import { requestOpenDetails } from "@/lib/open-details";
import { useSmoothScroll } from "@/hooks/use-smooth-scroll";
import { cn } from "@/lib/utils";
import { useChatStore, type ChatMessage } from "./chat-store";
import "./chatbot.css";

// ---- The models ----------------------------------------------------------------------------------------

let engine: Promise<ChatEngine> | null = null;
/** The browser model (about 100 KB), loaded once */
function browserEngine() {
  if (!engine) {
    engine = fetch("/chatbot/bot.json")
      .then((r) => {
        if (!r.ok) throw new Error(`bot.json: ${r.status}`);
        return r.json() as Promise<BrowserBundle>;
      })
      .then(browserBot);
    engine.catch(() => {
      engine = null;
    });
  }
  return engine;
}

/**
 * Set once the request can't get out for the rest of this visit. BotID's check (src/main.tsx) wraps fetch, and when
 * its script can't load (an ad blocker, a network blip) it rejects the first request with a script error Event and
 * then never settles the later ones, which our abort can't reach: the chat sat on typing dots forever. From then on
 * my trained model answers right here in the browser instead.
 */
let serverUnreachable = false;
const SERVER_TIMEOUT_MS = 15_000;

/** The server (Gemini, with my trained model as its backup): answers every question first */
async function askServer(question: string, context: Reply["context"], history: { role: "user" | "bot"; text: string }[]): Promise<(Reply & { source?: ChatMessage["source"] }) | null> {
  if (serverUnreachable) return null;
  const controller = new AbortController();
  let timer = 0;
  // A hard limit the request can't outlast, even when the fetch wrapper ignores the abort
  const hung = new Promise<"hung">((resolve) => {
    timer = window.setTimeout(() => {
      controller.abort();
      resolve("hung");
    }, SERVER_TIMEOUT_MS);
  });
  try {
    const res = await Promise.race([
      hung,
      fetch("/api/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ question, context, history }),
        signal: controller.signal,
      }),
    ]);
    if (res === "hung") {
      serverUnreachable = true;
      return null;
    }
    if (res.status === 429) {
      return { text: "Please wait a minute before sending another question.", intent: "rate_limited", confidence: 1, confident: true, context };
    }
    if (!res.ok) return null;
    const reply = (await res.json()) as Reply & { source?: ChatMessage["source"] };
    return typeof reply?.text === "string" ? reply : null;
  } catch (error) {
    // A real network error is an Error and worth retrying next time; anything else is the BotID script failing
    if (!(error instanceof Error)) serverUnreachable = true;
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const GITHUB_URL = "https://github.com/cristanjdev";

// ---- The panel -----------------------------------------------------------------------------------------

export default function ChatbotPanel({ open, docked }: { open: boolean; docked: boolean }) {
  const { messages, context, busy, revealingId, add, commitReply, clearRevealing, setBusy, setOpen, reset } = useChatStore();
  const [draft, setDraft] = useState("");
  const [messengerOpen, setMessengerOpen] = useState(false);
  const [showTyping, setShowTyping] = useState(false);
  const [viewport, setViewport] = useState<{ top: number; height: number }>();
  const [transcript, setTranscript] = useState<HTMLDivElement | null>(null);
  const prevTranscriptRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  // The chat window itself: the "How this chat works" window opens inside it
  const [panel, setPanel] = useState<HTMLDivElement | null>(null);
  const { scrollToSection } = useSmoothScroll();

  useEffect(() => {
    if (open) {
      void browserEngine();
    } else {
      setMessengerOpen(false);
      clearRevealing();
      setShowTyping(false);
    }
  }, [open, clearRevealing]);

  // Brief responsive delay so the user's message settles before the typing indicator appears
  useEffect(() => {
    if (!busy) {
      setShowTyping(false);
      return;
    }
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setShowTyping(true);
      return;
    }
    const timer = window.setTimeout(() => setShowTyping(true), 220);
    return () => window.clearTimeout(timer);
  }, [busy]);

  // Mobile keyboards can shrink or pan the visual viewport while leaving the layout viewport intact.
  useEffect(() => {
    const visible = window.visualViewport;
    if (!open || docked || !visible) return;
    const update = () => {
      setViewport(visible.scale === 1 ? { top: visible.offsetTop, height: visible.height } : undefined);
    };
    update();
    visible.addEventListener("resize", update);
    visible.addEventListener("scroll", update);
    return () => {
      visible.removeEventListener("resize", update);
      visible.removeEventListener("scroll", update);
      setViewport(undefined);
    };
  }, [open, docked]);

  // The transcript scrolls natively (the panel's data-lenis-prevent keeps the page's Lenis out). A Lenis of its own
  // moved it from the main thread every frame, and with a reply animating in or the page busy behind the chat, wheel
  // scrolling dropped to ~100fps on integrated graphics; native scrolling runs off the main thread (~120-140fps).
  useEffect(() => {
    if (!transcript) {
      prevTranscriptRef.current = null;
      return;
    }
    // Opening (or reopening) the chat: show the latest messages straight away, without a glide
    if (prevTranscriptRef.current !== transcript) {
      prevTranscriptRef.current = transcript;
      if (messages.length > 1) transcript.scrollTop = transcript.scrollHeight;
      return;
    }
    const scrollToY = (top: number, smooth: boolean) => {
      transcript.scrollTo({ top: Math.max(0, top), behavior: smooth ? "smooth" : "auto" });
    };
    if (messages.length <= 1) {
      scrollToY(0, false);
      return;
    }
    const latest = messages[messages.length - 1];
    const question = [...messages].reverse().find((m) => m.role === "user");
    const asked = latest.role === "bot" && question ? transcript.querySelector<HTMLElement>(`[data-message="${question.id}"]`) : null;
    const smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!asked) {
      // The question was just sent (or typing started): glide smoothly to the bottom
      scrollToY(transcript.scrollHeight, smooth);
      return;
    }
    // An answer arrived: smoothly align the question near the top so the reply reads cleanly from line 1
    const top = transcript.scrollTop + asked.getBoundingClientRect().top - transcript.getBoundingClientRect().top - 12;
    scrollToY(top, smooth);
  }, [transcript, messages, showTyping, viewport]);

  const ask = async (raw: string) => {
    const question = raw.trim().slice(0, 300);
    if (!question || useChatStore.getState().busy) return;
    if (docked) inputRef.current?.focus({ preventScroll: true });
    setDraft("");
    // The recent conversation (before this question), so follow-ups like "what about the second one?" work
    const history = useChatStore
      .getState()
      .messages.filter((m) => m.id !== 0)
      .slice(-8)
      .map((m) => ({ role: m.role, text: m.text }));
    add({ role: "user", text: question });
    setBusy(true);
    const started = Date.now();
    try {
      let reply: Reply | null = null;
      let source: ChatMessage["source"] = "server";
      const answered = await askServer(question, context, history);
      if (answered) {
        reply = answered;
        source = answered.source ?? "server";
      } else {
        // The server is unreachable: my trained model answers right here in the browser
        try {
          reply = (await browserEngine()).reply(question, context);
          source = "browser";
        } catch {
          reply = null;
        }
      }
      // Responsive typing pace so fast/local replies feel natural without adding lag to live responses
      const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      if (!reduceMotion) {
        const minBeat = 620 + Math.min(360, Math.floor((reply?.text.length ?? 0) * 0.65));
        await pause(Math.max(0, minBeat - (Date.now() - started)));
      }
      if (reply) {
        commitReply(
          { role: "bot", text: reply.text, cards: reply.cards, links: reply.links, suggestions: reply.suggestions, source },
          reply.context ?? {},
          !reduceMotion,
        );
      } else {
        commitReply(
          {
            role: "bot",
            text: "I can't answer right now. Please try again shortly, or send me a message through the contact form.",
            links: [{ label: "Contact form", href: "#contact" }],
          },
          undefined,
          !reduceMotion,
        );
      }
    } finally {
      setBusy(false);
    }
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    void ask(draft);
  };

  const openLink = (link: ReplyLink) => {
    if (link.href.startsWith("#")) {
      if (!docked) setOpen(false);
      scrollToSection(link.href);
    }
  };

  const openCard = (card: Card) => {
    setOpen(false);
    requestOpenDetails(card.type, card.id);
  };

  const last = messages[messages.length - 1];
  const isWelcome = messages.length === 1;
  const headerButton = cn(
    "grid shrink-0 place-items-center text-muted-foreground transition-colors enabled:hover:bg-[var(--modal-btn-bg)] enabled:hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary disabled:opacity-40",
    docked ? "size-8 rounded-lg" : "size-9 rounded-xl",
  );

  return (
    <Dialog.Portal>
      {!docked && <Dialog.Overlay className="chat-fade fixed inset-0 z-[59] bg-black/50 backdrop-blur-sm" />}
      <Dialog.Content
        ref={setPanel}
        data-lenis-prevent
        aria-modal={docked ? undefined : true}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          titleRef.current?.focus({ preventScroll: true });
        }}
        onInteractOutside={(event) => event.preventDefault()}
        style={docked ? undefined : viewport}
        className={cn(
          "portfolio-chat fixed flex min-h-0 flex-col overflow-hidden font-sans font-normal text-foreground outline-none",
          docked
            ? "chat-docked bottom-6 right-6 z-[60] rounded-2xl border border-[var(--modal-btn-border)]"
            : "chat-sheet inset-x-0 top-0 z-[60] h-[100dvh] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] pt-[env(safe-area-inset-top)]",
        )}
      >
        <div
          className={cn(
            "flex shrink-0 items-center border-b border-[var(--modal-btn-border)]",
            docked ? "gap-2.5 py-2.5 pl-4 pr-2.5" : "gap-2 py-3.5 pl-3.5 pr-2.5",
          )}
        >
          <AssistantMark
            className={cn("ring-2 ring-primary/25", docked ? "size-8" : "size-9")}
            size={docked ? 32 : 36}
          />
          <div className="flex min-w-0 flex-1 items-center gap-1">
            <Dialog.Title ref={titleRef} tabIndex={-1} className="chat-title truncate outline-none">
              Cristan Jade Jumawan
            </Dialog.Title>
            <AboutThisChat
              panel={panel}
              compact={docked}
              onOpenMessenger={() => setMessengerOpen(true)}
              onOpenContact={() => openLink({ label: "Contact form", href: "#contact" })}
            />
            <Dialog.Description className="sr-only">Ask me about my projects, skills and experience.</Dialog.Description>
          </div>
          <div className="-mr-0.5 flex items-center gap-0.5">
            <button
              type="button"
              onClick={() => {
                reset();
                setDraft("");
                titleRef.current?.focus({ preventScroll: true });
              }}
              disabled={busy || (messages.length === 1 && !draft)}
              aria-label="Reset conversation"
              title="Reset conversation"
              className={headerButton}
            >
              <RotateCcw className={docked ? "size-3.5" : "size-4"} aria-hidden="true" />
            </button>
            <Dialog.Close type="button" aria-label="Close chat" title="Close chat" className={headerButton}>
              <X className={docked ? "size-3.5" : "size-4"} aria-hidden="true" />
            </Dialog.Close>
          </div>
        </div>

        <div
          ref={setTranscript}
          role="region"
          aria-label="Chat messages and suggestions"
          tabIndex={0}
          className="chat-transcript min-h-0 flex-1 overflow-y-auto overscroll-contain focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary"
        >
          <div className={docked ? "p-4" : "p-5"}>
          {isWelcome && (
            <div className={cn("chat-welcome chat-enter", docked ? "pb-3.5 pt-0.5" : "pb-5 pt-1")}>
              <div className="flex items-center justify-between gap-3">
                <h3 className="chat-welcome-title">Hi, I'm Cristan.</h3>
                <span className="shrink-0 rounded-[4px] border border-foreground/15 bg-foreground/[0.04] px-2 py-[4px] text-[10px] font-semibold uppercase leading-none tracking-[0.14em] text-muted-foreground">
                  BETA
                </span>
              </div>
              <p className={cn("chat-body text-muted-foreground", docked ? "mt-1.5" : "mt-2")}>
                Ask me about my projects, skills, experience, or how to reach me.
              </p>
            </div>
          )}
          <div role="log" aria-label="Conversation" className={docked ? "space-y-3" : "space-y-4"}>
            {messages.filter((m) => m.id !== 0).map((m) => (
              <div key={m.id} data-message={m.id} className={m.role === "user" ? "chat-user-enter" : "chat-bot-enter"}>
                <Message
                  message={m}
                  compact={docked}
                  animate={m.id === revealingId}
                  onRevealComplete={() => clearRevealing(m.id)}
                  onLink={openLink}
                  onCard={openCard}
                />
              </div>
            ))}
          </div>
          {busy && showTyping && (
            <div role="status" className={cn("chat-bot-enter flex items-center gap-2", docked ? "mt-3" : "mt-4")}>
              <BrandLogo className={cn("shrink-0 opacity-90", docked ? "h-4" : "h-5")} alt="" />
              <span className="sr-only">Cristan is typing</span>
              <div
                aria-hidden="true"
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full bg-[var(--modal-btn-bg)]",
                  docked ? "px-3 py-2" : "px-3.5 py-2.5",
                )}
              >
                {[0, 1, 2].map((i) => (
                  <span
                    key={i}
                    className="chat-typing-dot size-1.5 rounded-full bg-muted-foreground/75"
                    style={{ animationDelay: `${i * 180}ms` }}
                  />
                ))}
              </div>
            </div>
          )}
          {!busy && revealingId === null && last?.role === "bot" && last.suggestions?.length ? (
            <div key={`suggestions-${last.id}`} className={cn("chat-enter", !isWelcome && (docked ? "mt-4" : "mt-5"))}>
              <p className={cn("chat-caption font-medium text-muted-foreground", docked ? "mb-2" : "mb-2.5")}>
                {isWelcome ? "Suggested questions" : "Related questions"}
              </p>
              <ul className={cn("grid", docked ? "gap-1.5" : "gap-2")}>
                {last.suggestions.map((s, i) => {
                  const Icon = isWelcome ? [FolderOpen, Code2, BriefcaseBusiness][i % 3] : MessageCircle;
                  return (
                    <li key={s} className="chat-chip-enter" style={{ animationDelay: `${i * 55}ms` }}>
                      <button
                        type="button"
                        onClick={() => void ask(s)}
                        className={cn(
                          "chat-suggestion group flex w-full items-center rounded-xl border border-[var(--modal-btn-border)] text-left transition-[border-color,background-color,transform] duration-200 hover:-translate-y-[1px] hover:border-primary/40 hover:bg-primary/[0.06] active:scale-[0.985] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary",
                          docked ? "min-h-10 gap-2.5 px-3 py-2" : "min-h-12 gap-3 px-4 py-3",
                        )}
                      >
                        <Icon
                          className={cn(
                            "shrink-0 text-primary transition-transform duration-200 group-hover:scale-110",
                            docked ? "size-3.5" : "size-4",
                          )}
                          aria-hidden="true"
                        />
                        <span className="min-w-0 flex-1">{s}</span>
                        <ChevronRight
                          className={cn(
                            "shrink-0 text-muted-foreground/60 transition-[color,transform] duration-200 group-hover:translate-x-0.5 group-hover:text-primary",
                            docked ? "size-3.5" : "size-4",
                          )}
                          aria-hidden="true"
                        />
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : null}
          </div>
        </div>

        <div
          className={cn(
            "chat-dock relative shrink-0",
            docked ? "px-3.5 pb-3.5 pt-1.5" : "px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-2",
          )}
        >
          <form onSubmit={onSubmit}>
            <div
              className={cn(
                "flex items-center border border-[var(--modal-btn-border)] bg-[var(--modal-btn-bg)] transition-[border-color,box-shadow] focus-within:border-primary/60 focus-within:ring-[3px] focus-within:ring-primary/15",
                docked ? "gap-1.5 rounded-xl py-1 pl-3 pr-1" : "gap-2 rounded-[14px] py-1.5 pl-3.5 pr-1.5",
              )}
            >
              <input
                ref={inputRef}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                maxLength={300}
                enterKeyHint="send"
                placeholder="Ask me a question…"
                aria-label="Your question"
                className={cn(
                  "chat-input min-w-0 flex-1 bg-transparent outline-none placeholder:text-muted-foreground",
                  docked ? "py-1" : "py-1.5",
                )}
              />
              <button
                type="submit"
                disabled={!draft.trim() || busy}
                aria-label="Send"
                title="Send"
                className={cn(
                  "grid shrink-0 place-items-center rounded-lg text-primary transition-[color,transform] duration-200 enabled:hover:scale-110 enabled:hover:text-primary/80 enabled:active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:text-muted-foreground/50",
                  docked ? "size-8" : "size-10",
                )}
              >
                <SendHorizontal className={docked ? "size-4" : "size-[1.125rem]"} strokeWidth={2.25} aria-hidden="true" />
              </button>
            </div>
          </form>

          {/* Direct channels: equal 2-column Messenger modal & GitHub profile */}
          <div className={cn("grid grid-cols-2", docked ? "mt-2 gap-2" : "mt-2.5 gap-2.5")}>
            <button
              type="button"
              onClick={() => setMessengerOpen(true)}
              aria-label="Chat with me on Messenger"
              className={cn(
                "inline-flex items-center justify-center gap-1.5 rounded-[10px] border border-[var(--modal-btn-border)] bg-[var(--modal-btn-bg)] px-3 font-medium text-muted-foreground transition-colors hover:border-primary/40 hover:bg-primary/10 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
                docked ? "py-1.5 text-xs" : "py-2 text-[13px]",
              )}
            >
              <span className="relative flex items-center">
                <MessengerIcon outline className={docked ? "size-3.5" : "size-4"} />
                <span
                  aria-hidden="true"
                  className="absolute -right-0.5 -top-0.5 size-1.5 rounded-full bg-sky-500 ring-[1.5px] ring-[var(--chat-bg)] dark:bg-cyan-400"
                />
              </span>
              <span>Messenger</span>
            </button>
            <a
              href={GITHUB_URL}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="View my GitHub profile (opens in a new tab)"
              className={cn(
                "inline-flex items-center justify-center gap-1.5 rounded-[10px] border border-[var(--modal-btn-border)] bg-[var(--modal-btn-bg)] px-3 font-medium text-muted-foreground transition-colors hover:border-primary/40 hover:bg-primary/10 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
                docked ? "py-1.5 text-xs" : "py-2 text-[13px]",
              )}
            >
              <Github className={docked ? "size-3.5" : "size-4"} aria-hidden="true" />
              <span>GitHub</span>
              <ArrowUpRight className={cn("opacity-60", docked ? "size-3" : "size-3.5")} aria-hidden="true" />
            </a>
          </div>
        </div>

        <MessengerChat open={messengerOpen} onOpenChange={setMessengerOpen} trigger={null} />
      </Dialog.Content>
    </Dialog.Portal>
  );
}

/** The "!" next to my name: a small window, centered inside the chat (which blurs behind it), explaining the chat in plain words */
function AboutThisChat({
  panel,
  compact,
  onOpenMessenger,
  onOpenContact,
}: {
  panel: HTMLElement | null;
  compact: boolean;
  onOpenMessenger: () => void;
  onOpenContact: () => void;
}) {
  const points = [
    { icon: Zap, title: "Quick", text: "Answers in seconds, in my own words." },
    { icon: Bot, title: "Automatic", text: "I'm not typing these replies live." },
    { icon: ShieldCheck, title: "Privacy", text: "Your questions aren't saved on my site—only processed to write each reply." },
  ];
  return (
    <Dialog.Root>
      <Dialog.Trigger
        type="button"
        aria-label="How this chat works"
        title="How this chat works"
        className="group grid size-7 shrink-0 place-items-center rounded-full text-muted-foreground transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary data-[state=open]:text-primary"
      >
        <CircleAlert
          className={cn(
            "transition-transform duration-200 [transition-timing-function:cubic-bezier(0.34,1.56,0.64,1)] group-hover:scale-125 group-active:scale-95 group-data-[state=open]:scale-110",
            compact ? "size-3.5" : "size-4",
          )}
          aria-hidden="true"
        />
      </Dialog.Trigger>
      <Dialog.Portal container={panel}>
        <Dialog.Overlay className="chat-fade absolute inset-0 z-20 bg-black/45 backdrop-blur-md" />
        <Dialog.Content
          // Focus the window itself, so "Got it" doesn't open with a focus ring
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            (event.currentTarget as HTMLElement).focus();
          }}
          tabIndex={-1}
          className={cn(
            "chat-about absolute inset-0 z-30 m-auto h-fit max-h-[calc(100%-1.5rem)] w-[calc(100%-1.5rem)] max-w-[26rem] overflow-y-auto rounded-[16px] border border-[var(--modal-btn-border)] text-left text-foreground outline-none",
            compact ? "p-4" : "p-4 sm:p-5",
          )}
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2.5">
              <AssistantMark className={cn("ring-2 ring-primary/20", compact ? "size-8" : "size-9")} size={compact ? 32 : 36} />
              <div className="min-w-0">
                <Dialog.Title className="whitespace-nowrap text-[0.9375rem] font-semibold leading-snug tracking-tight">
                  How this chat works
                </Dialog.Title>
                <Dialog.Description className="mt-0.5 text-[12px] leading-snug text-muted-foreground">
                  A quick way to explore my work, any time.
                </Dialog.Description>
              </div>
            </div>
            <span className="mt-0.5 shrink-0 rounded-[4px] border border-foreground/15 bg-foreground/[0.04] px-1.5 py-[3px] text-[9.5px] font-semibold uppercase leading-none tracking-[0.12em] text-muted-foreground">
              BETA
            </span>
          </div>

          <ul className={cn("mt-3.5", compact ? "space-y-2" : "space-y-2.5")}>
            {points.map(({ icon: Icon, title, text }) => (
              <li key={title} className="flex items-baseline gap-2 text-[12.5px] leading-relaxed">
                <Icon className="size-3.5 shrink-0 translate-y-[2px] text-primary" aria-hidden="true" />
                <span className="w-[4.25rem] shrink-0 font-semibold text-foreground">{title}</span>
                <span className="min-w-0 flex-1 text-muted-foreground">{text}</span>
              </li>
            ))}
          </ul>

          {/* For technical visitors: what's actually running */}
          <div className="mt-3.5 rounded-xl border border-[var(--modal-btn-border)] bg-[var(--modal-btn-bg)] px-3.5 py-2.5">
            <p className="flex items-center gap-2 text-[12.5px] font-semibold text-foreground">
              <Cpu className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
              How it's built
            </p>
            <p className="mt-1 text-[12px] leading-relaxed text-muted-foreground">
              Replies are generated automatically using only what's on this site, backed by a lightweight custom model
              for reliability. Everything stays up to date whenever I update the site.
            </p>
          </div>

          <div
            className={cn(
              "mt-3.5 flex gap-2.5",
              compact ? "items-center justify-between" : "flex-col sm:flex-row sm:items-center sm:justify-between",
            )}
          >
            <p className="text-[12px] leading-relaxed text-muted-foreground">
              Need me directly?{" "}
              <Dialog.Close asChild>
                <button
                  type="button"
                  onClick={onOpenMessenger}
                  className="rounded-sm font-medium text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  Messenger
                </button>
              </Dialog.Close>{" "}
              or{" "}
              <span className="whitespace-nowrap">
                <Dialog.Close asChild>
                  <button
                    type="button"
                    onClick={onOpenContact}
                    className="rounded-sm font-medium text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  >
                    contact form
                  </button>
                </Dialog.Close>
                .
              </span>
            </p>
            <Dialog.Close
              type="button"
              className={cn(
                "inline-flex shrink-0 items-center justify-center rounded-[10px] border border-[var(--modal-btn-border)] bg-[var(--modal-btn-bg)] px-3.5 text-[12.5px] font-semibold text-foreground transition-colors hover:border-primary/40 hover:bg-primary/10 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
                compact ? "h-8 w-auto" : "h-10 w-full sm:h-9 sm:w-auto",
              )}
            >
              Got it
            </Dialog.Close>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** My profile picture (the same saved copy the Messenger modal uses), shown next to my replies */
function AssistantMark({ className, size }: { className: string; size: number }) {
  return (
    <img
      src="/messenger-avatar.jpg"
      alt=""
      width={size}
      height={size}
      decoding="async"
      className={cn("shrink-0 rounded-full bg-[var(--modal-btn-bg)] object-cover", className)}
    />
  );
}

// ---- One message ---------------------------------------------------------------------------------------

function Message({
  message,
  compact = false,
  animate = false,
  onRevealComplete,
  onLink,
  onCard,
}: {
  message: ChatMessage;
  compact?: boolean;
  animate?: boolean;
  onRevealComplete?: () => void;
  onLink: (l: ReplyLink) => void;
  onCard: (c: Card) => void;
}) {
  const [shownText, setShownText] = useState(animate ? "" : message.text);
  const [revealDone, setRevealDone] = useState(!animate);
  const doneRef = useRef(onRevealComplete);
  doneRef.current = onRevealComplete;

  useEffect(() => {
    if (!animate || message.role !== "bot") {
      setShownText(message.text);
      setRevealDone(true);
      return;
    }

    setRevealDone(false);

    // Keep **bold** spans intact while streaming words smoothly at 60fps
    const tokens = message.text.match(/\*\*[^*]+\*\*|\S+\s*|\s+/g) ?? [message.text];
    if (tokens.length <= 2) {
      setShownText(message.text);
      setRevealDone(true);
      doneRef.current?.();
      return;
    }

    const totalMs = Math.min(680, Math.max(220, tokens.length * 16));
    const start = performance.now();
    let rafId = 0;

    const tick = (now: number) => {
      const progress = Math.min(1, (now - start) / totalMs);
      // Smooth ease-out curve so opening words appear right away and settle naturally
      const eased = 1 - Math.pow(1 - progress, 1.35);
      const count = Math.max(1, Math.round(eased * tokens.length));
      setShownText(tokens.slice(0, count).join(""));

      if (progress < 1) {
        rafId = requestAnimationFrame(tick);
      } else {
        setShownText(message.text);
        setRevealDone(true);
        doneRef.current?.();
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [animate, message.id, message.role, message.text]);

  if (message.role === "user") {
    return (
      <div
        className={cn(
          "chat-body ml-auto w-fit max-w-[85%] whitespace-pre-wrap break-words rounded-2xl rounded-br-sm bg-primary/15 text-foreground",
          compact ? "px-3.5 py-2.5" : "px-4 py-3",
        )}
      >
        <span className="sr-only">You said </span>
        {message.text}
      </div>
    );
  }
  return (
    <div className="chat-body flex items-start gap-2.5">
      <div className={cn("w-full min-w-0", compact ? "space-y-2" : "space-y-3")}>
        <span aria-hidden="true" className="chat-caption flex items-center gap-1.5 font-medium text-muted-foreground">
          {/* Raised 2 px: the dot on the "j" sits above the letters, so the mark looks low when its box is centered */}
          <BrandLogo className={cn("-translate-y-0.5 opacity-90", compact ? "h-4" : "h-5")} alt="" />
          Cristan Jade Jumawan
        </span>
        <div
          className={cn(
            "break-words rounded-2xl rounded-tl-sm bg-[var(--modal-btn-bg)]",
            compact ? "px-3.5 py-2.5" : "px-4 py-3",
          )}
        >
          <span className="sr-only">Cristan replied </span>
          <RichText text={shownText} />
        </div>

        {revealDone && message.cards?.length ? (
          message.cards.length === 1 ? (
            (() => {
              const card = message.cards[0];
              return (
                <button
                  key={`${card.type}:${card.id}`}
                  type="button"
                  onClick={() => onCard(card)}
                  aria-label={`View ${card.title}`}
                  className="chat-chip-enter group flex w-full items-stretch overflow-hidden rounded-xl border border-[var(--modal-btn-border)] bg-[var(--modal-btn-bg)] text-left transition-[border-color,transform,box-shadow] duration-200 hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-[0_6px_18px_-8px_rgba(15,23,42,0.22)] active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  <span className="relative aspect-[16/10] w-28 shrink-0 overflow-hidden border-r border-[var(--modal-btn-border)] bg-foreground/[0.04]">
                    {card.image ? (
                      <img
                        src={card.image}
                        alt=""
                        loading="lazy"
                        className="h-full w-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.04]"
                      />
                    ) : (
                      <span className="grid h-full w-full place-items-center text-muted-foreground">
                        {card.type === "project" ? <FolderOpen className="size-5" /> : <Award className="size-5" />}
                      </span>
                    )}
                  </span>
                  <span className="flex min-w-0 flex-1 items-center justify-between gap-2 px-3 py-2.5">
                    <span className="min-w-0">
                      <span className="line-clamp-2 break-words text-[13.5px] font-semibold leading-snug text-foreground transition-colors group-hover:text-primary">
                        {card.title}
                      </span>
                      <span className="mt-0.5 block truncate text-[12px] leading-snug text-muted-foreground">
                        {card.subtitle}
                      </span>
                    </span>
                    <ArrowUpRight
                      className="size-4 shrink-0 text-muted-foreground/60 transition-[color,transform] duration-200 group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-primary"
                      aria-hidden="true"
                    />
                  </span>
                </button>
              );
            })()
          ) : (
            <div className={cn("grid grid-cols-2", compact ? "gap-2" : "gap-2.5")}>
              {message.cards.map((card, i) => (
                <button
                  key={`${card.type}:${card.id}`}
                  type="button"
                  onClick={() => onCard(card)}
                  aria-label={`View ${card.title}`}
                  style={{ animationDelay: `${i * 55}ms` }}
                  className="chat-chip-enter group flex flex-col overflow-hidden rounded-xl border border-[var(--modal-btn-border)] bg-[var(--modal-btn-bg)] text-left transition-[border-color,transform,box-shadow] duration-200 hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-[0_6px_18px_-8px_rgba(15,23,42,0.22)] active:scale-[0.985] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  <span className="relative aspect-[16/10] w-full overflow-hidden border-b border-[var(--modal-btn-border)] bg-foreground/[0.04]">
                    {card.image ? (
                      <img
                        src={card.image}
                        alt=""
                        loading="lazy"
                        className="h-full w-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.04]"
                      />
                    ) : (
                      <span className="grid h-full w-full place-items-center text-muted-foreground">
                        {card.type === "project" ? <FolderOpen className="size-5" /> : <Award className="size-5" />}
                      </span>
                    )}
                  </span>
                  <span className={cn("w-full", compact ? "px-2.5 py-2" : "px-3 py-2.5")}>
                    <span className="flex items-start justify-between gap-1.5">
                      <span
                        className={cn(
                          "line-clamp-2 min-w-0 flex-1 break-words font-semibold leading-snug text-foreground transition-colors group-hover:text-primary",
                          compact ? "text-[13px]" : "text-[13.5px]",
                        )}
                      >
                        {card.title}
                      </span>
                      <ArrowUpRight
                        className="size-3.5 shrink-0 translate-y-[2px] text-muted-foreground/60 transition-[color,transform] duration-200 group-hover:-translate-y-[0.5px] group-hover:translate-x-[1.5px] group-hover:text-primary"
                        aria-hidden="true"
                      />
                    </span>
                    <span className="mt-0.5 block truncate text-[11.5px] leading-snug text-muted-foreground">
                      {card.subtitle}
                    </span>
                  </span>
                </button>
              ))}
            </div>
          )
        ) : null}

        {revealDone && message.links?.length ? (
          <div className="chat-chip-enter flex flex-wrap gap-x-5 gap-y-1">
            {message.links.map((link) =>
              link.href.startsWith("#") ? (
                <button
                  key={link.href + link.label}
                  type="button"
                  onClick={() => onLink(link)}
                  className="chat-caption group inline-flex min-h-8 items-center gap-1 rounded-md py-1 font-medium text-primary transition-colors hover:text-primary/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  {link.label}
                  <ArrowRight className="size-3.5 transition-transform duration-200 group-hover:translate-x-0.5" aria-hidden="true" />
                </button>
              ) : (
                <a
                  key={link.href + link.label}
                  href={link.href}
                  target={link.href.startsWith("mailto:") ? undefined : "_blank"}
                  rel="noopener noreferrer"
                  className="chat-caption group inline-flex min-h-8 items-center gap-1 rounded-md py-1 font-medium text-primary transition-colors hover:text-primary/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  {link.label}
                  <ArrowUpRight className="size-3.5 transition-transform duration-200 group-hover:-translate-y-0.5 group-hover:translate-x-0.5" aria-hidden="true" />
                  {link.href.startsWith("mailto:") ? null : <span className="sr-only"> (opens in a new tab)</span>}
                </a>
              ),
            )}
          </div>
        ) : null}
      </div>
    </div>
  );
}

/** **bold**, line breaks and "• " bullets: the only formatting the replies use */
function RichText({ text }: { text: string }) {
  const bold = (line: string): ReactNode[] =>
    line.split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
      part.startsWith("**") && part.endsWith("**") ? <strong key={i} className="font-semibold">{part.slice(2, -2)}</strong> : <Fragment key={i}>{part}</Fragment>,
    );
  return (
    <>
      {text.split("\n\n").map((para, p) => (
        <p key={p} className={cn(p > 0 && "mt-2")}>
          {para.split("\n").map((line, i) => {
            const bullet = line.startsWith("• ");
            const sub = line.startsWith("  ");
            return (
              <span key={i} className={cn("block", bullet && "mt-1 pl-3 -indent-3", sub && "pl-3 text-muted-foreground")}>
                {bold(sub ? line.trim() : line)}
              </span>
            );
          })}
        </p>
      ))}
    </>
  );
}
