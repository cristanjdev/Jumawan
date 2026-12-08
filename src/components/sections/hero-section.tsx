"use client";

import { motion, AnimatePresence, useScroll, useTransform } from "framer-motion";
import { Download, ExternalLink, FileText, Mail, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Fragment, useState, useEffect, useLayoutEffect, useRef } from "react";
import { useToast } from "@/hooks/use-toast";
import { useHeroSettingsStore } from "@/stores/useHeroSettingsStore";
import { HeroPortrait } from "@/components/portrait/hero-portrait";
import { useSmoothScroll } from "@/hooks/use-smooth-scroll";
import { useMotionBudget } from "@/stores/usePerformanceStore";
import { ZoomableImage } from "@/components/ui/zoomable-image";
import {
  buildResumeStorageFetchUrls,
  extractStorageId,
  fetchFirstOk,
  resolveConvexSiteOrigin,
} from "@/lib/convexSite";

const FULL_NAME = "Cristan Jade Jumawan";

const DYNAMIC_PHRASES = [
  "Crafting exceptional digital experiences that drive business growth and user engagement.",
  "Building scalable, high-performance applications with clean architecture and modern practices.",
  "Transforming complex ideas into elegant, intuitive solutions that users love.",
  "Delivering end-to-end digital products from concept to deployment with precision.",
  "Passionate about creating seamless experiences across web and mobile platforms.",
];

// The heading types the name, then each credential in turn, and loops. It lives in its own component so each
// keystroke re-renders only this heading text, not the whole hero.
const TYPED_LINES = [FULL_NAME, "Graduated with Honors", "Outstanding Intern"];

function TypingName({ animate }: { animate: boolean }) {
  const [line, setLine] = useState(0);
  const [count, setCount] = useState(animate ? 0 : FULL_NAME.length);
  const [isDeleting, setIsDeleting] = useState(false);
  const text = animate ? TYPED_LINES[line] : FULL_NAME;

  useEffect(() => {
    if (!animate) {
      setLine(0);
      setCount(FULL_NAME.length);
      return;
    }
    const atEnd = !isDeleting && count === text.length;
    const atStart = isDeleting && count === 0;
    const delay = atEnd ? 1800 : atStart ? 250 : isDeleting ? 60 : 110;

    const timeout = window.setTimeout(() => {
      if (atEnd) setIsDeleting(true);
      else if (atStart) {
        setIsDeleting(false);
        setLine((l) => (l + 1) % TYPED_LINES.length);
      } else setCount((c) => c + (isDeleting ? -1 : 1));
    }, delay);
    return () => window.clearTimeout(timeout);
  }, [animate, count, isDeleting, text]);

  return (
    <>
      {/* Screen readers and crawlers always get the full, stable name */}
      <span className="sr-only">{FULL_NAME}</span>
      <span aria-hidden="true" className="bg-gradient-to-r from-[hsl(197,100%,85%)] via-[hsl(202,85%,70%)] to-[hsl(197,100%,60%)] bg-clip-text text-transparent">
        {text.slice(0, count)}
      </span>
      <motion.span
        key={`cursor-${animate}`}
        aria-hidden="true"
        animate={animate ? { opacity: [1, 0, 1] } : undefined}
        transition={{ duration: 1, repeat: Infinity }}
        className="text-primary ml-0.5"
      >
        |
      </motion.span>
    </>
  );
}

const ROLE_MAX_PX = 13;
const ROLE_MIN_PX = 8.5;

/**
 * Clean title-case role line with subtle `/` separators and a slow, silky blue highlight shine
 * gliding smoothly left-to-right (pausing cleanly to focus any hovered role).
 * Responsively scales its font size via ResizeObserver so all roles always stay cleanly on a single row
 * on both mobile (centered beneath the name) and desktop (left-aligned eyebrow above the name).
 */
