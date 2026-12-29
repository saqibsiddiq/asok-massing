# Bangkok plot tool: what can you build near Asok?

Draw a plot in Sukhumvit-Asok, Bangkok, or pick one from the map. The tool works out what the law allows there, fills that space with up to three designs, and checks each one rule by rule. It covers city plan zone พ.5 and the land around it.

## Run it

Needs Node 24 or newer. Developed on Node 26.

```bash
npm install
npm run dev
```

Everything except the chat's AI answers works without a key. To switch those on, put one of these in `.env.local`, or in the settings of the hosting project:

```
ANTHROPIC_API_KEY=...   # Claude answers
GEMINI_API_KEY=...      # Google Gemini answers, if there is no Claude key
```

Without a key, the chat uses its built-in answers. Keys stay on the server and never reach the browser.

## What it does

- **Any plot shape.** Draw it, type its corner coordinates, or pick empty land. It cannot be stretched over roads or other people's land. Neighbouring land can be added, except land that is off limits, such as schools and government land.
- **Allowed space in 3D.** Setbacks on each side, and the height limit from the road, cut out of the real outline.
- **Up to three designs.** A tall tower, a low building, and terraces, for homes, offices, shops, shops with homes, or a hotel.
- **A checklist for each design.** Pass, fail or "to confirm", with the clause it comes from.
- **The real place.** Buildings, roads, trees and the train line around the plot, a view from the street, and sun and shade by the hour.
- **Money.** A rough cost, and the price that would cover it.
- **Things to take away.** A printed report, a spreadsheet, a 3D model, a picture, and a link that holds the plan.
- **A chat** that answers questions about the plan and can change it.

## How it works

1. The plot goes from map coordinates to metres (UTM zone 47N).
2. Each side takes away everything closer than its setback. This works for concave plots too, with no special cases.
3. The height rule, twice the distance to the far side of the road, becomes a larger setback for every higher floor.
4. Floors are stacked inside that space until a rule or the budget stops them. The tool says which one.
5. Every design is then measured again and checked against the rules.

The solver has no map, screen or network in it, so it can be tested alone.

| Folder | What is in it |
|---|---|
| `src/geom` | Shapes, offsets, coordinates |
| `src/rules` | The legal numbers, their sources, the checks |
| `src/solve`, `src/design` | The allowed space and the designs |
| `src/render`, `src/street`, `src/city` | The map, the 3D and the street view |
| `src/ui`, `src/state` | The page and what it remembers |
| `src/chat`, `api` | The chat, in the browser and on the server |
| `src/money`, `src/export`, `src/land` | Costs, files to save, pieces of land |
| `scripts` | Builds the map data in `public/data` |

`BLUEPRINT.md` is the plan written before the build. Where it differs from the code, the code is right.

## Tests

```bash
npm test           # rules, geometry, designs
npm run test:e2e   # the real page, in an installed Chrome
npm run bench      # speed
```

## What to trust, and what not

This is a rough guide, not legal advice.

- **Road widths are guesses.** The map data has almost none, so they come from the kind of road. They can be corrected in the tool, and they change the result a lot.
- **Plot outlines are estimates**, not title deeds.
- **The zone line** was traced from the printed map and is good to about 40 m.
- **Heights of about two in three buildings** around the plot are estimates.
- **Prices are rough guesses.**
- **Windows, colours, cars and garden trees** are made up, to look right.
- Some rules are unclear in the law. Those checks are marked as our reading.
- The rules are the 2556 (2013) city plan. A new plan is being drafted and is not in here.

## Sources

- Buildings, roads, land and trees: © OpenStreetMap contributors, under the [Open Database License](https://www.openstreetmap.org/copyright). `npm run data` fetches and builds them again.
- Background map: [OpenFreeMap](https://openfreemap.org), © OpenMapTiles.
- Photos of the street: Google Street View, only loaded when asked for.
- Law: Bangkok Comprehensive Plan 2556, Bangkok building control ordinance 2544, the 2530 ordinance for Ratchadaphisek Road, and Ministerial Regulations 7, 33, 55 and 61. The clauses are in `src/rules/limits.ts`.
