import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { useTechIcon } from "@/hooks/use-tech-icon";
import { cn } from "@/lib/utils";

/**
 * A project's technologies as a compact row of plain icons. The icons come from the Tools &
 * Technologies list (the same query as that section), so adding or changing a tool there updates
 * every card; a technology that is not in the list simply has no icon here. Every icon is shown;
 * the row only wraps when a stack is longer than the card is wide, unless:
 * - `fit` is set: stays on one line and icons shrink to share the width.
 * - `singleLine` is set: keeps full-size icons on one line and shows a `+N` counter for the rest.
 */
export function TechIcons({
  technologies,
  className,
  limit,
  fit = false,
  singleLine = false,
}: {
  technologies: string[];
  className?: string;
  limit?: number;
  fit?: boolean;
  singleLine?: boolean;
}) {
  const iconFor = useTechIcon();
  const rowRef = useRef<HTMLDivElement>(null);
  const moreRef = useRef<HTMLSpanElement>(null);

  const icons = useMemo(() => {
    const seen = new Set<string>();
    return technologies.flatMap((tech) => {
      const icon = iconFor(tech);
      if (!icon || seen.has(icon)) return [];
      seen.add(icon);
      return [{ name: tech, icon }];
    });
  }, [iconFor, technologies]);

  const baseLimit = limit ? Math.min(icons.length, limit) : icons.length;
  const [fittingCount, setFittingCount] = useState(baseLimit);

  useLayoutEffect(() => {
    if (!singleLine || fit) {
      setFittingCount(baseLimit);
      return;
    }
    const row = rowRef.current;
    if (!row || baseLimit === 0) {
      setFittingCount(baseLimit);
      return;
    }

    const update = () => {
      const rowWidth = row.clientWidth;
      if (rowWidth <= 0) return;

      const firstIcon = row.querySelector("img");
      const iconSize = firstIcon ? firstIcon.offsetWidth : 18;
      if (iconSize <= 0) return;

      const gap = parseFloat(getComputedStyle(row).columnGap) || 8;
      const moreWidth = moreRef.current?.offsetWidth || 24;

      const needsLimitBadge = icons.length > baseLimit;
      const fullWidth =
        baseLimit * iconSize +
        Math.max(0, baseLimit - 1) * gap +
        (needsLimitBadge ? gap + moreWidth : 0);

      if (fullWidth <= rowWidth + 0.5) {
        setFittingCount(baseLimit);
        return;
      }

      const available = rowWidth - gap - moreWidth;
      const maxFit = Math.floor((available + gap) / (iconSize + gap));
      setFittingCount(Math.max(1, Math.min(maxFit, baseLimit - 1)));
    };

    update();
    const observer = new ResizeObserver(update);
    observer.observe(row);
    return () => observer.disconnect();
  }, [baseLimit, fit, icons.length, singleLine]);

  if (icons.length === 0) return null;

  const visibleCount = singleLine && !fit ? Math.min(fittingCount, baseLimit) : baseLimit;
  const shown = icons.slice(0, visibleCount);
  const hiddenIcons = icons.slice(visibleCount);
  const hidden = hiddenIcons.length;

  return (
    <div
      ref={rowRef}
      className={cn(
        "relative flex items-center",
        fit
          ? "flex-nowrap gap-x-1.5 sm:gap-x-2"
          : singleLine
            ? "w-full min-w-0 flex-nowrap gap-x-2 overflow-x-clip xl:gap-x-2.5"
            : "flex-wrap gap-x-2 gap-y-1.5 xl:gap-x-2.5",
        className,
      )}
    >
      {shown.map(({ name, icon }) => (
        <img
          key={name}
          src={icon}
          alt={name}
          title={name}
          loading="lazy"
          decoding="async"
          draggable={false}
          // Scales with the viewport; a thin light edge keeps black logos (Express, Next.js) visible on the dark theme
          className={cn(
            "object-contain drop-shadow-md dark:drop-shadow-[0_0_1.5px_rgba(255,255,255,0.85)]",
            fit
              ? "aspect-square h-auto min-w-0 shrink grow-0 basis-4 sm:basis-[18px]"
              : "h-3.5 w-3.5 shrink-0 sm:h-4 sm:w-4 xl:h-[18px] xl:w-[18px]",
          )}
        />
      ))}
      {hidden > 0 && (
        <span
          title={hiddenIcons.map((i) => i.name).join(", ")}
          className="shrink-0 whitespace-nowrap text-[11px] font-medium tabular-nums text-muted-foreground/80"
        >
          +{hidden}
        </span>
      )}
      {singleLine && !fit && (
        <span
          ref={moreRef}
          aria-hidden
          className="pointer-events-none invisible absolute left-0 top-0 shrink-0 whitespace-nowrap text-[11px] font-medium tabular-nums"
        >
          +{icons.length}
        </span>
      )}
    </div>
  );
}
