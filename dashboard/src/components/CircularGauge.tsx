import { cn } from "@/lib/utils";

export interface CircularGaugeProps {
  /** Big number in the middle. */
  value: number | null;
  unit: string;
  label: string;
  /** Gauge sweep is mapped onto [min, max]. */
  min: number;
  max: number;
  /** Optional setpoint marker drawn on the ring. */
  setpoint?: number | null;
  /** 0..1 - when provided it overrides the min/max mapping (used for %RH). */
  fraction?: number | null;
  size?: number;
  thickness?: number;
  /**
   * `temperature` and `humidity` are the fixed metric colours from the theme
   * guide (teal-300 / blue-300) so a metric looks the same everywhere.
   */
  tone?: "primary" | "temperature" | "humidity" | "success" | "warning" | "destructive";
  caption?: string;
  alarm?: boolean;
  className?: string;
}

const TONE_STROKE: Record<NonNullable<CircularGaugeProps["tone"]>, string> = {
  primary: "hsl(var(--primary))",
  temperature: "#2dd4bf",   // teal-300
  humidity: "#60a5fa",      // blue-300
  success: "hsl(var(--success))",
  warning: "hsl(var(--warning))",
  destructive: "hsl(var(--destructive))",
};

/**
 * Circular progress card used for the live temperature / humidity readout.
 * Pure SVG - no chart library - so it stays tiny on the controller's flash budget.
 */
export function CircularGauge({
  value,
  unit,
  label,
  min,
  max,
  setpoint = null,
  fraction = null,
  size = 168,
  thickness = 12,
  tone = "primary",
  caption,
  alarm = false,
  className,
}: CircularGaugeProps) {
  const r = (size - thickness) / 2;
  const circumference = 2 * Math.PI * r;
  const cx = size / 2;

  let pct: number;
  if (fraction != null) pct = Math.max(0, Math.min(1, fraction));
  else if (value == null) pct = 0;
  else pct = Math.max(0, Math.min(1, (value - min) / Math.max(0.0001, max - min)));

  const dash = circumference * pct;
  const stroke = value == null ? "hsl(var(--muted-foreground) / 0.35)" : TONE_STROKE[tone];

  // Setpoint marker position on the ring (0deg = 12 o'clock, clockwise).
  let markerAngle: number | null = null;
  if (setpoint != null && Number.isFinite(setpoint)) {
    const sp = Math.max(0, Math.min(1, (setpoint - min) / Math.max(0.0001, max - min)));
    markerAngle = sp * 360 - 90;
  }

  const display =
    value == null || !Number.isFinite(value)
      ? "--"
      : Math.abs(value) >= 100
        ? value.toFixed(0)
        : value.toFixed(1);

  return (
    <div className={cn("flex flex-col items-center gap-3", className)}>
      <div className={cn("relative", alarm && "rounded-full animate-pulse-ring")}>
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90" role="img" aria-label={`${label} ${display} ${unit}`}>
          {/* track */}
          <circle
            cx={cx}
            cy={cx}
            r={r}
            fill="none"
            stroke="hsl(var(--muted))"
            strokeWidth={thickness}
            strokeLinecap="round"
          />
          {/* progress */}
          <circle
            cx={cx}
            cy={cx}
            r={r}
            fill="none"
            stroke={stroke}
            strokeWidth={thickness}
            strokeLinecap="round"
            strokeDasharray={`${dash} ${circumference - dash}`}
            className="transition-[stroke-dasharray,stroke] duration-700 ease-out"
          />
          {markerAngle != null && (
            <g transform={`rotate(${markerAngle + 90} ${cx} ${cx})`}>
              <line
                x1={cx}
                y1={thickness / 2 - 3}
                x2={cx}
                y2={thickness / 2 + 3}
                stroke="hsl(var(--foreground))"
                strokeWidth={2.5}
                strokeLinecap="round"
                opacity={0.85}
              />
            </g>
          )}
        </svg>

        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className="tabular-nums text-3xl font-semibold leading-none tracking-tight">{display}</span>
          <span className="mt-1 text-xs font-medium text-muted-foreground">{unit}</span>
        </div>
      </div>

      <div className="flex flex-col items-center gap-0.5 text-center">
        <span className="text-sm font-medium">{label}</span>
        {caption && <span className="text-xs text-muted-foreground">{caption}</span>}
      </div>
    </div>
  );
}

/** Small inline ring used inside tables / relay rows. */
export function MiniRing({ pct, tone = "primary", size = 22 }: { pct: number; tone?: keyof typeof TONE_STROKE; size?: number }) {
  const t = 3;
  const r = (size - t) / 2;
  const c = 2 * Math.PI * r;
  const p = Math.max(0, Math.min(1, pct));
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="hsl(var(--muted))" strokeWidth={t} />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke={TONE_STROKE[tone]}
        strokeWidth={t}
        strokeLinecap="round"
        strokeDasharray={`${c * p} ${c - c * p}`}
        className="transition-[stroke-dasharray] duration-500"
      />
    </svg>
  );
}