function RoleLine({ roles, animate }: { roles: string[]; animate: boolean }) {
  const boxRef = useRef<HTMLDivElement>(null);
  const lineRef = useRef<HTMLParagraphElement>(null);
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);

  useLayoutEffect(() => {
    const box = boxRef.current;
    const line = lineRef.current;
    if (!box || !line) return;
    const fit = () => {
      line.style.fontSize = `${ROLE_MAX_PX}px`;
      const avail = box.clientWidth;
      const natural = line.scrollWidth;
      if (avail <= 0 || natural <= 0) return;
      const ratio = avail / natural;
      const size = Math.max(ROLE_MIN_PX, Math.min(ROLE_MAX_PX, Math.floor(ROLE_MAX_PX * ratio * 10) / 10));
      line.style.fontSize = `${size}px`;
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(box);
    return () => observer.disconnect();
  }, [roles]);

  if (roles.length === 0) return null;

  const isHovered = hoveredIndex !== null;

  return (
    <div ref={boxRef} className="w-full max-w-[20.5rem] sm:max-w-[25rem] lg:max-w-full max-lg:mx-auto">
      <p
        ref={lineRef}
        onMouseLeave={() => setHoveredIndex(null)}
        // `w-max whitespace-nowrap` keeps every role on one crisp row and reports exact natural width for scaling
        className="relative flex w-max items-center justify-center whitespace-nowrap font-medium tracking-[0.015em] max-lg:mx-auto"
        style={{ fontSize: ROLE_MAX_PX }}
      >
        {/* Interactive base layer: smoothly crossfades in on hover without interrupting the shine wave */}
        <span
          className={`inline-flex items-center transition-opacity duration-500 ease-out ${
            animate && !isHovered ? "opacity-0" : "opacity-100"
          }`}
        >
          {roles.map((role, i) => (
            <Fragment key={role}>
              {i > 0 && (
                <span aria-hidden="true" className="mx-[0.55em] lg:mx-[0.7em] font-normal text-muted-foreground/40 select-none">
                  /
                </span>
              )}
              <span
                onMouseEnter={() => setHoveredIndex(i)}
                className={
                  hoveredIndex === null
                    ? "cursor-default text-muted-foreground/85 transition-[color,opacity] duration-500 ease-out"
                    : hoveredIndex === i
                      ? "cursor-default text-primary opacity-100 transition-[color,opacity] duration-500 ease-out"
                      : "cursor-default text-muted-foreground opacity-45 transition-[color,opacity] duration-500 ease-out"
                }
              >
                {role}
              </span>
            </Fragment>
          ))}
        </span>

        {/* Continuous smooth shine overlay: glides uninterrupted & softly fades out while hovering a role */}
        {animate && (
          <span
            aria-hidden="true"
            className={`role-shine-text pointer-events-none absolute inset-0 inline-flex items-center transition-opacity duration-500 ease-out ${
              isHovered ? "opacity-0" : "opacity-100"
            }`}
          >
            {roles.map((role, i) => (
              <Fragment key={role}>
                {i > 0 && <span className="mx-[0.55em] lg:mx-[0.7em] font-normal opacity-55 select-none">/</span>}
                <span>{role}</span>
              </Fragment>
            ))}
          </span>
        )}
      </p>
    </div>
  );
}

// Rotating tagline with native CSS Blur-Dissolve Word Cascade and CSS-grid locked height:
// every phrase is stacked invisibly in the same grid cell so the container automatically locks
// to the tallest phrase at every viewport width — zero vertical layout shift (0px movement!).
function RotatingPhrase({ animate }: { animate: boolean }) {
  const [index, setIndex] = useState(0);
  const [phase, setPhase] = useState<"in" | "out">("in");

  useEffect(() => {
    if (!animate) {
      setPhase("in");
      return;
    }

    let swapTimer: number | undefined;
    const interval = window.setInterval(() => {
      setPhase("out");
      swapTimer = window.setTimeout(() => {
        setIndex((prev) => (prev + 1) % DYNAMIC_PHRASES.length);
        setPhase("in");
      }, 300);
    }, 4200);

    return () => {
      window.clearInterval(interval);
      if (swapTimer !== undefined) window.clearTimeout(swapTimer);
    };
  }, [animate]);

  const phrase = DYNAMIC_PHRASES[index];
  const words = phrase.split(" ");

  return (
    <div className="grid">
      {/* Invisible sizer stack reserves the exact height of the tallest phrase at every breakpoint */}
      {DYNAMIC_PHRASES.map((p) => (
        <p key={p} aria-hidden="true" className="col-start-1 row-start-1 invisible pointer-events-none select-none">
          {p}
        </p>
      ))}

      {!animate ? (
        <p className="col-start-1 row-start-1 flex items-center justify-center lg:justify-start">{phrase}</p>
      ) : (
        <p key={index} aria-label={phrase} className="col-start-1 row-start-1 self-center">
          {words.map((word, i) => (
            <span
              key={`${index}-${phase}-${i}`}
              aria-hidden="true"
              className={`${phase === "in" ? "phrase-word-in" : "phrase-word-out"}${i < words.length - 1 ? " mr-[0.28em]" : ""}`}
              style={{ animationDelay: `${i * (phase === "in" ? 26 : 10)}ms` }}
            >
              {word}
            </span>
          ))}
        </p>
      )}
    </div>
  );
}

