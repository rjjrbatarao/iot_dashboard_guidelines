# Luckfox IoT — UI, Frontend Theme & Backend Guidelines

This document describes the current dashboard so another project can reproduce the same visual language and implementation conventions with high consistency.

## 1. Design intent

The dashboard is a **dark-first, industrial IoT operations interface**:

- Near-black backgrounds with subtle zinc borders
- Teal primary accent and restrained glow effects
- Compact, data-dense cards and tables
- Strong semantic colors for measurements and status
- Rounded cards, controls, alerts, and dialogs
- Responsive sidebar layout with a collapsible icon rail
- Dark mode is always enabled; there is no light-theme toggle in the current UI

## 2. Frontend stack

| Area | Current implementation |
|---|---|
| UI framework | React 19 + TypeScript |
| Build tool | Vite 6 |
| Styling | Tailwind CSS 3.4 with CSS variables |
| Component style | shadcn **new-york** style, Radix primitives |
| Icons | `lucide-react` |
| Class merging | `clsx` + `tailwind-merge` through `cn()` |
| Button variants | `class-variance-authority` |
| Charts | Custom SVG line charts and sparklines; no chart library required |
| Path alias | `@/` maps to `web/src/` |
| Backend | Go 1.26.1 HTTP server with embedded `web/dist` frontend |

Important configuration files:

- `web/tailwind.config.js`
- `web/src/index.css`
- `web/components.json`
- `web/vite.config.ts`
- `web/src/lib/utils.ts`

## 3. Color palette

### 3.1 Core CSS variables

The approximate hex values below are provided for reference; the authoritative values are the HSL CSS variables.

| Token | HSL value | Approx. hex | Intended use |
|---|---:|---:|---|
| `--background` | `240 10% 3.9%` | `#09090b` | Main page background |
| `--foreground` | `0 0% 98%` | `#fafafa` | Primary text |
| `--card` | `240 8% 6%` | `#0e0e11` | Card surfaces |
| `--card-foreground` | `0 0% 98%` | `#fafafa` | Card text |
| `--primary` | `166 76% 45%` | `#1ccaa1` | Teal accent, active states, buttons |
| `--primary-foreground` | `166 80% 8%` | `#04251d` | Text on primary buttons |
| `--secondary` | `240 5% 12%` | `#1d1d20` | Secondary surfaces |
| `--secondary-foreground` | `0 0% 98%` | `#fafafa` | Secondary text |
| `--muted` | `240 5% 12%` | `#1d1d20` | Muted surfaces |
| `--muted-foreground` | `240 5% 64.9%` | `#a1a1aa` | Secondary/descriptive text |
| `--accent` | `240 5% 15%` | `#242428` | Hover/accent surfaces |
| `--accent-foreground` | `0 0% 98%` | `#fafafa` | Accent text |
| `--destructive` | `0 72% 51%` | `#dc2828` | Errors and destructive actions |
| `--destructive-foreground` | `0 0% 98%` | `#fafafa` | Destructive button text |
| `--border` | `240 5% 16%` | `#27272b` | Default borders |
| `--input` | `240 5% 18%` | `#2c2c30` | Input/select borders |
| `--ring` | `166 76% 45%` | `#1ccaa1` | Focus rings |
| `--radius` | `0.75rem` | `12px` | Base radius token |

### 3.2 Explicit interface colors

| Purpose | Color |
|---|---|
| Sidebar background | `#0c0c0f` |
| Login/page background | `#09090b` |
| Dialog background | `#111114` |
| Chart grid lines | `#27272a` |
| Chart axis labels | `#71717a` |
| Recharts/general chart text | `#a1a1aa` |
| Chart point fill | `#09090b` |
| Selection highlight | `rgba(45, 212, 191, .25)` |
| Primary glow | `0 0 40px rgba(45, 212, 191, 0.08)` |
| Grid pattern lines | `rgba(255,255,255,.025)` |

### 3.3 Measurement colors

Use these consistently for the same metric across cards, charts, tables, and badges.

| Metric | Color | Typical Tailwind text class |
|---|---|---|
| Temperature | `#2dd4bf` | `text-teal-300` |
| Humidity | `#60a5fa` | `text-blue-300` |
| Lux / light | `#fbbf24` | `text-amber-300` |
| CO₂ | `#c4b5fd` | `text-violet-300` |

Additional chart series colors:

