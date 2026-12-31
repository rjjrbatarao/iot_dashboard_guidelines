import type { ComponentChildren } from "preact";
import { cn } from "@/lib/utils";

export interface TooltipProps {
  content: ComponentChildren;
  children: ComponentChildren;
  side?: "top" | "right" | "bottom" | "left";
  className?: string;
}

const SIDE: Record<NonNullable<TooltipProps["side"]>, string> = {
  right: "left-full top-1/2 ml-2 -translate-y-1/2",
  left: "right-full top-1/2 mr-2 -translate-y-1/2",
  top: "bottom-full left-1/2 mb-2 -translate-x-1/2",
  bottom: "top-full left-1/2 mt-2 -translate-x-1/2",
};

/** Pure-CSS tooltip: no portal, no listeners, nothing to hydrate. */
export function Tooltip({ content, children, side = "right", className }: TooltipProps) {
  return (
    <span className={cn("group/tip relative inline-flex", className)}>
      {children}
      <span
        role="tooltip"
        className={cn(
          "pointer-events-none absolute z-50 whitespace-nowrap rounded-md border bg-popover px-2 py-1 text-xs text-popover-foreground opacity-0 shadow-md transition-opacity duration-150 group-hover/tip:opacity-100 group-focus-within/tip:opacity-100",
          SIDE[side]
        )}
      >
        {content}
      </span>
    </span>
  );
}
