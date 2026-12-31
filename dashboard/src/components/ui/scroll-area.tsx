import type { ComponentProps } from "preact";
import { cn } from "@/lib/utils";

/** Plain overflow container - the CSS scrollbar styling lives in index.css. */
export function ScrollArea({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn("relative overflow-auto scrollbar-thin", className)} {...props} />;
}