```text
#fb7185  rose
#a3e635  lime
```

## 4. Typography, radius, and spacing

### Typography

```js
fontFamily: {
  sans: ["Inter", "ui-sans-serif", "system-ui", "sans-serif"],
  mono: ["IBM Plex Mono", "ui-monospace", "monospace"],
}
```

The current project uses system fallbacks if those fonts are not loaded. For exact replication, load Inter and IBM Plex Mono or use the same fallbacks.

Common text styles:

- Page title: `text-2xl font-semibold tracking-tight`
- Header title: `text-lg font-semibold tracking-tight sm:text-xl`
- Card title: `font-semibold leading-none tracking-tight`
- Description: `text-sm text-muted-foreground`
- Small labels: `text-xs text-zinc-500`
- Micro labels: `text-[10px] uppercase tracking-wider text-zinc-600`
- Monospace values: `font-mono text-xs` or `font-mono text-[11px]`

### Radius

```js
borderRadius: {
  lg: "var(--radius)",
  md: "calc(var(--radius) - 2px)",
  sm: "calc(var(--radius) - 4px)",
}
```

With `--radius: 0.75rem`, this gives approximately:

- `rounded-xl` / `rounded-lg`: 12px
- `rounded-md`: 10px
- `rounded-sm`: 8px

### Spacing rules

- Page vertical rhythm: `space-y-6` (24px)
- Page padding: `p-5 sm:p-8` (20px mobile, 32px desktop)
- Card padding: `p-5` (20px)
- Common gaps: `gap-4` (16px), `gap-6` (24px)
- Table cells: `px-5 py-3`
- Page maximum width: `max-w-[1600px]` centered with `mx-auto`
- Minimum body width: `320px`

## 5. Global application shell

### Sidebar

- Desktop: fixed left sidebar, hidden below `lg`
- Expanded width: `w-64` (256px)
- Collapsed width: `w-[76px]`
- Background: `#0c0c0f`
- Border: `border-r border-white/[0.07]`
- Main content padding transitions between `lg:pl-64` and `lg:pl-[76px]`
- Logo: 36px square, `rounded-xl`, primary background, Activity icon, small emerald status dot
- Navigation buttons: `h-11`, `rounded-lg`, `px-3`, icon + label
- Active navigation: `bg-primary/10 text-primary`
- Inactive navigation: `text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-100`
- Collapsed mode centers icons and uses `title` tooltips
- Mobile uses an overlay drawer with a dark backdrop

Current navigation order:

1. Overview
2. History & export
3. Sensors
4. Calibration
5. Logs
6. Settings
7. System

### Header

- Sticky at top, `z-30`
- Minimum height `min-h-20`
- Background `bg-background/85` with `backdrop-blur-xl`
- Bottom border `border-b border-white/[0.07]`
- Padding `px-5 py-4 sm:px-8`
- Left: page title and subtitle
- Right: IP badge, “Local online” success badge, user avatar/name

### Main content and footer

```text
main: mx-auto max-w-[1600px] p-5 sm:p-8
footer: small zinc text with CPU icon and “Go 1.26.1 · CGO-free build”
```

## 6. Page layout recipes

### Login

- Full-screen `min-h-screen` centered layout
- Background `#09090b` with `.grid-bg`
- Decorative blurred teal and blue circles
- Centered `max-w-md` card
- Card background `#111114]/90`, border, shadow, backdrop blur
- Logo above the form
- Username/password inputs with icons
- Primary full-width submit button
- Default credential note: `admin / admin`

### Overview

1. Page header with live badge, zone badge, title, last-sample time, and actions
2. Amber RS-485 warning alert when disconnected
3. Four metric cards: `sm:grid-cols-2 xl:grid-cols-4`
4. Main chart and right health column: `xl:grid-cols-[minmax(0,1fr)_320px]`
5. Recent samples table

Metric cards use `border-white/[0.08] bg-card/80 shadow-glow`.

### History & export

1. Three summary cards: `md:grid-cols-3`
2. Time-series explorer with zone/range selects and metric tabs
3. Export card and reading log in `xl:grid-cols-[320px_minmax(0,1fr)]`
4. Reading table has a sticky header and thin scrollbar

### Sensors

1. Header with bus status and test/manage actions
2. Modbus summary card
3. Sensor cards in `lg:grid-cols-2`
4. Each sensor card contains four measurement values, interval/lux metadata, errors, and test action

