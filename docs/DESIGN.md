# Design

## Who and what

A treasury manager or depositor checking one thing before money moves: **can this vault get out?**
They arrive from a wallet or a block explorer, read a few numbers, verify one, and act.
The interface is the instrument panel of a gatehouse: dense, quiet, numerate, and honest when a
reading is missing.

| Surface | Mode | The one thing that leads |
|---|---|---|
| `/` | persuade | the bridge, set by a live measurement |
| `/depth`, `/depth/[mint]` | operate / read | exit depth, and the Verify result |
| `/vaults`, `/vaults/[id]` | operate | NAV at spot against NAV at exit |
| `/vaults/[id]/exit` | operate | when the epoch closes and what a share fetches |
| `/methodology`, `/about`, `/attestors` | read | the formulae and the addresses |

## Domain

Bascule bridge, portcullis, counterweight, tide staff (the painted depth gauge on a quay), load
rating plate, ledger, sluice.

**Signature:** the staff gauge. A graduated rule, as on a quay wall, on which a position is read
against its cap. It appears in tables, vault rows, the hero and the simulation. The hero is its
large form: a bascule span whose angle is the state of a real position.

## Rejected defaults

| Default | Instead |
|---|---|
| Row of identical KPI cards | one nameplate: readings on a single plate, split by hairlines |
| Allocation donut | a staff gauge per position, all on one scale |
| Gradient area chart | step line: depth is measured at instants, not continuously |
| Three feature cards under a centred hero | the four programs as the path one measurement travels |
| Kicker labels above headings | the heading says it |

## Colour

Dark, because the reference is a gatehouse at night and the four state colours must read at a glance.

| Token | Hex | Use |
|---|---|---|
| `night` | `#0A0F0D` | page |
| `slate` | `#111815` | plates and table headers |
| `slate-2` | `#17201C` | hover, popovers |
| `well` | `#070B0A` | inputs |
| `bone` | `#E9E4D8` | primary text |
| `bone-2` | `#B9B5AA` | secondary text |
| `bone-3` | `#8F8D85` | labels, units (5.7:1 on `night`) |
| `rule` | bone at 12% | hairlines |
| `brass` | `#C9A24B` | actions, focus, links |
| `open` | `#5FB38A` | state |
| `capped` | `#D8B24A` | state |
| `raised` | `#E0653F` | state |
| `sealed` | `#6B7280` | state fill; `#9AA1AC` when it is text |

`capped` sits close to `brass`, so a state is never carried by colour alone: each has its own mark
and its name.

## Type

| Role | Face | Why |
|---|---|---|
| Display and headings | **Besley** | a Clarendon revival: the letter of engineers' plates and bridge signage |
| Interface | **Archivo** | industrial grotesk, steady at 13–15px |
| Figures and addresses | **IBM Plex Mono** | tabular, unambiguous 0/O and 1/l |

Scale (ratio 1.25): 12, 15, 19, 23, 29, 37, 46, 58. Sentence case throughout. Headings balance;
body measure at most 68ch. No all-caps labels, no tracking above 0.

## Grid and shape

- 12 columns, max 1200px, gutter 24px, side margin 32px (16px at 375).
- Spacing on 4/8: 4 8 12 16 24 32 48 64 96.
- Left-aligned. Figures right-aligned in tables.
- Radius: 4px controls, 6px plates. Depth by hairline and surface tint only; no shadows.
- Detail pages: content 8 columns, action panel 4, sticky; stacked at 375 with the panel first.

## Motion

One authored moment: on first load the span settles to the angle the data calls for.
Otherwise motion only answers data or a person:

| What | How | Reduced motion |
|---|---|---|
| Span | rotate, 900ms, ease-out | drawn at the final angle |
| Gauge fill | scaleX from 0, 600ms | drawn full |
| Figures | count to the value once, 600ms | the value |
| Table rows | 40ms stagger, 200ms, 6px rise | none |
| Route change | 160ms opacity | none |

Easing `cubic-bezier(0.23, 1, 0.32, 1)`. Transform and opacity only. Press scales to 0.96.

## Copy

Labels and units. Errors: one line and Retry. Empty: one line and the real next action.
Every simulated figure carries the word **Simulation**.

## Components

Shell (nav, cluster badge, freshness, wallet, attribution) · Nameplate · StaffGauge · Bridge ·
StateTag · DataTable · StepChart · Address · VerifyPanel · DepositPanel · RedeemPanel ·
SimulationPanel · ActivityList · Countdown · Empty · Failure

## References

No Dribbble library is available on this machine, so structure follows the category leaders and
finish follows this document. Hyperliquid's vault list (read 2026-12-13) sets the list page: title,
one total, a table of vault, manager, value, your deposit, age. The detail page follows the usual
perp-vault order: identity and value, chart, positions, activity, with deposit and withdraw in a
right-hand panel.
