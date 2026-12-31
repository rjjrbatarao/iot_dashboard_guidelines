import { useEffect, useState } from "preact/hooks";
import { AlertTriangle, CheckCircle2, Info, X } from "lucide-react";
import { cn } from "@/lib/utils";

// ---------------------------------------------------------------------------
//  A ~1 KB stand-in for sonner. Same call shape (toast.success/error/info),
//  so every page keeps its existing imports, but with no React dependency and
//  no portal machinery - which matters when the bundle ships from 166 KB of
//  Controller flash.
// ---------------------------------------------------------------------------

export type ToastTone = "success" | "error" | "info" | "default";

interface ToastItem {
  id: number;
  message: string;
  tone: ToastTone;
}

let items: ToastItem[] = [];
let seq = 0;
const listeners = new Set<() => void>();

function emit() {
  for (const l of listeners) l();
}

function push(message: string, tone: ToastTone) {
  const id = ++seq;
  items = [...items.slice(-3), { id, message, tone }];
  emit();
  window.setTimeout(() => {
    items = items.filter((t) => t.id !== id);
    emit();
  }, 4200);
}

export const toast = {
  success: (message: string) => push(message, "success"),
  error: (message: string) => push(message, "error"),
  info: (message: string) => push(message, "info"),
  message: (message: string) => push(message, "default"),
};

const TONE: Record<ToastTone, { icon: typeof Info; ring: string; text: string }> = {
  success: { icon: CheckCircle2, ring: "border-[hsl(var(--success))]/50", text: "text-[hsl(var(--success))]" },
  error: { icon: AlertTriangle, ring: "border-destructive/50", text: "text-destructive" },
  info: { icon: Info, ring: "border-primary/50", text: "text-primary" },
  default: { icon: Info, ring: "border-border", text: "text-foreground" },
};

export function Toaster() {
  const [, force] = useState(0);

  useEffect(() => {
    const l = () => force((n) => n + 1);
    listeners.add(l);
    return () => {
      listeners.delete(l);
    };
  }, []);

  if (!items.length) return null;

  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed bottom-4 right-4 z-[100] flex w-[min(28rem,calc(100vw-2rem))] flex-col gap-2"
    >
      {items.map((t) => {
        const tone = TONE[t.tone];
        const Icon = tone.icon;
        return (
          <div
            key={t.id}
            className={cn(
              "pointer-events-auto flex items-start gap-2.5 rounded-xl border bg-[#111114]/90 px-3.5 py-3 text-sm shadow-lg backdrop-blur",
              tone.ring
            )}
          >
            <Icon className={cn("mt-0.5 h-4 w-4 shrink-0", tone.text)} />
            <span className="flex-1 break-words leading-snug">{t.message}</span>
            <button
              type="button"
              aria-label="Dismiss"
              onClick={() => {
                items = items.filter((x) => x.id !== t.id);
                emit();
              }}
              className="shrink-0 rounded-sm opacity-60 transition-opacity hover:opacity-100"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
