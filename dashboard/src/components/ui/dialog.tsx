import { createContext } from "preact";
import { useContext, useEffect } from "preact/hooks";
import { X } from "lucide-react";
import type { ComponentChildren, ComponentProps } from "preact";
import { cn } from "@/lib/utils";

interface DialogCtx {
  close: () => void;
}

const Ctx = createContext<DialogCtx>({ close: () => {} });

export interface DialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children?: ComponentChildren;
}

export function Dialog({ open, onOpenChange, children }: DialogProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onOpenChange(false);
    };
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onOpenChange]);

  if (!open) return null;
  return (
    <Ctx.Provider value={{ close: () => onOpenChange(false) }}>
      <div className="fixed inset-0 z-[90] flex items-center justify-center overflow-y-auto bg-black/70 p-4">
        {children}
      </div>
    </Ctx.Provider>
  );
}

export function DialogContent({ className, children, ...props }: ComponentProps<"div">) {
  const { close } = useContext(Ctx);
  return (
    <div
      role="dialog"
      aria-modal="true"
      className={cn("relative z-10 grid w-full max-w-lg gap-4 rounded-xl border bg-[#111114] p-6 shadow-2xl", className)}
      {...props}
    >
      {children}
      <button
        type="button"
        onClick={close}
        aria-label="Close"
        className="absolute right-4 top-4 rounded-sm opacity-70 transition-opacity hover:opacity-100 focus:outline-none focus:ring-2 focus:ring-ring"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}

export function DialogHeader({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn("flex flex-col space-y-1.5 pr-8 text-center sm:text-left", className)} {...props} />;
}

export function DialogFooter({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn("flex flex-col-reverse gap-2 sm:flex-row sm:justify-end", className)} {...props} />;
}

export function DialogTitle({ className, ...props }: ComponentProps<"h2">) {
  return <h2 className={cn("text-lg font-semibold leading-none tracking-tight", className)} {...props} />;
}

export function DialogDescription({ className, ...props }: ComponentProps<"p">) {
  return <p className={cn("text-sm text-muted-foreground", className)} {...props} />;
}
