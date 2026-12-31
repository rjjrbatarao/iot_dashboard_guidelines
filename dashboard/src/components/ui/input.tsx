import type { ComponentProps } from "preact";
import { cn } from "@/lib/utils";

/**
 * Preact's `TargetedEvent` narrows `currentTarget`, but React-style handlers
 * read `e.target`. This narrows both to the concrete element.
 */
export type InputChangeEvent = Event & {
  target: HTMLInputElement;
  currentTarget: HTMLInputElement;
};

/**
 * Preact models <input> as a discriminated union keyed on `type`, which cannot
 * be spread onto a JSX element, and its generic `onChange` hands back an
 * untyped EventTarget. So: narrow the two props this app actually relies on,
 * and cast once at the JSX boundary - every call site stays fully type-checked.
 */
export interface InputProps extends Omit<ComponentProps<"input">, "type" | "onChange"> {
  type?: string;
  onChange?: (event: InputChangeEvent) => void;
}

export function Input({ className, type = "text", ...props }: InputProps) {
  return (
    <input
      type={type}
      className={cn(
        "flex h-9 w-full rounded-md border border-input bg-background/60 px-3 py-1 text-sm shadow-sm transition-colors file:border-0 file:bg-transparent file:text-sm file:font-medium placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50",
        className
      )}
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      {...(props as any)}
    />
  );
}
