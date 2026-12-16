# ClickStack Brand Kit

ClickStack is the open source observability stack for SREs and their agents:
OpenTelemetry for collection, ClickHouse for storage, and the ClickStack UI for
investigation.

The source of truth is the
[ClickStack Brand Guidelines](https://www.figma.com/design/g0mIFJZdNe1IwWDD8dvw6X/ClickStack-Brand?node-id=112-531)
in Figma. Use the files in this folder rather than recreating the marks.

## Logos

### On dark

![ClickStack logos on dark backgrounds](./previews/on-dark.png)

| Asset                             | Files                                                                                                                    |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Icon, yellow (primary)            | [SVG](./logos/icon/clickstack-icon-yellow.svg) · [PNG @2x](./logos/icon/clickstack-icon-yellow@2x.png)                   |
| Icon, white (monochrome)          | [SVG](./logos/icon/clickstack-icon-white.svg) · [PNG @2x](./logos/icon/clickstack-icon-white@2x.png)                     |
| Lockup                            | [SVG](./logos/lockup/clickstack-lockup-dark.svg) · [PNG @2x](./logos/lockup/clickstack-lockup-dark@2x.png)               |
| Lockup, monochrome                | [SVG](./logos/lockup/clickstack-lockup-dark-mono.svg) · [PNG @2x](./logos/lockup/clickstack-lockup-dark-mono@2x.png)     |
| Lockup by ClickHouse, small       | [SVG](./logos/lockup-by-clickhouse/small-dark.svg) · [PNG @2x](./logos/lockup-by-clickhouse/small-dark@2x.png)           |
| Lockup by ClickHouse, small, mono | [SVG](./logos/lockup-by-clickhouse/small-dark-mono.svg) · [PNG @2x](./logos/lockup-by-clickhouse/small-dark-mono@2x.png) |
| Lockup by ClickHouse, large       | [SVG](./logos/lockup-by-clickhouse/large-dark.svg) · [PNG @2x](./logos/lockup-by-clickhouse/large-dark@2x.png)           |
| Lockup by ClickHouse, large, mono | [SVG](./logos/lockup-by-clickhouse/large-dark-mono.svg) · [PNG @2x](./logos/lockup-by-clickhouse/large-dark-mono@2x.png) |

### On light

![ClickStack logos on light backgrounds](./previews/on-light.png)

| Asset                       | Files                                                                                                            |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Icon, dark                  | [SVG](./logos/icon/clickstack-icon-dark.svg) · [PNG @2x](./logos/icon/clickstack-icon-dark@2x.png)               |
| Lockup                      | [SVG](./logos/lockup/clickstack-lockup-light.svg) · [PNG @2x](./logos/lockup/clickstack-lockup-light@2x.png)     |
| Lockup by ClickHouse, small | [SVG](./logos/lockup-by-clickhouse/small-light.svg) · [PNG @2x](./logos/lockup-by-clickhouse/small-light@2x.png) |
| Lockup by ClickHouse, large | [SVG](./logos/lockup-by-clickhouse/large-light.svg) · [PNG @2x](./logos/lockup-by-clickhouse/large-light@2x.png) |

### The Yellow Rule

The mark comes in three colourways. Choose by background first.

- **Yellow** is the default. Use it on dark backgrounds only. The minimum
  background is Graphite `#2A2A27`, and yellow on Ink `#1F1F1C` is 15.4:1.
- **White** (monochrome) is for dark backgrounds where colour is limited, such
  as single-colour print, merch, and overlays.
- **Dark** is for any light or white background. Never use yellow on light
  surfaces: yellow on white is 1.1:1 and disappears.

## Colour

ClickStack uses the ClickHouse palette: one loud yellow over a range of warm
near-blacks. Aim for roughly 70% dark neutrals, 20% text and lines, and 10%
yellow.

| Name              | Hex       | Use                                                   |
| ----------------- | --------- | ----------------------------------------------------- |
| ClickHouse Yellow | `#FAFF69` | Logo, primary CTAs, highlights. Dark backgrounds only |
| Ink               | `#1F1F1C` | Primary dark surface and default logo background      |
| Black             | `#151515` | App canvas, deepest background                        |
| Graphite          | `#2A2A27` | Cards and panels                                      |
| Line              | `#3A3A36` | Borders and dividers on dark                          |
| Stone             | `#A3A3A0` | Secondary text on dark                                |
| Paper             | `#F6F6F2` | Light surface. Use the Dark logo                      |
| White             | `#FFFFFF` | Text on dark, light surface                           |

Ecosystem colours appear only inside partner marks, such as the OpenTelemetry
layer of the stack diagram. Never use them as ClickStack brand colours.

| Ecosystem   | Hex       |
| ----------- | --------- |
| OTel Orange | `#F5A800` |
| OTel Blue   | `#425CC7` |

### Contrast

| Pairing            | Contrast | Use                   |
| ------------------ | -------- | --------------------- |
| Yellow on Ink      | 15.4:1   | AAA. Logo, CTAs, text |
| Yellow on Graphite | 13.4:1   | AAA. Cards, panels    |
| Ink on Yellow      | 15.4:1   | AAA. Button labels    |
| White on Ink       | 16.5:1   | AAA. Body text        |
| Yellow on White    | 1.1:1    | Fails. Never use      |

## Typography

- **Inter** is the primary typeface for UI, headlines, and body copy. Use
  Regular 400, Medium 500, Semi Bold 600, and Bold 700.
- **Inconsolata** is the monospace typeface for queries, data, labels, trace
  IDs, and attributes. Use Regular 400 and Medium 500.

Both are open source and match the ClickHouse design system.

| Style     | Font            | Size / line height / tracking |
| --------- | --------------- | ----------------------------- |
| Display   | Inter Semi Bold | 72 / 100% / -3%               |
| Heading 1 | Inter Semi Bold | 48 / 110% / -2%               |
| Heading 2 | Inter Semi Bold | 28 / 120% / -1%               |
| Body      | Inter Regular   | 16 / 150% / 0%                |

## Assets

- Figma source: [ClickStack Brand](https://www.figma.com/design/g0mIFJZdNe1IwWDD8dvw6X/ClickStack-Brand)
- Preview sheets: [`previews/on-dark.png`](./previews/on-dark.png) and
  [`previews/on-light.png`](./previews/on-light.png)