### Calibration

1. Header with reset and save actions
2. Amber factory-calibration warning
3. Four calibration cards in `md:grid-cols-2`
4. **Dashboard offset** and **Dashboard scale** inputs side by side
5. Confirmation modal requiring an acknowledgment checkbox

#### Scale, offset, and Modbus — keep these concepts separate

The dashboard formula is:

```text
calibrated = raw × scale + offset
```

- **Scale** is a dimensionless multiplier; neutral dashboard default `1`.
- **Offset** is added after scaling in the measurement unit (°C, %RH, lux, or ppm); neutral dashboard default `0`.
- Both are software-only adjustments applied to new readings. They do not read or write the transmitter's Modbus calibration registers.
- The PDF's device calibration-value registers are `0x0050`–`0x0054`; see `docs/PROTOCOL.md` for their exact printed ranges and addressing cautions. The PDF does not document a scale/gain register or factory-default calibration-register values.

### Logs

1. Header with refresh and download actions
2. Log storage card with internal/external selector and active file path
3. Recent events table with level filter

### Settings

Sections are cards with icon, title, description, and optional action:

- Acquisition & RS-485
- Sensor devices & zones
- Wi-Fi and Date & time
- Local-first libSQL & storage
- Dashboard security

### System

1. Host header with OS/architecture and device time
2. Four information cards: `sm:grid-cols-2 xl:grid-cols-4`
3. Storage devices and IP/runtime cards in `xl:grid-cols-2`

## 7. Component styling recipes

### Buttons

Base classes:

```text
inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md
text-sm font-medium transition-colors focus-visible:outline-none
focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none
disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0
```

Variants:

| Variant | Classes |
|---|---|
| default | `bg-primary text-primary-foreground shadow-sm hover:bg-primary/90` |
| destructive | `bg-destructive text-destructive-foreground shadow-sm hover:bg-destructive/90` |
| outline | `border border-input bg-transparent shadow-sm hover:bg-accent hover:text-accent-foreground` |
| secondary | `bg-secondary text-secondary-foreground shadow-sm hover:bg-secondary/80` |
| ghost | `hover:bg-accent hover:text-accent-foreground` |
| link | `text-primary underline-offset-4 hover:underline` |

Sizes:

- default: `h-9 px-4 py-2`
- small: `h-8 rounded-md px-3 text-xs`
- large: `h-10 rounded-md px-8`
- icon: `h-9 w-9`

### Cards

Base:

```text
rounded-xl border bg-card text-card-foreground shadow-sm
```

Common page override:

```text
border-white/[0.08] bg-card/80
```

Header/content:

- Header: `flex flex-col space-y-1.5 p-5`
- Title: `font-semibold leading-none tracking-tight`
- Description: `text-sm text-muted-foreground`
- Content: `p-5 pt-0`
- Footer: `flex items-center p-5 pt-0`

### Inputs and selects

Input:

```text
flex h-9 w-full rounded-md border border-input bg-background/60 px-3 py-1
text-sm shadow-sm transition-colors placeholder:text-muted-foreground
focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring
disabled:cursor-not-allowed disabled:opacity-50
```

Select trigger uses the same visual treatment and adds a chevron. Select content uses `bg-card`, `border`, `rounded-md`, `shadow-md`, `z-50`, and `max-h-96`.

### Badges

Base: `inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold`

Variants:

- default: primary tint
- secondary: secondary surface
- outline: bordered
- destructive: red tint
- success: emerald tint

### Switch

- Track: `h-5 w-9 rounded-full`
- Checked: `bg-primary`
- Unchecked: `bg-input`
- Thumb: `h-4 w-4 rounded-full bg-white shadow-lg`
- Checked thumb translation: `translate-x-4`

### Tables

- Full width, left aligned
- Header: `text-[11px] uppercase tracking-wider text-zinc-500`
- Cells: `px-5 py-3`
- Row borders: `border-b border-white/[0.05]`
- Monospace timestamps/IDs
- Optional sticky header and `scrollbar-thin`

### Alerts and notices

- Warning: amber border/background/text
- Error: red border/background/text
- Info/success: primary or emerald tint
- Common shape: `rounded-xl border p-4`
- Toast: fixed bottom-right, `z-[100]`, `max-w-md`, rounded, bordered, backdrop blur

