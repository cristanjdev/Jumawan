import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { ShieldCheck } from "lucide-react";
import { useScrollLock } from "@/hooks/use-scroll-lock";

const UPDATED = "November 7, 2026";
const CONTACT_EMAIL = "cristanjade14@gmail.com";

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-7 first:mt-0 sm:mt-8">
      <h2 className="text-[15px] font-semibold tracking-tight text-foreground sm:text-[17px]">{title}</h2>
      <div className="mt-2.5 space-y-2.5 text-[13.5px] leading-relaxed text-muted-foreground sm:text-[14.5px]">
        {children}
      </div>
    </section>
  );
}

/**
 * Full responsive Privacy Policy modal (written for the Philippine Data Privacy Act of 2012, RA 10173).
 * Mounted as a child route at `/privacy` over the Portfolio so scroll position and draft form input stay intact.
 */
const Privacy = () => {
  const navigate = useNavigate();
  const [open, setOpen] = useState(true);
  const closeTimerRef = useRef<number>(0);

  useScrollLock(open);

  useEffect(() => {
    const previous = document.title;
    document.title = "Privacy Policy | Cristan Jade Jumawan";
    return () => {
      document.title = previous;
      if (closeTimerRef.current) window.clearTimeout(closeTimerRef.current);
    };
  }, []);

  const handleOpenChange = useCallback(
    (nextOpen: boolean) => {
      if (nextOpen) return;
      setOpen(false);
      closeTimerRef.current = window.setTimeout(() => {
        navigate("/", { replace: true });
      }, 150);
    },
    [navigate],
  );

  return (
    <DialogPrimitive.Root open={open} onOpenChange={handleOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-[70] bg-black/70 backdrop-blur-md data-[state=open]:animate-[modal-overlay-in_200ms_ease-out] data-[state=closed]:animate-[modal-overlay-out_150ms_ease-in_forwards]" />
        <DialogPrimitive.Content
          data-lenis-prevent
          aria-describedby="privacy-modal-description"
          className="fixed inset-0 z-[71] flex h-[100dvh] w-full flex-col overflow-hidden bg-white text-foreground outline-none dark:bg-[#020617] sm:inset-auto sm:left-1/2 sm:top-1/2 sm:h-auto sm:max-h-[88dvh] sm:w-[min(92vw,52rem)] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-[20px] sm:border sm:border-[var(--modal-btn-border)] sm:shadow-[0_24px_64px_-16px_rgba(15,23,42,0.22)] dark:sm:shadow-[0_28px_72px_-16px_rgba(0,0,0,0.75),inset_0_1px_0_rgba(255,255,255,0.06)] data-[state=open]:animate-[modal-content-in_200ms_ease-out] data-[state=closed]:animate-[modal-content-out_150ms_ease-in_forwards]"
          style={{
            backgroundImage:
              "radial-gradient(ellipse 80% 35% at 50% -10%, hsl(var(--primary) / 0.12), transparent 70%)",
          }}
        >
          {/* Pinned Header — single row: Privacy Policy (left) + Last updated (right) */}
          <div
            className="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--modal-btn-border)] px-4 py-4 sm:px-7 sm:py-5"
            style={{ paddingTop: "max(1rem, env(safe-area-inset-top))" }}
          >
            <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
              <ShieldCheck className="size-[18px] shrink-0 text-primary sm:size-5" aria-hidden="true" />
              <DialogPrimitive.Title className="truncate text-base font-semibold leading-tight tracking-tight text-foreground sm:text-xl">
                Privacy Policy
              </DialogPrimitive.Title>
            </div>

            <DialogPrimitive.Description
              id="privacy-modal-description"
              className="shrink-0 whitespace-nowrap text-right text-[11px] text-muted-foreground sm:text-xs"
            >
              Last updated: {UPDATED}
            </DialogPrimitive.Description>
          </div>

          {/* Scrollable Document Body */}
          <div
            data-lenis-prevent
            className="no-smooth-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-6 sm:px-8 sm:py-7"
          >
            <p className="text-[13.5px] leading-relaxed text-muted-foreground sm:text-[14.5px]">
              This website, <strong className="font-semibold text-foreground">cjjumawan.com</strong>, is the personal
              portfolio of Cristan Jade Jumawan, based in the Philippines. This policy explains what information the
              site collects, why, how it is protected, and the rights you have under the Data Privacy Act of 2012
              (Republic Act No. 10173).
            </p>

            <div className="mt-6 sm:mt-7">
              <Section title="1. What is collected">
                <ul className="list-disc space-y-2 pl-5">
                  <li>
                    <strong className="font-semibold text-foreground">Contact form:</strong> your name, email address,
                    subject and message, only when you choose to send them.
                  </li>
                  <li>
                    <strong className="font-semibold text-foreground">Anonymous usage counts:</strong> which sections of
                    the site are viewed and when a message is sent. No IP address, device identifier or cookie is
                    stored, and these counts can&apos;t identify you.
                  </li>
                  <li>
                    <strong className="font-semibold text-foreground">Settings on your device:</strong> your light/dark
                    theme and animation preference are saved in your browser&apos;s local storage. They stay on your
                    device and are never sent to this site.
                  </li>
                </ul>
                <p>
                  The site does not use advertising, tracking cookies or third-party analytics, and never sells your
                  information.
                </p>
              </Section>

              <Section title="2. Why it is used">
                <p>
                  Your message is used only to read and reply to you. It is processed with your consent, which you give
                  by submitting the form. The anonymous counts help show which parts of the portfolio are useful.
                </p>
              </Section>

              <Section title="3. Where it is stored">
                <p>The site relies on a few service providers, who handle data only to run the site:</p>
                <ul className="list-disc space-y-2 pl-5">
                  <li>
                    <strong className="font-semibold text-foreground">Convex</strong> stores contact messages, site
                    content and files (servers in the United States).
                  </li>
                  <li>
                    <strong className="font-semibold text-foreground">Vercel</strong> hosts the website.
                  </li>
                  <li>
                    <strong className="font-semibold text-foreground">Google Fonts, Fontshare and jsDelivr</strong>{" "}
                    deliver fonts and icons. Like any website, they receive your IP address when your browser downloads
                    these files.
                  </li>
                </ul>
              </Section>

              <Section title="4. How long it is kept">
                <p>
                  Messages are kept only as long as needed to respond and follow up, and no longer than two years. You
                  can ask for yours to be deleted at any time.
                </p>
              </Section>

              <Section title="5. How it is protected">
                <p>
                  All connections to the site are encrypted (HTTPS). Messages can be read only by the site owner,
                  through a password-protected admin area.
                </p>
              </Section>

              <Section title="6. Your rights">
                <p>
                  Under the Data Privacy Act you have the right to be informed, to access your data, to object to its
                  processing, to have it corrected, erased or blocked, to data portability, and to claim damages. To
                  use any of these rights, email{" "}
                  <a
                    href={`mailto:${CONTACT_EMAIL}`}
                    className="font-medium text-primary underline-offset-4 hover:underline"
                  >
                    {CONTACT_EMAIL}
                  </a>
                  . You will get a reply within 30 days.
                </p>
                <p>
                  If you believe your data was mishandled, you may also file a complaint with the{" "}
                  <a
                    href="https://privacy.gov.ph"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-medium text-primary underline-offset-4 hover:underline"
                  >
                    National Privacy Commission
                  </a>
                  .
                </p>
              </Section>

              <Section title="7. Changes">
                <p>If this policy changes, the new version will be posted here with an updated date.</p>
              </Section>
            </div>
          </div>

          {/* Pinned Footer */}
          <div
            className="flex shrink-0 flex-col gap-3 border-t border-[var(--modal-btn-border)] px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-7 sm:py-4"
            style={{ paddingBottom: "max(0.875rem, env(safe-area-inset-bottom))" }}
          >
            <span className="text-center text-xs text-muted-foreground sm:text-left">
              Philippine Data Privacy Act of 2012 (RA 10173)
            </span>
            <DialogPrimitive.Close
              type="button"
              className="inline-flex h-10 w-full items-center justify-center rounded-[10px] border border-[var(--modal-btn-border)] bg-[var(--modal-btn-bg)] px-5 text-sm font-semibold text-foreground transition-colors hover:border-primary/40 hover:bg-primary/10 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary sm:h-9 sm:w-auto"
            >
              Close
            </DialogPrimitive.Close>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
};

export default Privacy;
