# Design

## Direction (2026-12-13, second pass)

The owner asked for new type, new colour, liquid glass, cursor animation, underlined script for
coloured words, and a three-dimensional mascot guide. This replaces the first pass (dark ink-green,
brass, Besley) and overrides the earlier "no glassmorphism" rule.

**Harbour morning.** The vault is a drawbridge over a harbour in daylight. The sky and water give the
glass something to refract. Pip, a puffin in a yellow sou'wester, keeps the gate and says what each
screen is for.

## Who and what

A treasury manager or depositor checking one thing before money moves: **can this vault get out?**

| Surface | Mode | The one thing that leads |
|---|---|---|
| `/` | persuade | the 3D bridge, set by a live measurement |
| `/depth`, `/depth/[mint]` | operate / read | exit depth, and the Verify result |
| `/vaults`, `/vaults/[id]` | operate | NAV at spot against NAV at exit |
| `/vaults/[id]/exit` | operate | when the epoch closes and what a share fetches |
| `/methodology`, `/about`, `/attestors` | read | the formulae and the addresses |

## Colour

| Token | Hex | Use |
|---|---|---|
| sky | `#A9D6FF` to `#E3F3FF` to `#FFF1DC` | page, top to horizon |
| `ink` | `#0F1E3D` | primary text |
| `ink-2` | `#2F416A` | secondary text |
| `ink-3` | `#3F4E75` | labels, units |
| `coral` | `#D9391F` | accent words at display size |
| `coral-deep` | `#9A2510` | links, primary button |
| `sea` | `#0E6F79` | second accent |
| `buoy` | `#FFC53D` | cap marks, mascot hat |
| `open` `capped` `raised` `sealed` | `#0B6E4A` `#855500` `#A93212` `#4D5874` | state text |

A state is never carried by colour alone: each has its own mark and its name.

## Type

| Role | Face |
|---|---|
| Display and headings | **Bricolage Grotesque**, heavy, tight |
| Coloured words and text links | **Dancing Script** 700, underlined |
| Interface | **Figtree** |
| Figures and addresses | **JetBrains Mono** |

A word set in the accent colour is always in the script face with an underline. Numbers, state tags
and buttons are never scripted: they must be read exactly.

## Liquid glass

One material, `.plate`: a translucent white gradient, 20px backdrop blur with boosted saturation, a
bright top-left rim, a soft inner glow, a navy drop shadow, 24px corners. A highlight follows the
pointer across it. The header pill also refracts its edge through an SVG displacement filter where
the browser supports it. Text on glass keeps 4.5:1 against the lightest and darkest scene behind it.

## Cursor

Fine pointers only, off under reduced motion. A dot that tracks exactly and a glass ring that follows
on a spring; the ring swells over anything clickable, tightens on press and leaves one ripple. Over a
text field the system caret returns. Buttons lean a few pixels toward the pointer.

## Mascot and bridge

Both are rendered by `scripts/art/` (a signed-distance ray marcher written for this project) into
`apps/web/public/art/`. No third-party or generated-by-service artwork.

- Pip turns their head to follow the pointer (21 poses), blinks, waves when tapped and looks worried
  when a position is raised or sealed. The guide can be dismissed and stays dismissed.
- The bridge is a toy-like diorama. It arrives raised, closes through eight rendered angles and stays
  down for the crossing. It is decoration and carries no data.

## Third pass (2026-12-13)

The owner asked for these on top of the second pass, keeping the rest as it was:

- **A sharp scene.** Sun, clouds and sea have clean edges; no soft blobs. A palm island sits lower left
  the credit bar sits at the very bottom with the island and Pip resting on it, and the home page
  alone carries four short answers for a depositor between them.
- **Between pages.** Pip surfs a wave across the screen; the next page loads under it. No wave under
  reduced motion.
- **The crossing.** The bridge closes as the page arrives and three Pips walk across it in an endless
  line. The owner chose this over a bridge angle that follows the state: the state is shown by the tag
  and sentence under the picture, never by the drawing.
- **Scale.** Root size grows with the window (16 to 20px), nothing is under 13px, and the landing hero
  fills the first screen.
- **Motion.** A highlight slides from the current page button to the chosen one; pages and dialogs open
  like desktop windows; sections pop in on scroll; the four steps light up in turn. All still under
  reduced motion.

## Third pass (2026-12-13)

The owner asked for these on top of the second pass, keeping the rest as it was:

- **A sharp scene.** Sun, clouds and sea have clean edges; no soft blobs. A palm island sits lower left
  and every page leaves shore below its footer.
- **The crossing.** Three Pips walk the bridge in an endless line. While it is up they climb the leaf and
  leap the gap, so the bridge keeps showing the true state.
- **Scale.** Root size grows with the window (16 to 20px), nothing is under 13px, and the landing hero
  fills the first screen.
- **Motion.** A highlight slides from the current page button to the chosen one; pages and dialogs open
  like desktop windows; sections pop in on scroll; the four steps light up in turn. All still under
  reduced motion.

## Motion

| What | How | Reduced motion |
|---|---|---|
| Bridge | closes once, 700ms, then Pips walk across | closed, one Pip standing |
| Pip | head follow, blink, slow bob | still |
| Scene | waves and clouds drift, 20 to 60s | still |
| Gauge fill | scaleX from 0, 600ms | drawn full |
| Table rows | 40ms stagger, 200ms, 6px rise | none |
| Route change | 160ms opacity | none |

Easing `cubic-bezier(0.23, 1, 0.32, 1)`. Transform and opacity only.

## Signature

The staff gauge stays: a graduated rule on which a position is read against its cap.

## Copy

Labels and units. Errors: one line and Retry. Empty: one line and the real next action.
Every simulated figure carries the word **Simulation**. Pip says one or two sentences, never an
exclamation.

## References

Studied from the `dribbble-frontend` library (internal reference only, not copied into this
repository): a liquid-glass swap page (glass card with a lit rim over a bright landscape), a finance
glass dashboard (panel hierarchy), a vault hero with rendered objects (type against a 3D object) and
a mascot site (a character as the guide). Page structure still follows the category leaders:
Hyperliquid's vault list and the usual perp-vault detail page.
