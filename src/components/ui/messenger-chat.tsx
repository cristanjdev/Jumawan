import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Facebook } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import "./messenger-chat.css";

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

const FIREFLY_PATHS = [
  'path("M -4.55 -14.3 C 7.15 -16.9 10.4 -4.55 6.5 6.5 C 3.9 18.2 -7.8 14.95 -9.1 3.9 C -11.05 -5.2 -10.4 -11.7 -4.55 -14.3 Z")',
  'path("M -14.95 -3.25 C -11.7 -11.7 5.2 -10.4 14.3 -3.25 C 19.5 3.9 5.85 11.05 -5.2 7.8 C -14.95 5.85 -18.85 1.3 -14.95 -3.25 Z")',
  'path("M -11.7 -11.05 C -1.3 -18.2 14.3 -0.65 13.65 7.8 C 11.05 18.2 -4.55 8.45 -11.05 0.65 C -14.95 -3.9 -15.6 -7.8 -11.7 -11.05 Z")',
];

/** The header matches the navigation's outline icons; dialog buttons use the white mark. */
function MessengerIcon({ className, outline = false }: { className?: string; outline?: boolean }) {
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

/** Header shortcut to the Messenger chat and Facebook profile. */
export function MessengerChat() {
  const [open, setOpen] = useState(false);
  const messengerLinkRef = useRef<HTMLAnchorElement>(null);
  // Decided after mount so the first render matches on every device
  const [messengerUrl, setMessengerUrl] = useState(MESSENGER_URLS.desktop);
  useEffect(() => setMessengerUrl(messengerUrlForDevice()), []);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        type="button"
        aria-label="Chat with me on Messenger"
        title="Chat with me on Messenger"
        className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-foreground/70 transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#006AFF] focus-visible:ring-offset-2 focus-visible:ring-offset-background md:h-auto md:w-auto"
      >
        <span className="messenger-firefly-icon grid place-items-center">
          <span className="messenger-fireflies" aria-hidden="true">
            {Array.from({ length: 6 }, (_, i) => (
              <span
                key={i}
                className="messenger-firefly"
                style={{
                  offsetPath: FIREFLY_PATHS[i % FIREFLY_PATHS.length],
                  offsetDistance: `${i * 16}%`,
                  "--fly-color": ["#00B2FF", "#B45CFF", "#83CFFF", "#A033FF", "#CF86ED", "#388CFF"][i],
                  "--fly-size": `${i % 3 === 0 ? 2 : 1.5}px`,
                  "--fly-duration": `${5.4 + i * 0.83}s`,
                  "--fly-delay": `${-i * 1.73}s`,
                  "--fly-direction": i % 2 ? "reverse" : "normal",
                  "--fly-pulse": `${2.3 + i * 0.31}s`,
                } as CSSProperties}
              />
            ))}
          </span>
          <MessengerIcon outline className="h-5 w-5" />
        </span>
      </DialogTrigger>

      <DialogContent
        data-lenis-prevent
        // Focus the main button, so keyboard users can press Enter straight away
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          messengerLinkRef.current?.focus();
        }}
        className="max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-sm gap-0 overflow-y-auto rounded-2xl border-[var(--modal-btn-border)] bg-[var(--surface-modal)] p-0 sm:rounded-2xl"
      >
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
          <DialogTitle className="mt-4 text-lg">Cristan Jade Jumawan</DialogTitle>
          <p className="mt-1 text-xs font-medium text-muted-foreground">facebook.com/{FACEBOOK_USERNAME}</p>
          <DialogDescription className="mt-3 text-sm">
            Have a project or a question? Message me on Messenger. I usually reply within a day.
          </DialogDescription>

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
      </DialogContent>
    </Dialog>
  );
}
