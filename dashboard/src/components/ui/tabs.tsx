import { createContext } from "preact";
import { useContext, useMemo, useState } from "preact/hooks";
import type { ComponentChildren, ComponentProps } from "preact";
import { cn } from "@/lib/utils";

interface TabsCtx {
  value: string;
  setValue: (v: string) => void;
}

const Ctx = createContext<TabsCtx>({ value: "", setValue: () => {} });

export interface TabsProps {
  defaultValue?: string;
  value?: string;
  onValueChange?: (v: string) => void;
  className?: string;
  children?: ComponentChildren;
}

export function Tabs({ defaultValue = "", value, onValueChange, className, children }: TabsProps) {
  const [internal, setInternal] = useState(defaultValue);
  const current = value ?? internal;
  const ctx = useMemo<TabsCtx>(
    () => ({
      value: current,
      setValue: (v: string) => {
        if (value === undefined) setInternal(v);
        onValueChange?.(v);
      },
    }),
    [current, value, onValueChange]
  );
  return (
    <Ctx.Provider value={ctx}>
      <div className={className}>{children}</div>
    </Ctx.Provider>
  );
}

export function TabsList({ className, ...props }: ComponentProps<"div">) {
  return (
    <div role="tablist" className={cn("inline-flex h-9 items-center justify-center rounded-lg bg-muted p-1 text-muted-foreground", className)} {...props} />
  );
}

export type TabsTriggerProps = ComponentProps<"button"> & { value: string };

export function TabsTrigger({ value, className, children, ...props }: TabsTriggerProps) {
  const { value: current, setValue } = useContext(Ctx);
  const active = current === value;
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      data-state={active ? "active" : "inactive"}
      onClick={() => setValue(value)}
      className={cn(
        "inline-flex items-center justify-center whitespace-nowrap rounded-md px-3 py-1 text-sm font-medium ring-offset-background transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 data-[state=active]:bg-background data-[state=active]:text-foreground data-[state=active]:shadow",
        className
      )}
      {...props}
    >
      {children}
    </button>
  );
}

export type TabsContentProps = ComponentProps<"div"> & { value: string };

export function TabsContent({ value, className, children, ...props }: TabsContentProps) {
  const { value: current } = useContext(Ctx);
  if (current !== value) return null;
  return (
    <div role="tabpanel" data-state="active" className={cn("mt-4", className)} {...props}>
      {children}
    </div>
  );
}
