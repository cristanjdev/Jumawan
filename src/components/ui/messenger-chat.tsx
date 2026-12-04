import { useEffect, useRef, useState, type ReactNode } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { Facebook, X } from "lucide-react";

const FACEBOOK_USERNAME = "cristanjade14";
const FACEBOOK_PROFILE_URL = `https://www.facebook.com/${FACEBOOK_USERNAME}`;

/**
 * The link that opens my Messenger chat best on each kind of device (tested Nov 2026):
 *  - Android: m.me opens the chat in the Messenger app.
 *  - iPhone / iPad: m.me goes to the App Store page even when Messenger is installed, while
 *    messenger.com/t/<username> opens the chat in the app.
 *  - Computers: m.me and messenger.com can get stuck on a blank "Facebook user" chat (the encrypted chat
 *    doesn't load on messenger.com), but the same chat loads inside facebook.com/messages. Someone with an
 *    old, pre-encryption chat with me first sees a "Continue" button there, which opens the new chat.
 */
const MESSENGER_URLS = {
  android: `https://m.me/${FACEBOOK_USERNAME}`,
  ios: `https://www.messenger.com/t/${FACEBOOK_USERNAME}`,
  desktop: `https://www.facebook.com/messages/t/${FACEBOOK_USERNAME}`,
};

function messengerUrlForDevice() {
  if (typeof navigator === "undefined") return MESSENGER_URLS.desktop;
  const ua = navigator.userAgent;
  // iPadOS reports itself as a Mac, so also check for a touch screen
  if (/iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) {
    return MESSENGER_URLS.ios;
  }
  if (/Android|Mobile/i.test(ua)) return MESSENGER_URLS.android;
  return MESSENGER_URLS.desktop;
}

const MESSENGER_GRADIENT = "linear-gradient(135deg, #00B2FF 0%, #006AFF 45%, #A033FF 80%, #FF5C87 100%)";

/** Outline variant matches nav/chip icons; filled variant is used inside the Messenger modal. */
export function MessengerIcon({ className, outline = false }: { className?: string; outline?: boolean }) {
  const bubblePath = "M12 2C6.36 2 2 6.13 2 11.7c0 2.91 1.19 5.44 3.14 7.17.16.14.26.35.27.57l.05 1.78a.8.8 0 0 0 1.12.71l1.98-.87a.8.8 0 0 1 .54-.04c.91.25 1.87.38 2.9.38 5.64 0 10-4.13 10-9.7S17.64 2 12 2Z";
  const boltPath = "m6 14.54 2.94-4.66a1.5 1.5 0 0 1 2.17-.4l2.34 1.75a.6.6 0 0 0 .72 0l3.16-2.4c.42-.32.97.18.69.63l-2.94 4.66a1.5 1.5 0 0 1-2.17.4l-2.34-1.75a.6.6 0 0 0-.72 0l-3.16 2.4c-.42.32-.97-.18-.69-.63Z";
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={className}>
      <path
        fill={outline ? "none" : "#fff"}
        stroke={outline ? "currentColor" : undefined}
        strokeWidth={outline ? 2 : undefined}
        strokeLinecap={outline ? "round" : undefined}
        strokeLinejoin={outline ? "round" : undefined}
        d={bubblePath}
      />
      <path
        fill={outline ? "currentColor" : "#006AFF"}
        d={boltPath}
      />
    </svg>
  );
}

export interface MessengerChatProps {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Pass `null` to omit the trigger when controlled externally; omit to use the default icon trigger. */
  trigger?: ReactNode;
}