export function HeroSection() {
  // parallax: scroll-linked transforms · ambient: cheap looping decor · rich: paint-heavy loops
  const { tier, parallax, ambient, rich } = useMotionBudget();
  const [isDownloading, setIsDownloading] = useState(false);
  const [isResumeModalOpen, setIsResumeModalOpen] = useState(false);
  const [previewBlobUrl, setPreviewBlobUrl] = useState<string | null>(null);
  const [previewBlobType, setPreviewBlobType] = useState<string>('');
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewFailed, setPreviewFailed] = useState(false);
  const [animationsReady, setAnimationsReady] = useState(false);
  const [isMobile, setIsMobile] = useState(false);

  // Fetch dynamic hero settings
  const { badges, resumeUrl, profileImageUrl, hoverLogoUrl } = useHeroSettingsStore();

  // Detect mobile/tablet for performance optimization
  useEffect(() => {
    const checkMobile = () => {
      setIsMobile(window.innerWidth < 768); // Only disable for very small mobile devices
    };
    
    checkMobile();
    window.addEventListener('resize', checkMobile);
    return () => window.removeEventListener('resize', checkMobile);
  }, []);

  const { toast } = useToast();
  const { scrollToSection } = useSmoothScroll();

  // Parallax effect
  const sectionRef = useRef<HTMLElement>(null);
  const { scrollYProgress } = useScroll({
    target: sectionRef,
    offset: ["start start", "end start"],
  });

  // Scroll-based parallax transforms — lighter on mobile for smooth feel
  const backgroundY = useTransform(scrollYProgress, [0, 1], isMobile ? ["0%", "5%"] : ["0%", "25%"]);
  const avatarY = useTransform(scrollYProgress, [0, 1], isMobile ? ["0%", "8%"] : ["0%", "35%"]);
  const contentY = useTransform(scrollYProgress, [0, 1], isMobile ? ["0%", "4%"] : ["0%", "18%"]);
  const avatarScale = useTransform(scrollYProgress, [0, 0.6], isMobile ? [1, 0.97] : [1, 0.88]);
  const floatingElementsY = useTransform(scrollYProgress, [0, 1], isMobile ? ["0%", "10%"] : ["0%", "50%"]);
  const heroOpacity = useTransform(scrollYProgress, [0, 0.8, 1], [1, 0.3, 0]);
  const nameX = useTransform(scrollYProgress, [0, 0.5], isMobile ? ["0%", "0%"] : ["0%", "-3%"]);
  const fadeGradientOpacity = useTransform(scrollYProgress, [0, 0.3, 0.7], [0, 0.8, 1]);

  // Close resume modal on Esc key + reset zoom
  useEffect(() => {
    if (!isResumeModalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsResumeModalOpen(false);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [isResumeModalOpen]);

  // When the modal opens, fetch the resume and turn it into an image we draw ourselves. A PDF is
  // rendered with pdf.js rather than put in an <iframe>: browsers' own PDF viewers are blocked in
  // sandboxed frames (Opera/Chrome/Edge show ERR_BLOCKED_BY_CLIENT) and phones mostly can't show one
  // in a frame at all, so this looks the same everywhere and gets the zoom / drag controls.
  useEffect(() => {
    if (!isResumeModalOpen) {
      // Revoke old blob URL to free memory
      if (previewBlobUrl) {
        URL.revokeObjectURL(previewBlobUrl);
        setPreviewBlobUrl(null);
      }
      setPreviewFailed(false);
      return;
    }

    if (!resumeUrl?.trim()) {
      setPreviewLoading(false);
      setPreviewBlobType("");
      setPreviewBlobUrl(null);
      setPreviewFailed(true);
      return;
    }

    let cancelled = false;
    const buildPreview = async () => {
      setPreviewLoading(true);
      setPreviewFailed(false);
      try {
        const sid = extractStorageId(resumeUrl);
        const tryUrls = sid
          ? buildResumeStorageFetchUrls(resumeUrl, sid, "preview")
          : [resumeUrl];

        const res = await fetchFirstOk(tryUrls);
        let blob = await res.blob();

        // Storage may not label the file, so check the bytes too
        const head = new Uint8Array(await blob.slice(0, 5).arrayBuffer());
        const isPdf = blob.type === "application/pdf" || String.fromCharCode(...head) === "%PDF-";
        if (isPdf) {
          const { renderPdfToImage } = await import("@/lib/pdfToImage");
          blob = await renderPdfToImage(await blob.arrayBuffer());
        }
        if (!blob.type.startsWith("image/")) throw new Error(`Can't preview ${blob.type || "this file"}`);
        if (cancelled) return;

        setPreviewBlobType(blob.type);
        setPreviewBlobUrl(URL.createObjectURL(blob));
      } catch (err) {
        if (cancelled) return;
        console.warn("Resume preview failed", err);
        setPreviewBlobType("");
        setPreviewBlobUrl(null);
        setPreviewFailed(true);
      } finally {
        if (!cancelled) setPreviewLoading(false);
      }
    };

    buildPreview();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isResumeModalOpen, resumeUrl]);

  // Delay heavy animations until after initial render
  useEffect(() => {
    // Use requestIdleCallback if available, otherwise setTimeout
    const scheduleAnimations = () => {
      // Longer delay on mobile for better initial load
      const delay = isMobile ? 800 : 500;
      
      if ('requestIdleCallback' in window) {
        requestIdleCallback(() => setAnimationsReady(true), { timeout: delay + 500 });
      } else {
        setTimeout(() => setAnimationsReady(true), delay);
      }
    };

    scheduleAnimations();
  }, [isMobile]);

  // Low tier keeps the avatar's static borders but skips the extra rings, dots and pulses
  const showDecor = animationsReady && tier !== "low";

  // The portrait shows the developer role from the hero badges
  const cardRole = badges.find((badge) => /developer/i.test(badge)) ?? "Full Stack Developer";

  const scrollToProjects = () => {
    scrollToSection("projects");
  };

  const scrollToContact = () => {
    scrollToSection("contact");
  };

  // The saved link downloads the file; for "open in a tab" use the plain storage URL, which shows it inline
  const resumeInlineUrl = (url: string) => {
    const sid = extractStorageId(url);
    const origin = sid ? resolveConvexSiteOrigin(url) : null;
    return sid && origin ? `${origin}/getImage?storageId=${encodeURIComponent(sid)}` : url;
  };

  const handleOpenResume = () => {
    setIsResumeModalOpen(true);
  };

  const handleModalDownload = async () => {
    if (isDownloading || !resumeUrl?.trim()) return;
    setIsDownloading(true);

    const currentToast = toast({
      title: "Downloading Resume",
      description: "Preparing your download…",
    });

    try {
      const storageId = extractStorageId(resumeUrl);

      if (resumeUrl.startsWith("/") && !resumeUrl.startsWith("//")) {
        const link = document.createElement("a");
        link.href = resumeUrl;
        link.download = /\.pdf$/i.test(resumeUrl) ? "Jumawan-Resume.pdf" : "Jumawan-Resume";
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        return;
      }

      if (!storageId) {
        window.open(resumeUrl, "_blank", "noopener,noreferrer");
        return;
      }

      let storedFilename = "Jumawan-Resume";
      try {
        const parsed = new URL(resumeUrl);
        const fn = parsed.searchParams.get("filename");
        if (fn) storedFilename = decodeURIComponent(fn);
      } catch {
        /* ignore */
      }

      const tryUrls = buildResumeStorageFetchUrls(resumeUrl, storageId, storedFilename);
      const response = await fetchFirstOk(tryUrls);
      const blob = await response.blob();
      const contentType = blob.type || '';
      const isImage = contentType.startsWith('image/');

      if (isImage) {
        // Convert image to PDF using jsPDF so visitors always get a .pdf file
        const imgDataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result as string);
          reader.onerror = reject;
          reader.readAsDataURL(blob);
        });

        // Determine image dimensions via an HTMLImageElement
        const imgEl = new Image();
        await new Promise<void>((resolve) => {
          imgEl.onload = () => resolve();
          imgEl.onerror = () => resolve(); // proceed even if we can't measure
          imgEl.src = imgDataUrl;
        });

        const imgW = imgEl.naturalWidth || 595;
        const imgH = imgEl.naturalHeight || 842;
        const pdfW = 210; // A4 mm
        const pdfH = Math.round((imgH / imgW) * pdfW);

        // Loaded on demand — keeps ~340 KB out of the initial bundle
        const { jsPDF } = await import("jspdf");
        const pdf = new jsPDF({
          orientation: pdfW >= pdfH ? 'landscape' : 'portrait',
          unit: 'mm',
          format: [pdfW, pdfH],
        });
        pdf.addImage(imgDataUrl, 'PNG', 0, 0, pdfW, pdfH);
        pdf.save('Jumawan-Resume.pdf');
      } else {
        // PDF or other document — download directly
        const blobUrl = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = blobUrl;
        link.download = 'Jumawan-Resume.pdf';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(blobUrl);
      }
    } catch (error) {
      console.error('Download failed:', error);
      // Absolute fallback — open in new tab
      window.open(resumeUrl, '_blank', 'noopener,noreferrer');
      toast({
        title: "Opening in new tab",
        description: "Direct download unavailable — opening in a new tab.",
      });
    } finally {
      setTimeout(() => {
        currentToast.dismiss();
        setIsDownloading(false);
      }, 2000);
    }
  };

  // Stagger animation config (unified Expo-Out smooth entrance)
  const stagger = {
    hidden: { opacity: 0 },
    visible: {
      opacity: 1,
      transition: { staggerChildren: 0.12, delayChildren: 0.14 }
    }
  };

  const fadeUp = {
    hidden: { opacity: 0, y: 18 },
    visible: {
      opacity: 1, y: 0,
      transition: { duration: 0.9, ease: [0.16, 1, 0.3, 1] as const }
    }
  };

  const fadeIn = {
    hidden: { opacity: 0, scale: 0.97 },
    visible: {
      opacity: 1, scale: 1,
      transition: { duration: 1.0, ease: [0.16, 1, 0.3, 1] as const }
    }
  };

  return (
    <>
      <section
      ref={sectionRef}
      id="home"
      className="min-h-[100svh] flex flex-col relative overflow-hidden bg-[var(--surface-bg)]"
    >
      {/* Background with Mesh Gradient */}
      <motion.div
        className="absolute inset-0 bg-[var(--surface-bg)]"
        style={parallax ? { y: backgroundY, willChange: 'transform' } : undefined}
      >
        <div className="absolute inset-0 bg-gradient-hero opacity-20" />
        <div
          className="absolute inset-0 opacity-40"
          style={{
            backgroundImage: `
              radial-gradient(at 15% 25%, hsl(202 85% 55% / 0.15) 0%, transparent 55%),
              radial-gradient(at 85% 15%, hsl(197 100% 70% / 0.1) 0%, transparent 55%),
              radial-gradient(at 50% 60%, hsl(227 85% 18% / 0.2) 0%, transparent 50%)
            `
          }}
        />
        {/* Fade-out mask so highlights don't create a hard edge at section bottom */}
        <div
          className="absolute inset-0"
          style={{
            background: 'linear-gradient(to bottom, transparent 0%, transparent 60%, var(--surface-bg) 100%)',
          }}
        />
        {/* Subtle dot pattern */}
        <div
          className="absolute inset-0 opacity-[0.03]"
          style={{
            backgroundImage: `radial-gradient(circle, rgba(255,255,255,0.8) 1px, transparent 1px)`,
            backgroundSize: '32px 32px',
            maskImage: 'linear-gradient(to bottom, white 0%, white 70%, transparent 100%)',
            WebkitMaskImage: 'linear-gradient(to bottom, white 0%, white 70%, transparent 100%)',
          }}
        />
      </motion.div>

      {/* Floating Background Elements with Parallax */}
      {showDecor && (
      <motion.div
        className="absolute inset-0 overflow-hidden pointer-events-none"
        style={parallax ? { y: floatingElementsY, willChange: 'transform' } : undefined}
      >
        {/* Keyed so a runtime tier downgrade remounts it static (framer keeps looping otherwise) */}
        <motion.div
          key={`blob-${rich}`}
          animate={!rich ? undefined : {
            x: [0, -80, 0],
            y: [0, 60, 0],
          }}
          transition={{ duration: 35, repeat: Infinity, ease: "easeInOut" }}
          className="absolute -bottom-40 -right-20 w-[500px] h-[500px] rounded-full opacity-[0.05]"
          style={{ 
            background: 'hsl(197 100% 70%)',
            filter: 'blur(150px)',
            willChange: 'transform'
          }}
        />
      </motion.div>
      )}

      {/* Main Content - 2 Column Layout */}
      <motion.div
        className="flex-1 flex flex-col justify-center relative z-10 px-5 sm:px-6 lg:px-8 pt-16 sm:pt-24 pb-6 sm:pb-8"
        style={{ opacity: heroOpacity, willChange: 'opacity' }}
      >
        <div className="max-w-7xl mx-auto w-full">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-10 lg:gap-20 items-center lg:min-h-[65vh]">

            {/* Left Column - Text & Buttons */}
            <motion.div
              variants={stagger}
              initial="hidden"
              animate="visible"
              className="flex flex-col text-center lg:text-left order-2 lg:order-1 w-full min-w-0"
              style={parallax ? { y: contentY, willChange: 'transform' } : undefined}
            >
              {/* Roles: top eyebrow on desktop (`lg+`), tucked cleanly below full name on mobile (`< lg`) */}
              <motion.div variants={fadeUp} className="order-2 lg:order-1 mt-2.5 sm:mt-3 lg:mt-0 lg:mb-4">
                <RoleLine roles={badges} animate={ambient} />
              </motion.div>

              {/* Typing Name */}
              <motion.div variants={fadeUp} className="order-1 lg:order-2" style={parallax ? { x: nameX } : undefined}>
                <h1 className="text-[clamp(1.55rem,6.4vw,3.75rem)] lg:text-[clamp(1.75rem,4.2vw,3.75rem)] font-extrabold leading-[1.08] tracking-tight whitespace-nowrap">
                  <TypingName animate={ambient} />
                </h1>
              </motion.div>

              {/* Description - Dynamic rotating phrases (grid-locked height = 0px layout shift) */}
              <motion.div
                variants={fadeUp}
                className="order-3 mt-3.5 sm:mt-5 lg:mt-6 text-[14px] sm:text-base text-muted-foreground/85 mb-6 sm:mb-9 lg:mb-10 leading-[1.65] sm:leading-[1.7] max-w-[21rem] sm:max-w-lg mx-auto lg:mx-0"
              >
                <RotatingPhrase animate={ambient} />
              </motion.div>

              {/* CTA Buttons - Inline on mobile, styled on desktop */}
              <motion.div
                variants={fadeUp}
                className="order-4 flex flex-row flex-wrap gap-4 sm:gap-6 items-center justify-center lg:justify-start"
              >
                <Button
                  onClick={scrollToProjects}
                  variant="ghost"
                  size="sm"
                  className="group relative bg-transparent hover:bg-transparent text-muted-foreground/70 hover:text-primary !h-auto px-0 text-xs sm:text-sm font-semibold tracking-wide transition-all duration-300"
                >
                  <ExternalLink className="h-3.5 w-3.5 sm:h-4 sm:w-4 mr-1.5 sm:mr-2 transition-transform group-hover:rotate-[-8deg]" />
                  <span>Projects</span>
                </Button>

                <Button
                  onClick={scrollToContact}
                  variant="ghost"
                  size="sm"
                  className="group relative bg-transparent hover:bg-transparent text-muted-foreground/70 hover:text-primary !h-auto px-0 text-xs sm:text-sm font-semibold tracking-wide transition-all duration-300"
                >
                  <Mail className="h-3.5 w-3.5 sm:h-4 sm:w-4 mr-1.5 sm:mr-2 transition-transform group-hover:scale-110" />
                  <span>Contact</span>
                </Button>

                {resumeUrl && (
                  <Button
                    onClick={handleOpenResume}
                    variant="ghost"
                    size="sm"
                    className="group relative bg-transparent hover:bg-transparent text-muted-foreground/70 hover:text-primary !h-auto px-0 text-xs sm:text-sm font-semibold tracking-wide transition-all duration-300"
                    title="View Resume"
                  >
                    <FileText className="h-3.5 w-3.5 sm:h-4 sm:w-4 mr-1.5 sm:mr-2 transition-transform group-hover:scale-110" />
                    <span>Resume</span>
                  </Button>
                )}
              </motion.div>
            </motion.div>

            {/* Right Column - Profile Photo */}
            <motion.div
              initial={{ opacity: 0, scale: 0.85 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ delay: 0.4, duration: 0.9, ease: [0.25, 0.46, 0.45, 0.94] }}
              style={parallax ? { scale: avatarScale, y: avatarY, willChange: 'transform' } : undefined}
              className="relative flex justify-center lg:justify-end order-1 lg:order-2"
            >
              {/* Float animation wraps the portrait and its glow */}
              <motion.div
                animate={!ambient || !animationsReady ? undefined : { y: [0, -12, 0] }}
                transition={{ duration: 5, repeat: Infinity, ease: "easeInOut" }}
                className="relative"
              >
                {/* Ambient glow - breathing (static below the high tier: animating a blurred, blended layer repaints every frame) */}
                <motion.div
                  key={`glow-${rich}`}
                  animate={!rich || !animationsReady ? undefined : {
                    opacity: [0.6, 0.8, 0.6],
                    scale: [1.1, 1.25, 1.1],
                  }}
                  transition={{ duration: 5, repeat: Infinity, ease: "easeInOut" }}
                  className="absolute inset-0 rounded-full pointer-events-none"
                  style={{
                    background: 'radial-gradient(circle, var(--avatar-glow-1), var(--avatar-glow-2), var(--avatar-glow-3), transparent 70%)',
                    filter: 'blur(60px)',
                    mixBlendMode: 'screen',
                    willChange: rich && animationsReady ? 'opacity, transform' : 'auto',
                  }}
                />
                {/* The 3D portrait, in the style picked in admin */}
                <HeroPortrait
                  photoUrl={profileImageUrl}
                  loading={false}
                  name="Cristan Jade Jumawan"
                  role={cardRole}
                  logoUrl={hoverLogoUrl}
                  animated={ambient && animationsReady}
                  interactive={parallax}
                />
              </motion.div>
            </motion.div>
          </div>

          {/* Scroll Indicator - Refined */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 2, duration: 1 }}
            className="flex flex-col items-center mt-8 sm:mt-14 lg:mt-20 gap-2"
          >
            <span className="text-[10px] sm:text-[11px] uppercase tracking-[0.2em] text-muted-foreground/30 font-medium">Scroll</span>
            <motion.div
              animate={{ y: [0, 6, 0] }}
              transition={{ duration: 2, repeat: Infinity, ease: "easeInOut" }}
              className="cursor-pointer w-6 h-10 rounded-full border border-border/20 flex items-start justify-center pt-2 hover:border-primary/20 transition-colors"
              onClick={() => scrollToSection("about")}
            >
              <motion.div
                animate={{ y: [0, 8, 0], opacity: [1, 0.3, 1] }}
                transition={{ duration: 2, repeat: Infinity, ease: "easeInOut" }}
                className="w-1 h-2 rounded-full bg-primary/50"
              />
            </motion.div>
          </motion.div>
        </div>
      </motion.div>

      {/* Bottom fade gradient for smooth transition to about section */}
      <motion.div
        className="absolute bottom-0 left-0 right-0 h-72 sm:h-80 md:h-72 pointer-events-none z-20"
        style={{
          background: 'linear-gradient(to bottom, transparent 0%, var(--surface-bg) 80%)',
          opacity: fadeGradientOpacity,
          willChange: 'opacity'
        }}
      />
    </section>

      {/* ── Resume Preview Modal (certificate-style: zoom / pan / drag) ── */}
      <AnimatePresence>
        {isResumeModalOpen && (() => {
          const isImage = previewBlobType.startsWith('image/');

          return (
            <motion.div
              key="resume-modal-overlay"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.22 }}
              className="fixed inset-0 z-[9999] flex items-center justify-center p-3 sm:p-5"
              style={{ background: 'rgba(5, 10, 24, 0.85)' }}
              onClick={(e) => { if (e.target === e.currentTarget) setIsResumeModalOpen(false); }}
            >
              {/* Blur layer — separate from card so card content is never blurred */}
              <div className="absolute inset-0 pointer-events-none" style={{ backdropFilter: 'blur(14px)', WebkitBackdropFilter: 'blur(14px)' }} />
              <motion.div
                  key="resume-modal-content"
                  initial={{ opacity: 0, scale: 0.93, y: 20 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.93, y: 20 }}
                  transition={{ duration: 0.28, ease: [0.25, 0.46, 0.45, 0.94] }}
                  className="relative w-[95vw] sm:w-[90vw] md:w-[85vw] max-w-4xl flex flex-col rounded-xl sm:rounded-2xl"
                  style={{
                    background: 'var(--surface-modal)',
                    border: '1px solid var(--border)',
                    boxShadow: 'var(--shadow-modal)',
                    height: 'min(85dvh, 85vh)',
                    overflow: 'hidden',
                  }}
                >
                {/* ── Header: one row, the preview starts right under it ── */}
                <div
                  className="relative z-10 flex shrink-0 items-center justify-between gap-3 border-b px-4 py-3 sm:px-5"
                  style={{ borderColor: 'var(--modal-btn-border)' }}
                >
                  {/* Title */}
                  <div className="flex min-w-0 items-center gap-2">
                    <FileText className="h-4 w-4 shrink-0" style={{ color: 'hsl(202 85% 55%)' }} />
                    <p className="truncate text-[13px] font-semibold leading-none text-foreground/90 sm:text-sm">
                      Resume
                      <span className="mx-1.5 font-normal sm:mx-2 text-foreground/30">·</span>
                      <span className="font-normal text-foreground/55">Cristan Jade Jumawan</span>
                    </p>
                  </div>

                  {/* Actions */}
                  <div className="flex shrink-0 items-center gap-2">
                    <button
                      onClick={handleModalDownload}
                      disabled={isDownloading}
                      className="flex items-center gap-1.5 px-3 py-1.5 sm:px-3.5 rounded-lg text-xs font-semibold transition-all duration-200 disabled:opacity-50 active:scale-95 hover:bg-muted/10 border"
                      style={{
                        background: 'var(--modal-btn-bg)',
                        borderColor: 'var(--modal-btn-border)',
                        color: 'var(--modal-btn-text)',
                      }}
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">{isDownloading ? 'Saving…' : 'Download'}</span>
                    </button>
                    <button
                      onClick={() => setIsResumeModalOpen(false)}
                      className="w-7 h-7 rounded-lg flex items-center justify-center transition-all duration-200 active:scale-95 hover:bg-muted/10 border"
                      style={{ background: 'var(--modal-btn-bg)', borderColor: 'var(--modal-btn-border)', color: 'var(--modal-btn-text)' }}
                    >
                      <X className="w-4 h-4 text-foreground/70" />
                    </button>
                  </div>
                </div>

                {/* ── Preview area ── */}
                <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden overscroll-contain bg-[var(--surface-bg)]">
                  {/* Subtle radial glow */}
                  <div className="absolute inset-0 pointer-events-none" style={{ background: 'radial-gradient(circle at center, hsl(202 85% 30% / 0.06) 0%, transparent 70%)' }} />

                  {previewLoading ? (
                    <div className="flex flex-col items-center gap-3">
                      <div className="w-8 h-8 rounded-full border-2 animate-spin" style={{ borderColor: 'hsl(202 85% 55% / 0.3)', borderTopColor: 'hsl(202 85% 65%)' }} />
                      <p className="text-xs text-foreground/50">Loading preview…</p>
                    </div>
                  ) : isImage && previewBlobUrl ? (
                    // Same viewer as the projects: wheel / pinch / buttons / double-click, drag to pan when zoomed
                    <ZoomableImage key={previewBlobUrl} src={previewBlobUrl} alt="Resume preview" />
                  ) : previewFailed ? (
                    // Couldn't draw a preview (offline, unsupported file, …): offer the file itself
                    <div className="relative flex flex-col items-center gap-4 px-6 text-center">
                      <FileText className="h-10 w-10 text-foreground/40" />
                      <p className="max-w-xs text-sm text-foreground/70">
                        The preview couldn&apos;t be shown here. You can still download the resume or open it in a new tab.
                      </p>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={handleModalDownload}
                          disabled={isDownloading || !resumeUrl?.trim()}
                          className="flex items-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs font-semibold transition-all duration-200 hover:bg-muted/10 active:scale-95 disabled:opacity-50"
                          style={{ background: 'var(--modal-btn-bg)', borderColor: 'var(--modal-btn-border)', color: 'var(--modal-btn-text)' }}
                        >
                          <Download className="h-3.5 w-3.5" />
                          {isDownloading ? 'Saving…' : 'Download'}
                        </button>
                        {resumeUrl?.trim() && (
                          <a
                            href={resumeInlineUrl(resumeUrl)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="rounded-lg border px-3.5 py-2 text-xs font-semibold transition-all duration-200 hover:bg-muted/10 active:scale-95"
                            style={{ background: 'var(--modal-btn-bg)', borderColor: 'var(--modal-btn-border)', color: 'var(--modal-btn-text)' }}
                          >
                            Open in new tab
                          </a>
                        )}
                      </div>
                    </div>
                  ) : null}

                </div>
              </motion.div>
            </motion.div>
          );
        })()}
      </AnimatePresence>
    </>
  );
}
