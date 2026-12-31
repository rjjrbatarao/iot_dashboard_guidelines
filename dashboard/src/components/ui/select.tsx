import { ChevronDown } from "lucide-react";
import type { ComponentProps } from "preact";
import { cn } from "@/lib/utils";

export interface SelectOption {
  value: string;
  label: string;
}

export type SelectProps = Omit<ComponentProps<"select">, "onChange"> & {
  value: string;
  onValueChange: (value: string) => void;
  options: SelectOption[];
};

/**
 * A styled native <select>. Zero JS beyond the wrapper, native keyboard and
 * mobile picker behaviour, and it costs a fraction of a headless listbox.
 */
export function Select({ value, onValueChange, options, className, disabled, ...props }: SelectProps) {
  return (
    <div className="relative">
      <select
        value={value}
        disabled={disabled}
        onChange={(e) => onValueChange((e.target as HTMLSelectElement).value)}
        className={cn(
          "flex h-9 w-full appearance-none rounded-md border border-input bg-background/60 px-3 py-1 pr-8 text-sm shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50",
          className
        )}
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        {...(props as any)}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value} className="bg-card text-foreground">
            {o.label}
          </option>
        ))}
      </select>
      <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 opacity-50" />
    </div>
  );
}
