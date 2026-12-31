import { createContext } from "preact";
import { useContext, useEffect, useMemo, useState } from "preact/hooks";
import { PanelLeft } from "lucide-react";
import { cva, type VariantProps } from "class-variance-authority";
import type { ComponentChildren, ComponentProps, CSSProperties } from "preact";
import { cn } from "@/lib/utils";

// ---------------------------------------------------------------------------
//  Collapsible icon sidebar.
//
//  `collapsible="icon"` (the default here) shrinks to a 3.5rem rail and swaps
//  every label for a CSS tooltip. State persists in localStorage and can also
//  be toggled with Ctrl/Cmd-B. No portal, no outside-click listeners.
// ---------------------------------------------------------------------------

const STORAGE_KEY = "esp32fan.sidebar_state";
const WIDTH_FULL = "16rem";   // 256px expanded
const WIDTH_ICON = "4.75rem"; // 76px collapsed icon rail

interface SidebarCtx {
  state: "expanded" | "collapsed";
  open: boolean;
  setOpen: (v: boolean) => void;
  toggle: () => void;
}

const Ctx = createContext<SidebarCtx>({ state: "expanded", open: true, setOpen: () => {}, toggle: () => {} });

export function useSidebar() {
  return useContext(Ctx);
}

function readStored(): boolean {
  try {
    const v = localStorage.getItem(STORAGE_KEY);
    if (v === "collapsed") return false;
    if (v === "expanded") return true;
  } catch {
    /* storage disabled - just default to expanded */
  }
  return true;
}

export function SidebarProvider({
  children,
  className,
  style,
}: {
  children: ComponentChildren;
  className?: string;
  style?: CSSProperties;
}) {
  const [open, setOpen] = useState<boolean>(readStored);

  const toggle = () => {
    setOpen((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(STORAGE_KEY, next ? "expanded" : "collapsed");
      } catch {
        /* ignore */
      }
      return next;
    });
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === "b" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        toggle();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const value = useMemo<SidebarCtx>(
    () => ({ state: open ? "expanded" : "collapsed", open, setOpen, toggle }),
    [open]
  );

  return (
    <Ctx.Provider value={value}>
      <div
        style={
          {
            "--sidebar-width": WIDTH_FULL,
            "--sidebar-width-icon": WIDTH_ICON,
            ...style,
          } as CSSProperties
        }
        className={cn("group/sidebar-wrapper flex min-h-svh w-full", className)}
      >
        {children}
      </div>
    </Ctx.Provider>
  );
}

export function Sidebar({ className, children }: ComponentProps<"aside">) {
  const { state } = useSidebar();
  const collapsed = state === "collapsed";
  return (
    <aside
      data-state={state}
      className={cn(
        "group/sidebar sticky top-0 z-30 flex h-svh shrink-0 flex-col border-r border-white/[0.07] bg-[#0c0c0f] transition-[width] duration-200 ease-out",
        collapsed ? "w-[var(--sidebar-width-icon)]" : "w-[var(--sidebar-width)]",
        className
      )}
    >
      {children}
    </aside>
  );
}

export function SidebarHeader({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn("flex h-16 items-center gap-2 border-b border-white/[0.07] px-3", className)} {...props} />;
}

export function SidebarContent({ className, ...props }: ComponentProps<"div">) {
  return (
    <div className={cn("flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto py-3 scrollbar-thin", className)} {...props} />
  );
}

export function SidebarFooter({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn("mt-auto border-t p-2", className)} {...props} />;
}

export function SidebarGroup({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn("relative flex w-full min-w-0 flex-col px-2", className)} {...props} />;
}

export function SidebarGroupLabel({ className, ...props }: ComponentProps<"div">) {
  const { state } = useSidebar();
  if (state === "collapsed") return null;
  return (
    <div
      className={cn(
        "flex h-7 shrink-0 items-center rounded-md px-2 text-[0.7rem] font-semibold uppercase tracking-wider text-muted-foreground",
        className
      )}
      {...props}
    />
  );
}

export function SidebarMenu({ className, ...props }: ComponentProps<"ul">) {
  return <ul className={cn("group/menu flex w-full min-w-0 flex-col gap-0.5", className)} {...props} />;
}

export function SidebarMenuItem({ className, ...props }: ComponentProps<"li">) {
  return <li className={cn("relative flex w-full min-w-0 items-center", className)} {...props} />;
}

const menuVariants = cva(
  "peer/menu-button group/menu-button relative flex h-11 w-full items-center gap-2.5 overflow-hidden rounded-lg px-3 text-sm outline-none transition-colors text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-100 focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 [&>svg]:size-4 [&>svg]:shrink-0 data-[active=true]:bg-primary/10 data-[active=true]:font-medium data-[active=true]:text-primary",
  {
    variants: {
      variant: { default: "", outline: "bg-background shadow-[0_0_0_1px_hsl(var(--border))]" },
      size: { default: "h-9 text-sm", sm: "h-7 text-xs", lg: "h-11" },
    },
    defaultVariants: { variant: "default", size: "default" },
  }
);

export interface SidebarMenuButtonProps
  extends ComponentProps<"button">,
    VariantProps<typeof menuVariants> {
  isActive?: boolean;
  /** Shown as a CSS tooltip while the rail is collapsed. */
  tooltip?: string;
}

export function SidebarMenuButton({
  className,
  variant,
  size,
  isActive = false,
  tooltip,
  children,
  ...props
}: SidebarMenuButtonProps) {
  const { state } = useSidebar();
  const collapsed = state === "collapsed";

  const button = (
    <button
      type="button"
      data-sidebar="menu-button"
      data-size={size}
      data-active={isActive ? "true" : undefined}
      className={cn(
        menuVariants({ variant, size }),
        collapsed && "justify-center px-0 [&>span]:hidden",
        className
      )}
      {...props}
    >
      {children}
    </button>
  );

  if (!tooltip || !collapsed) return button;

  return (
    <span className="group/tip relative inline-flex w-full">
      {button}
      <span
        role="tooltip"
        className="pointer-events-none absolute left-full top-1/2 z-50 ml-2 -translate-y-1/2 whitespace-nowrap rounded-md border bg-popover px-2 py-1 text-xs text-popover-foreground opacity-0 shadow-md transition-opacity group-hover/tip:opacity-100 group-focus-within/tip:opacity-100"
      >
        {tooltip}
      </span>
    </span>
  );
}

export function SidebarTrigger({ className, ...props }: ComponentProps<"button">) {
  const { toggle } = useSidebar();
  return (
    <button
      type="button"
      onClick={toggle}
      aria-label="Toggle sidebar"
      title="Toggle sidebar (Ctrl/Cmd-B)"
      className={cn(
        "inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
        className
      )}
      {...props}
    >
      <PanelLeft className="h-4 w-4" />
    </button>
  );
}

export function SidebarInset({ className, ...props }: ComponentProps<"main">) {
  return <main className={cn("flex min-w-0 flex-1 flex-col bg-background", className)} {...props} />;
}
