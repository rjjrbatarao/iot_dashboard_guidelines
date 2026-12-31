import { useEffect, useRef, useState } from "preact/hooks";
import { toast } from "@/components/ui/sonner";
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  FileUp,
  Loader2,
  RefreshCw,
  Upload,
  XCircle,
} from "lucide-react";
import {
  api,
  ApiError,
  getToken,
  uploadFirmware,
  type OtaInfo,
  type OtaResult,
} from "@/lib/api";
import { cn, humanBytes } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

type Phase = "idle" | "uploading" | "rebooting" | "done" | "error";

function ProgressBar({ percent, tone }: { percent: number; tone: "active" | "done" | "bad" }) {
  return (
    <div className="h-2.5 w-full overflow-hidden rounded-full bg-white/[0.07]" aria-hidden="true">
      <div
        className={cn(
          "h-full rounded-full transition-[width] duration-200",
          tone === "active" && "bg-primary",
          tone === "done" && "bg-[hsl(var(--success))]",
          tone === "bad" && "bg-destructive"
        )}
        style={{ width: `${Math.max(0, Math.min(100, percent))}%` }}
      />
    </div>
  );
}

export default function Update() {
  const [info, setInfo] = useState<OtaInfo | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  const [sent, setSent] = useState(0);
  const [total, setTotal] = useState(0);
  const [result, setResult] = useState<OtaResult | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const loadInfo = async () => {
    try {
      setInfo(await api.otaInfo());
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Could not read the controller version");
    }
  };

  useEffect(() => {
    void loadInfo();
  }, []);

  const busy = phase === "uploading" || phase === "rebooting";
  const percent = total > 0 ? (sent / total) * 100 : 0;
  const tooBig = file !== null && info !== null && file.size > info.device.freeSketchSpace;

  const pick = (next: File | null | undefined) => {
    if (!next || busy) return;
    setFile(next);
    setPhase("idle");
    setResult(null);
    setSent(0);
    setTotal(next.size);
  };

  const start = async () => {
    if (!file || tooBig || !info || info.otaSupported === false) return;
    setConfirmOpen(false);
    setPhase("uploading");
    setSent(0);
    setTotal(file.size);
    setResult(null);

    try {
      const uploaded = await uploadFirmware(file, (bytes, size) => {
        setSent(bytes);
        setTotal(size);
      });
      setResult(uploaded);
      setPhase("rebooting");
      toast.success("Firmware uploaded — the controller is restarting");
      // The controller answers its reboot response before it actually comes back.
      window.setTimeout(() => void waitForDevice(), 4000);
    } catch (e) {
      const message = e instanceof ApiError ? e.message : "The update could not be completed";
      setPhase("error");
      setResult({ ok: false, error: message });
      toast.error(message);
    }
  };

  const waitForDevice = async () => {
    for (let attempt = 0; attempt < 40; attempt++) {
      try {
        const token = getToken();
        const response = await fetch("/api/session", {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
          cache: "no-store",
        });
        if (response.ok) {
          setPhase("done");
          toast.success("Update complete — the controller is back online");
          void loadInfo();
          return;
        }
      } catch {
        // The controller is still restarting.
      }
      await new Promise((resolve) => window.setTimeout(resolve, 1500));
    }
    setPhase("error");
    setResult({ ok: false, error: "The controller did not come back online. Check its power and serial connection." });
  };

  const phaseLabel =
    phase === "uploading"
      ? "Uploading firmware…"
      : phase === "rebooting"
        ? "Firmware uploaded. Restarting the controller…"
        : phase === "done"
          ? "Update complete"
          : phase === "error"
            ? "Update needs attention"
            : "Ready to update";

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <Card className="border-white/[0.08] bg-card/80 shadow-glow">
        <CardHeader className="flex flex-row items-start justify-between space-y-0">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <Cpu className="h-4 w-4 text-zinc-500" />
              Current firmware
            </CardTitle>
            <CardDescription>The version running on this controller right now.</CardDescription>
          </div>
          <Button variant="ghost" size="icon" onClick={() => void loadInfo()} disabled={busy} title="Check firmware version again">
            <RefreshCw className="h-4 w-4" />
          </Button>
        </CardHeader>
        <CardContent>
          <div className="font-mono text-3xl font-semibold tracking-tight text-teal-300">
            {info ? `v${info.device.version}` : "Reading…"}
          </div>
          <p className="mt-2 text-sm text-zinc-500">
            {info ? `Controller image size: ${humanBytes(info.device.sketchSize)}` : "Checking the controller…"}
          </p>
        </CardContent>
      </Card>

      <div className="flex items-start gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4">
        <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" />
        <div className="space-y-1 text-sm">
          <p className="font-medium text-amber-300">Keep the power connected</p>
          <p className="text-amber-200/80">
            Do not turn off or unplug the controller during the upload or while it restarts. Your settings will be kept.
          </p>
        </div>
      </div>

      <Card className="border-white/[0.08] bg-card/80">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <FileUp className="h-4 w-4" />
            Install a firmware update
          </CardTitle>
          <CardDescription>
            Choose the <code className="font-mono text-xs">.ino.bin</code> firmware file. Do not choose the merged flash image.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <div
            role="button"
            tabIndex={busy ? -1 : 0}
            onKeyDown={(e) => {
              if (!busy && (e.key === "Enter" || e.key === " ")) {
                e.preventDefault();
                inputRef.current?.click();
              }
            }}
            onDragOver={(e) => {
              e.preventDefault();
              if (!busy) setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              pick(e.dataTransfer?.files?.[0]);
            }}
            onClick={(e) => {
              if (e.target === inputRef.current) return;
              if (!busy) inputRef.current?.click();
            }}
            className={cn(
              "flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed p-8 text-center transition-colors",
              dragOver ? "border-primary bg-primary/5" : "border-white/[0.12] hover:border-white/[0.2]",
              busy && "pointer-events-none opacity-50"
            )}
          >
            <Upload className="h-7 w-7 text-zinc-500" />
            <div className="text-sm font-medium">
              {file ? file.name : "Choose a firmware file, or drop it here"}
            </div>
            <div className="text-xs text-zinc-500">
              {file ? `${humanBytes(file.size)} · click to choose a different file` : "Firmware files end in .bin"}
            </div>
            <input
              ref={inputRef}
              type="file"
              accept=".bin"
              className="hidden"
              onChange={(e) => {
                pick((e.target as HTMLInputElement).files?.[0]);
                e.currentTarget.value = "";
              }}
            />
          </div>

          {tooBig && (
            <div className="flex items-start gap-2 rounded-xl border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive">
              <XCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                This file is {humanBytes(file!.size)}, but there is not enough room for it on the controller. Choose a smaller firmware image.
              </span>
            </div>
          )}

          {info?.otaSupported === false && (
            <div className="flex items-start gap-2 rounded-xl border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive">
              <XCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>Over-the-air updates are not available with this controller’s flash layout.</span>
            </div>
          )}

          {(phase === "uploading" || phase === "rebooting" || phase === "done") && (
            <div className="space-y-2 rounded-xl border border-white/[0.07] p-4">
              <div className="flex items-center justify-between gap-3 text-sm">
                <span className="flex items-center gap-2 text-zinc-300">
                  {phase === "done" ? (
                    <CheckCircle2 className="h-4 w-4 text-[hsl(var(--success))]" />
                  ) : (
                    <Loader2 className="h-4 w-4 animate-spin text-primary" />
                  )}
                  {phaseLabel}
                </span>
                <span className="font-mono text-xs tabular-nums text-zinc-500">
                  {Math.round(phase === "done" ? 100 : percent)}%
                </span>
              </div>
              <ProgressBar percent={phase === "done" ? 100 : percent} tone={phase === "done" ? "done" : "active"} />
              <p className="text-xs text-zinc-500">
                {phase === "rebooting"
                  ? "The upload is finished. Please wait while the controller comes back online."
                  : phase === "done"
                    ? "The controller is online and running the updated firmware."
                    : `${humanBytes(sent)} of ${humanBytes(total)} uploaded`}
              </p>
            </div>
          )}

          {phase === "error" && result?.error && (
            <div className="flex items-start gap-2 rounded-xl border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive">
              <XCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{result.error}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <Button
              onClick={() => setConfirmOpen(true)}
              disabled={!file || busy || tooBig || !info || info.otaSupported === false}
            >
              <Upload className="h-4 w-4" />
              {phase === "error" ? "Try the update again" : "Install update"}
            </Button>
            <span className="text-xs text-zinc-500">{phaseLabel}</span>
          </div>
        </CardContent>
      </Card>

      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-amber-400" />
              Install this firmware update?
            </DialogTitle>
            <DialogDescription>
              The controller will replace its firmware and restart. Keep the power connected and do not close this page during the update.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmOpen(false)}>
              Cancel
            </Button>
            <Button onClick={() => void start()}>
              <Upload className="h-4 w-4" />
              Continue with update
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