### Dialog

```text
fixed inset-0 z-[90] flex items-center justify-center bg-black/70 p-4
panel: w-full max-w-lg rounded-xl border bg-[#111114] shadow-2xl
```

## 8. Backgrounds and effects

### Grid background

```css
.grid-bg {
  background-image:
    linear-gradient(rgba(255,255,255,.025) 1px, transparent 1px),
    linear-gradient(90deg, rgba(255,255,255,.025) 1px, transparent 1px);
  background-size: 32px 32px;
}
```

### Glow

```js
boxShadow: {
  glow: "0 0 40px rgba(45, 212, 191, 0.08)"
}
```

### Scrollbars

```css
.scrollbar-thin::-webkit-scrollbar { width: 6px; height: 6px; }
.scrollbar-thin::-webkit-scrollbar-thumb { background: #27272a; border-radius: 999px; }
.scrollbar-thin::-webkit-scrollbar-track { background: transparent; }
```

## 9. Backend and API guidelines

### Runtime and build

- Go **1.26.1**
- `CGO_ENABLED=0` for portable builds
- Pure-Go local SQLite through `modernc.org/sqlite`
- Optional remote libSQL mirror; local storage remains authoritative
- Embedded frontend assets in production
- Relative browser API URLs such as `/api/settings`

Typical build environment:

```sh
export GOTOOLCHAIN=go1.26.1
export CGO_ENABLED=0
```

Windows AMD64 and Linux ARMv7 builds use the same source with different `GOOS`/`GOARCH` values. In memory-constrained environments, use `go build -p 1` and `GOMAXPROCS=1`.

### Project structure

```text
main.go                         server entry point and embedded frontend
internal/models/                settings, calibration, readings, validation
internal/store/                 local DB, auth, settings, remote outbox
internal/sensor/                Modbus RTU transport and decoding
internal/collector/             sampling, calibration, sensor status
internal/platform/              OS storage, Wi-Fi, NTP integrations
internal/diag/                  persistent diagnostic logs
internal/server/                authenticated HTTP API and static files
web/src/                        React pages, components, theme, API client
scripts/                        build and RV1106 startup scripts
```

### API conventions

- JSON request and response bodies
- Errors use `{ "error": "message" }`
- Authentication cookie: `iot_session`
- Cookie is HTTP-only and `SameSite=Lax`; `Secure` is set when TLS is used
- Blank secret fields in settings updates preserve saved secrets
- Timestamps are stored and exchanged in UTC
- Zone is persisted on every reading

Important routes:

```text
POST /api/auth/login
GET  /api/auth/me
GET  /api/dashboard
GET  /api/readings
POST /api/readings/sample
GET  /api/system
GET  /api/settings
PUT  /api/settings
GET  /api/logs
GET  /api/logs/download
PUT  /api/logs/storage
GET  /api/export/csv
```

### Defaults to preserve

| Setting | Default |
|---|---|
| Login | `admin / admin` |
| Logging interval | 30 seconds |
| Modbus address | 1 |
| Baud / frame | 4800, 8/N/1 |
| Lux range | 200000 |
| Default zone | `zone-a` |
| Dashboard calibration | offset 0, scale 1 for all metrics; not device register defaults |
| Log storage | internal |

### Calibration rule

```text
calibrated = raw × scale + offset
```

Validation requires finite offsets and scales greater than zero. Calibration changes are saved through `/api/settings` and logged as warnings.

### Diagnostic log rule

- JSON Lines file named `datalogger.log`
- Internal default: `<data-dir>/logs/datalogger.log`
- External: `<external-path>/luckfox-iot/logs/datalogger.log`
- Rotate at 1 MiB, keeping the previous file as `.1`
- Fall back to internal storage if external writing fails

## 10. Reproduction checklist

1. Copy the CSS variables and Tailwind color/radius/font/shadow configuration.
2. Enable dark mode globally with `document.documentElement.classList.add("dark")`.
3. Use the same sidebar widths, header height, page padding, and maximum content width.
4. Reuse the button, card, input, select, badge, switch, table, alert, toast, and dialog recipes.
5. Keep metric colors consistent across cards, charts, and tables.
6. Use `cn()` for conditional class merging.
7. Keep API calls relative and preserve the backend response/error conventions.
8. Preserve local-first storage, UTC timestamps, write-only secrets, and calibration/log defaults.