/** Modal shortcut to the Messenger chat and Facebook profile. */
export function MessengerChat({ open: controlledOpen, onOpenChange, trigger }: MessengerChatProps = {}) {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const isControlled = controlledOpen !== undefined;
  const open = isControlled ? controlledOpen : uncontrolledOpen;
  const setOpen = (next: boolean) => {
    if (!isControlled) setUncontrolledOpen(next);
    onOpenChange?.(next);
  };

  const messengerLinkRef = useRef<HTMLAnchorElement>(null);
  // Decided after mount so the first render matches on every device
  const [messengerUrl, setMessengerUrl] = useState(MESSENGER_URLS.desktop);
  useEffect(() => setMessengerUrl(messengerUrlForDevice()), []);

  const defaultTrigger = (
    <DialogPrimitive.Trigger
      type="button"
      aria-label="Chat with me on Messenger"
      title="Chat with me on Messenger"
      className="relative inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-foreground/75 transition-colors hover:bg-primary/10 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
    >
      <MessengerIcon outline className="h-[18px] w-[18px]" />
      <span aria-hidden="true" className="pointer-events-none absolute right-1.5 top-1.5 flex h-2 w-2">
        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-sky-400/75 opacity-75 motion-reduce:animate-none dark:bg-cyan-400/75" />
        <span className="relative inline-flex h-2 w-2 rounded-full bg-sky-500 ring-[1.5px] ring-background dark:bg-cyan-400 dark:ring-card" />
      </span>
    </DialogPrimitive.Trigger>
  );

  return (
    <DialogPrimitive.Root open={open} onOpenChange={setOpen}>
      {trigger === undefined ? defaultTrigger : trigger ? <DialogPrimitive.Trigger asChild>{trigger}</DialogPrimitive.Trigger> : null}

      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-[70] bg-black/70 backdrop-blur-sm data-[state=open]:animate-[modal-overlay-in_200ms_ease-out] data-[state=closed]:animate-[modal-overlay-out_150ms_ease-in_forwards]" />
        <DialogPrimitive.Content
          data-lenis-prevent
          // Focus the main button, so keyboard users can press Enter straight away
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            messengerLinkRef.current?.focus();
          }}
          className="fixed left-1/2 top-1/2 z-[71] grid max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-sm -translate-x-1/2 -translate-y-1/2 gap-0 overflow-y-auto rounded-2xl border border-[var(--modal-btn-border)] bg-[var(--surface-modal)] p-0 text-foreground shadow-[0_24px_64px_-12px_rgba(0,0,0,0.6)] outline-none data-[state=open]:animate-[modal-content-in_200ms_ease-out] data-[state=closed]:animate-[modal-content-out_150ms_ease-in_forwards]"
        >
          <DialogPrimitive.Close
            type="button"
            aria-label="Close"
            className="absolute right-3.5 top-3.5 grid size-8 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-[var(--modal-btn-bg)] hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </DialogPrimitive.Close>

          <div className="flex flex-col items-center px-6 pb-6 pt-8 text-center">
            {/* My Facebook profile picture (a saved copy: Facebook doesn't let sites load it directly) */}
            <span className="relative">
              <span className="block rounded-full p-[3px]" style={{ background: MESSENGER_GRADIENT }}>
                <img
                  src="/messenger-avatar.jpg"
                  alt="Cristan Jade Jumawan"
                  width={88}
                  height={88}
                  className="h-[88px] w-[88px] rounded-full border-[3px] border-[var(--surface-modal)] object-cover"
                />
              </span>
              <span
                className="absolute bottom-0.5 right-0.5 flex h-7 w-7 items-center justify-center rounded-full border-[3px] border-[var(--surface-modal)]"
                style={{ background: MESSENGER_GRADIENT }}
              >
                <MessengerIcon className="h-3.5 w-3.5" />
              </span>
            </span>
            <DialogPrimitive.Title className="mt-4 text-lg font-semibold leading-none tracking-tight">
              Cristan Jade Jumawan
            </DialogPrimitive.Title>
            <p className="mt-1.5 text-xs font-medium text-muted-foreground">facebook.com/{FACEBOOK_USERNAME}</p>
            <DialogPrimitive.Description className="mt-3 text-sm text-muted-foreground">
              Have a project or a question? Message me on Messenger. I usually reply within a day.
            </DialogPrimitive.Description>

            <a
              ref={messengerLinkRef}
              href={messengerUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => setOpen(false)}
              className="mt-6 flex w-full items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-semibold !text-white shadow-[0_8px_24px_-10px_rgba(0,106,255,0.8)] transition-[filter,transform] hover:brightness-110 active:scale-[0.98]"
              style={{ background: MESSENGER_GRADIENT }}
            >
              <MessengerIcon className="h-4 w-4" />
              Open Messenger
            </a>

            <a
              href={FACEBOOK_PROFILE_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl border border-[var(--modal-btn-border)] bg-[var(--modal-btn-bg)] px-4 py-3 text-sm font-medium text-foreground transition-colors hover:bg-foreground/10"
            >
              <Facebook className="h-4 w-4 text-[#1877F2]" />
              View my Facebook profile
            </a>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
