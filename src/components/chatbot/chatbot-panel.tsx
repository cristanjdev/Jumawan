import { Fragment, useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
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

/** The server (Gemini, with my trained model as its backup): answers every question first */
async function askServer(question: string, context: Reply["context"], history: { role: "user" | "bot"; text: string }[]): Promise<(Reply & { source?: ChatMessage["source"] }) | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    const res = await fetch("/api/chat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ question, context, history }),
      signal: controller.signal,
    });
    if (res.status === 429) {
      return { text: "Please wait a minute before sending another question.", intent: "rate_limited", confidence: 1, confident: true, context };
    }
    if (!res.ok) return null;
    const reply = (await res.json()) as Reply & { source?: ChatMessage["source"] };
    return typeof reply?.text === "string" ? reply : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const GITHUB_URL = "https://github.com/cristanjdev";

// ---- The panel -----------------------------------------------------------------------------------------

export default function ChatbotPanel({ open, docked }: { open: boolean; docked: boolean }) {
  const { messages, context, busy, add, setContext, setBusy, setOpen, reset } = useChatStore();
  const [draft, setDraft] = useState("");
  const [messengerOpen, setMessengerOpen] = useState(false);
  const [viewport, setViewport] = useState<{ top: number; height: number }>();
  const listRef = useRef<HTMLDivElement | null>(null);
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
    }
  }, [open]);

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

  const attachTranscript = useCallback((list: HTMLDivElement | null) => {
    listRef.current = list;
    if (list && useChatStore.getState().messages.length > 1) list.scrollTop = list.scrollHeight;
  }, []);

  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    if (messages.length <= 1) {
      list.scrollTop = 0;
      return;
    }
    const latest = messages[messages.length - 1];
    const question = [...messages].reverse().find((m) => m.role === "user");
    const asked = latest.role === "bot" && question ? list.querySelector<HTMLElement>(`[data-message="${question.id}"]`) : null;
    if (!asked) {
      // The question was just sent: follow it and the typing dots at the bottom
      list.scrollTop = list.scrollHeight;
      return;
    }
    // An answer arrived: bring the question to the top, so the answer reads from its first line
    const top = list.scrollTop + asked.getBoundingClientRect().top - list.getBoundingClientRect().top - 12;
    const smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    list.scrollTo({ top, behavior: smooth ? "smooth" : "auto" });
  }, [messages, busy, viewport]);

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
      // A short beat, so an instant answer doesn't feel abrupt
      await pause(Math.max(0, 350 - (Date.now() - started)));
      if (reply) {
        add({ role: "bot", text: reply.text, cards: reply.cards, links: reply.links, suggestions: reply.suggestions, source });
        setContext(reply.context ?? {});
      } else {
        add({ role: "bot", text: "I can't answer right now. Please try again shortly, or send me a message through the contact form.", links: [{ label: "Contact form", href: "#contact" }] });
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
  const headerButton = "grid size-9 shrink-0 place-items-center rounded-xl text-muted-foreground transition-colors enabled:hover:bg-[var(--modal-btn-bg)] enabled:hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary disabled:opacity-40 sm:size-11";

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
        <div className="flex shrink-0 items-center gap-2 border-b border-[var(--modal-btn-border)] py-3.5 pl-3.5 pr-2.5 sm:gap-3 sm:px-5 sm:py-4">
          <AssistantMark className="size-9 ring-2 ring-primary/25 sm:size-10" size={40} />
          <div className="flex min-w-0 flex-1 items-center gap-1 sm:gap-1.5">
            <Dialog.Title ref={titleRef} tabIndex={-1} className="chat-title truncate outline-none">
              Cristan Jade Jumawan
            </Dialog.Title>
            <AboutThisChat
              panel={panel}
              onOpenMessenger={() => setMessengerOpen(true)}
              onOpenContact={() => openLink({ label: "Contact form", href: "#contact" })}
            />
            <Dialog.Description className="sr-only">Ask me about my projects, skills and experience.</Dialog.Description>
          </div>
          <div className="-mr-1 flex items-center">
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
              <RotateCcw className="size-4" aria-hidden="true" />
            </button>
            <Dialog.Close type="button" aria-label="Close chat" title="Close chat" className={headerButton}>
              <X className="size-4" aria-hidden="true" />
            </Dialog.Close>
          </div>
        </div>

        <div ref={attachTranscript} role="region" aria-label="Chat messages and suggestions" tabIndex={0} className="chat-transcript min-h-0 flex-1 overflow-y-auto overscroll-contain p-5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary">
          {isWelcome && (
            <div className="chat-welcome chat-enter pb-5 pt-1">
              <div className="flex items-center justify-between gap-3">
                <h3 className="chat-welcome-title">Hi, I'm Cristan.</h3>
                <span className="shrink-0 rounded-[4px] border border-foreground/15 bg-foreground/[0.04] px-2 py-[4px] text-[10px] font-semibold uppercase leading-none tracking-[0.14em] text-muted-foreground">
                  BETA
                </span>
              </div>
              <p className="chat-body mt-2 text-muted-foreground">Ask me about my projects, skills, experience, or how to reach me.</p>
            </div>
          )}
          <div role="log" aria-label="Conversation" className="space-y-3">
            {messages.filter((m) => m.id !== 0).map((m) => (
              <div key={m.id} data-message={m.id} className="chat-enter">
                <Message message={m} onLink={openLink} onCard={openCard} />
              </div>
            ))}
          </div>
          {busy && (
            <div role="status" className="chat-enter mt-3 flex w-fit gap-2">
              <AssistantMark className="size-6" size={24} />
              <span className="sr-only">Cristan is typing</span>
              <div aria-hidden="true" className="flex items-center gap-1 rounded-lg bg-[var(--modal-btn-bg)] px-3 py-2">
                {[0, 1, 2].map((i) => (
                  <span key={i} className="size-1 rounded-full bg-muted-foreground motion-safe:animate-bounce" style={{ animationDelay: `${i * 0.15}s` }} />
                ))}
              </div>
            </div>
          )}
          {!busy && last?.role === "bot" && last.suggestions?.length ? (
            <div className={cn("chat-enter", !isWelcome && "mt-5")}>
              <p className="chat-caption mb-3 font-medium text-muted-foreground">{isWelcome ? "Suggested questions" : "Related questions"}</p>
              <ul className="grid gap-2">
                {last.suggestions.map((s, i) => {
                  const Icon = isWelcome ? [FolderOpen, Code2, BriefcaseBusiness][i % 3] : MessageCircle;
                  return (
                    <li key={s}>
                      <button
                        type="button"
                        onClick={() => void ask(s)}
                        className="chat-suggestion flex min-h-12 w-full items-center gap-3 rounded-xl border border-[var(--modal-btn-border)] px-4 py-3 text-left transition-colors hover:border-primary/40 hover:bg-primary/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary"
                      >
                        <Icon className="size-4 shrink-0 text-primary" aria-hidden="true" />
                        <span>{s}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : null}
        </div>

        <div
          className={cn(
            "chat-dock relative shrink-0 px-4 pt-2 sm:px-5",
            docked ? "pb-4" : "pb-[calc(1rem+env(safe-area-inset-bottom))]",
          )}
        >
          <form onSubmit={onSubmit}>
            <div className="flex items-center gap-2 rounded-[14px] border border-[var(--modal-btn-border)] bg-[var(--modal-btn-bg)] py-1.5 pl-3.5 pr-1.5 transition-[border-color,box-shadow] focus-within:border-primary/60 focus-within:ring-[3px] focus-within:ring-primary/15">
              <input
                ref={inputRef}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                maxLength={300}
                enterKeyHint="send"
                placeholder="Ask me a question…"
                aria-label="Your question"
                className="chat-input min-w-0 flex-1 bg-transparent py-1.5 outline-none placeholder:text-muted-foreground"
              />
              <button
                type="submit"
                disabled={!draft.trim() || busy}
                aria-label="Send"
                title="Send"
                className="grid size-10 shrink-0 place-items-center rounded-lg text-primary transition-colors enabled:hover:text-primary/75 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:text-muted-foreground/50"
              >
                <SendHorizontal className="size-[1.125rem]" strokeWidth={2.25} aria-hidden="true" />
              </button>
            </div>
          </form>

          {/* Direct channels: equal 2-column Messenger modal & GitHub profile */}
          <div className="mt-2.5 grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => setMessengerOpen(true)}
              aria-label="Chat with me on Messenger"
              className="inline-flex items-center justify-center gap-2 rounded-[10px] border border-[var(--modal-btn-border)] bg-[var(--modal-btn-bg)] px-3 py-2 text-[13px] font-medium text-muted-foreground transition-colors hover:border-primary/40 hover:bg-primary/10 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <span className="relative flex items-center">
                <MessengerIcon outline className="size-4" />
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
              className="inline-flex items-center justify-center gap-2 rounded-[10px] border border-[var(--modal-btn-border)] bg-[var(--modal-btn-bg)] px-3 py-2 text-[13px] font-medium text-muted-foreground transition-colors hover:border-primary/40 hover:bg-primary/10 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <Github className="size-4" aria-hidden="true" />
              <span>GitHub</span>
              <ArrowUpRight className="size-3.5 opacity-60" aria-hidden="true" />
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
  onOpenMessenger,
  onOpenContact,
}: {
  panel: HTMLElement | null;
  onOpenMessenger: () => void;
  onOpenContact: () => void;
}) {
  const points = [
    { icon: Zap, title: "Quick", text: "Answers in seconds, in my own words." },
    { icon: Bot, title: "Automatic", text: "I'm not typing these replies live." },
    { icon: ShieldCheck, title: "Privacy", text: "My site doesn't save your questions. Google's Gemini reads them to write the reply." },
  ];
  return (
    <Dialog.Root>
      <Dialog.Trigger
        type="button"
        aria-label="How this chat works"
        title="How this chat works"
        className="grid size-7 shrink-0 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-[var(--modal-btn-bg)] hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary data-[state=open]:text-primary"
      >
        <CircleAlert className="size-4" aria-hidden="true" />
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
          className="chat-about absolute inset-0 z-30 m-auto h-fit max-h-[calc(100%-2rem)] w-[calc(100%-1.5rem)] max-w-[29rem] overflow-y-auto rounded-[18px] border border-[var(--modal-btn-border)] p-4 text-left text-foreground outline-none sm:w-[calc(100%-2rem)] sm:p-6"
        >
          <div className="flex items-start justify-between gap-2 sm:gap-3">
            <div className="flex min-w-0 items-start gap-2.5 sm:items-center sm:gap-3">
              <AssistantMark className="mt-0.5 size-9 ring-2 ring-primary/20 sm:mt-0" size={36} />
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 sm:gap-2">
                  <Dialog.Title className="whitespace-nowrap text-[0.95rem] font-semibold leading-snug tracking-tight sm:text-[1.0625rem]">
                    How this chat works
                  </Dialog.Title>
                  <span className="shrink-0 rounded-[4px] border border-foreground/15 bg-foreground/[0.04] px-1.5 py-[3px] text-[9.5px] font-semibold uppercase leading-none tracking-[0.12em] text-muted-foreground sm:px-2 sm:py-[4px] sm:text-[10px] sm:tracking-[0.14em]">
                    BETA
                  </span>
                </div>
                <Dialog.Description className="mt-1 text-[12.5px] leading-snug text-muted-foreground sm:mt-0.5 sm:text-[13px]">
                  A quick way to explore my work, any time.
                </Dialog.Description>
              </div>
            </div>
            <Dialog.Close
              type="button"
              aria-label="Close"
              title="Close"
              className="-mr-1 -mt-0.5 grid size-7 shrink-0 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-[var(--modal-btn-bg)] hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary sm:-mt-1 sm:size-8"
            >
              <X className="size-4" aria-hidden="true" />
            </Dialog.Close>
          </div>

          <ul className="mt-4 space-y-2.5 sm:mt-5 sm:space-y-3">
            {points.map(({ icon: Icon, title, text }) => (
              <li key={title} className="flex items-baseline gap-2 text-[13px] leading-relaxed sm:gap-2.5 sm:text-[13.5px]">
                <Icon className="size-3.5 shrink-0 translate-y-[2px] text-primary sm:size-4 sm:translate-y-[2.5px]" aria-hidden="true" />
                <span className="w-[4.5rem] shrink-0 font-semibold text-foreground sm:w-20">{title}</span>
                <span className="min-w-0 flex-1 text-muted-foreground">{text}</span>
              </li>
            ))}
          </ul>

          {/* For technical visitors: what's actually running */}
          <div className="mt-4 rounded-xl border border-[var(--modal-btn-border)] bg-[var(--modal-btn-bg)] px-3.5 py-3 sm:mt-5 sm:px-4 sm:py-3.5">
            <p className="flex items-center gap-2 text-[13px] font-semibold text-foreground">
              <Cpu className="size-4 shrink-0 text-primary" aria-hidden="true" />
              How it's built
            </p>
            <p className="mt-1.5 text-[12.5px] leading-relaxed text-muted-foreground sm:text-[13px]">
              Replies are written by Google's Gemini AI, using only what's on this site. If it's busy, a small model I
              built and trained myself answers instead. Both stay up to date whenever I update the site.
            </p>
          </div>

          <div className="mt-4 flex flex-col gap-3 sm:mt-5 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-[12.5px] leading-relaxed text-muted-foreground sm:text-[13px]">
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
              className="inline-flex h-10 w-full shrink-0 items-center justify-center rounded-[10px] border border-[var(--modal-btn-border)] bg-[var(--modal-btn-bg)] px-4 text-[13px] font-semibold text-foreground transition-colors hover:border-primary/40 hover:bg-primary/10 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary sm:h-9 sm:w-auto"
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

function Message({ message, onLink, onCard }: { message: ChatMessage; onLink: (l: ReplyLink) => void; onCard: (c: Card) => void }) {
  if (message.role === "user") {
    return (
      <div className="chat-body ml-auto w-fit max-w-[85%] whitespace-pre-wrap break-words rounded-2xl rounded-br-sm bg-primary/15 px-4 py-3 text-foreground">
        <span className="sr-only">You said </span>
        {message.text}
      </div>
    );
  }
  return (
    <div className="chat-body flex items-start gap-2.5">
      <div className="w-full min-w-0 space-y-3">
        <span aria-hidden="true" className="chat-caption flex items-center gap-2 font-medium text-muted-foreground">
          {/* Raised 2 px: the dot on the "j" sits above the letters, so the mark looks low when its box is centered */}
          <BrandLogo className="h-5 -translate-y-0.5 opacity-90" alt="" />
          Cristan Jade Jumawan
        </span>
        <div className="break-words rounded-2xl rounded-tl-sm bg-[var(--modal-btn-bg)] px-4 py-3">
          <span className="sr-only">Cristan replied </span>
          <RichText text={message.text} />
        </div>

        {message.cards?.length ? (
          <div className="grid gap-1.5">
            {message.cards.map((card) => (
              <button
                key={`${card.type}:${card.id}`}
                type="button"
                onClick={() => onCard(card)}
                aria-label={`View ${card.title}`}
                className="group flex items-center gap-3 rounded-xl border border-[var(--modal-btn-border)] p-2 pr-3 text-left transition-colors hover:border-primary/40 hover:bg-[var(--modal-btn-bg)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                {card.image ? (
                  <img src={card.image} alt="" loading="lazy" className="size-10 shrink-0 rounded-[6px] border border-[var(--modal-btn-border)] bg-[var(--modal-btn-bg)] object-cover" />
                ) : (
                  <span className="grid size-10 shrink-0 place-items-center rounded-[6px] border border-[var(--modal-btn-border)] bg-[var(--modal-btn-bg)] text-muted-foreground">
                    {card.type === "project" ? <FolderOpen className="size-4" /> : <Award className="size-4" />}
                  </span>
                )}
                <span className="min-w-0 flex-1">
                  <span className="block break-words font-medium">{card.title}</span>
                  <span className="chat-caption block truncate text-muted-foreground">{card.subtitle}</span>
                </span>
                <ChevronRight className="size-5 shrink-0 text-muted-foreground transition-[color,transform] group-hover:translate-x-0.5 group-hover:text-primary" aria-hidden="true" />
              </button>
            ))}
          </div>
        ) : null}

        {message.links?.length ? (
          <div className="flex flex-wrap gap-x-5 gap-y-1">
            {message.links.map((link) =>
              link.href.startsWith("#") ? (
                <button
                  key={link.href + link.label}
                  type="button"
                  onClick={() => onLink(link)}
                  className="chat-caption group inline-flex min-h-8 items-center gap-1 rounded-md py-1 font-medium text-primary transition-colors hover:text-primary/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  {link.label}
                  <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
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
                  <ArrowUpRight className="size-3.5 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" aria-hidden="true" />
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
