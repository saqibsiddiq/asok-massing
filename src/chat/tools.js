// What the chat may do. The server sends this list to Claude, and run.ts carries the calls out in the visitor's own browser.
// Plain JavaScript, because the server function reads it as it is.

/** @typedef {{ name: string, description: string, input_schema: { type: 'object', properties: Record<string, object>, required?: string[], additionalProperties: false } }} Tool */

export const USES = /** @type {const} */ (['condo', 'office', 'retail', 'mixed', 'hotel']);
export const FINISHES = /** @type {const} */ (['simple', 'good', 'luxury']);
export const VIEWS = /** @type {const} */ (['3d', 'above', 'street', 'area']);
export const SEASONS = /** @type {const} */ (['mar', 'jun', 'dec']);
export const WINDOWS = /** @type {const} */ (['compare_designs', 'compare_heights']);
export const FILES = /** @type {const} */ (['report', 'spreadsheet', 'model_3d', 'picture', 'link']);
export const PLACES = /** @type {const} */ (['choose_land', 'draw_plot', 'edit_shape', 'example', 'tour']);
export const SIDES = /** @type {const} */ (['road', 'openings', 'blank']);
export const PAGES = /** @type {const} */ (['sum', 'rules', 'numbers', 'money', 'land']);

const number = (/** @type {string} */ description) => ({ type: 'number', description });
const oneOf = (/** @type {readonly string[]} */ values, /** @type {string} */ description) => ({ type: 'string', enum: [...values], description });
/** @returns {Tool['input_schema']} */
const takes = (/** @type {Record<string, object>} */ properties, /** @type {string[]} */ required = []) => ({ type: 'object', properties, required, additionalProperties: false });

const CHOICES = {
  garden_pct: number('Share of the land that should be garden, 0 to 80. The right one for any wish about a garden, planting or green. Not together with open_land_pct.'),
  use: oneOf(USES, 'What to build. condo is homes, retail is shops, mixed is shops with homes above.'),
  budget_million_baht: number('The most to spend on the building itself, in million baht. Land and other costs are not in it. 0 for no limit.'),
  open_land_pct: number('Share of the land without building on it, 0 to 80, so garden and paving together. 0 leaves it to the app. Never for a wanted garden, use garden_pct for that: a tower leaves much paved.'),
  shop_floors: number('Floors of shops below the homes, 1 to 10. Only for mixed.'),
  home_m2: number('Average size of a home, 20 to 500 m².'),
  room_m2: number('Average size of a hotel room, 12 to 200 m².'),
  finish: oneOf(FINISHES, 'How good the building is. It changes the building cost.'),
  sale_price_per_m2: number('The price in baht that a square metre sells for, when the user gives one. 0 takes it away.'),
  land_price_per_wah: number('The price of the land in baht for one square wah (4 m²), when the user gives one.'),
  building_cost_per_m2: number('What a square metre of floor costs to build in baht, when the user gives one.'),
  other_costs_pct: number('Design, fees, selling and loans as a share of the building cost, 0 to 200.'),
};

/** @type {Tool[]} */
export const TOOLS = [
  {
    name: 'change_plan',
    description: 'Changes the plan on the map. Give only what should change, and put several changes in one call. The app works out the building again and returns the new plan, with every design, rule and cost.',
    input_schema: takes({ design: oneOf(['A', 'B', 'C'], 'Which of the three designs to show. Their names are in the plan.'), ...CHOICES }),
  },
  {
    name: 'what_if',
    description: 'Works out what the plan would be with other choices, and changes nothing. Returns every design with its size, cost and broken rules. Use it when the user asks what something would give, or to weigh several ideas: call it once for each idea, all in the same turn, next to the figures of the plan as it is. When the user asks for the change itself, use change_plan.',
    input_schema: takes({ ...CHOICES, main_road_m: number('Another width for the road that decides the height, 1 to 100 m.') }),
  },
  {
    name: 'aim_for',
    description: 'Gets the design on show to a wanted number of floors, a wanted number of homes or hotel rooms, or a wanted share of garden, and keeps the rest of the plan. The app finds the budget or the open land that gives it, or the closest it can get. Homes or floors may go together with a share of garden: give both in one call. Change the use first when that changes too.',
    input_schema: takes({
      floors: number('Floors of the whole building.'),
      homes: number('Homes, or rooms when it is a hotel.'),
      garden_pct: number('Share of the land that is garden, 0 to 80.'),
    }),
  },
  {
    name: 'set_road_width',
    description: 'Sets how wide a road beside the plot is. Every width starts as a guess of the app, and height depends on it. Use it when the user measured the road, or asks what another width would do.',
    input_schema: takes({
      road: { type: 'string', description: 'The name of the road exactly as in the plan, or "" for a road without a name.' },
      width_m: number('The full width between the plots on both sides, 1 to 100 m.'),
      measured: { type: 'boolean', description: 'True only when the user says it was measured or is sure of it.' },
    }, ['road', 'width_m', 'measured']),
  },
  {
    name: 'try_options',
    description: 'Works out, without changing the plan, what other uses, a wider or narrower road and more land next door would give. Use it for "what would get me more" and "which is best".',
    input_schema: takes({}),
  },
  {
    name: 'list_neighbours',
    description: 'Lists the land next to the plot, with its id, size, what stands there, and whether it is off limits.',
    input_schema: takes({}),
  },
  {
    name: 'change_land',
    description: 'Adds a neighbouring piece of land to the plan, or takes one out. Land off limits (schools, temples, government) can never be added.',
    input_schema: takes({
      action: oneOf(['add', 'remove'], 'What to do.'),
      id: { type: 'string', description: 'The id from list_neighbours, or from the pieces in the plan.' },
    }, ['action', 'id']),
  },
  {
    name: 'find_plots',
    description: 'Looks through the land in this area that looks empty and works out what each piece would hold. The app shows the results as buttons, so do not list them all again. It opens nothing.',
    input_schema: takes({
      use: oneOf(USES, 'What to build there. The use of the plan when left out.'),
      min_homes: number('At least this many homes, or hotel rooms.'),
      min_land_m2: number('At least this much land.'),
      max_land_m2: number('At most this much land.'),
      near: { type: 'string', description: 'A street, station or building in this area to be close to.' },
    }),
  },
  {
    name: 'open_plot',
    description: 'Starts a new plan on a piece of land from find_plots. This replaces the plan on the map, so only do it when the user asks for it.',
    input_schema: takes({ id: { type: 'string', description: 'The id from find_plots.' } }, ['id']),
  },
  {
    name: 'read_rule',
    description: 'Reads what the law says for one rule: in plain words, in the shortened Thai text where we have it, and how the design meets it. Always use it before explaining a rule.',
    input_schema: takes({ rule: { type: 'string', description: 'The id of the rule in the plan, such as FAR or HEIGHT_2H.' } }, ['rule']),
  },
  {
    name: 'set_side',
    description: 'Changes what lies along one side of the plot, or which road decides the height. A wall without windows may stand closer to the neighbour. Side numbers are in the plan.',
    input_schema: takes({
      side: number('The number of the side.'),
      is: oneOf(SIDES, 'road, or a neighbour where our wall has openings (windows), or a neighbour where our wall is blank (no windows).'),
      decides_height: { type: 'boolean', description: 'True to work out the height from the road on this side.' },
    }, ['side']),
  },
  {
    name: 'show',
    description: 'Shows something on the screen: a view, a page of the panel, one rule on the building, a window that compares, the sun, or the full view without panels. With the sun on it returns which neighbours lose sunlight. It can also switch parts of the picture on and off.',
    input_schema: takes({
      view: oneOf(VIEWS, 'Where to look from. area is the whole neighbourhood.'),
      page: oneOf(PAGES, 'Which page to open. sum is the summary, numbers is all the numbers, and land is the land with its roads.'),
      window: oneOf(WINDOWS, 'compare_designs is a table of the three designs and every rule. compare_heights is a drawing of the building beside its neighbours.'),
      rule: { type: 'string', description: 'The id of a rule to light up on the building.' },
      sun_hour: number('Shows the shade at this hour, 8 to 17.'),
      sun_season: oneOf(SEASONS, 'The month for the shade: March, June or December. December when left out.'),
      sun_off: { type: 'boolean', description: 'True puts the shade away.' },
      evening: { type: 'boolean', description: 'True for evening light, false for daylight.' },
      legal_limit: { type: 'boolean', description: 'The blue shape of what the law allows, on or off.' },
      city: { type: 'boolean', description: 'The buildings around, on or off.' },
      full_colour: { type: 'boolean', description: 'The city in full colour, or pale.' },
      sizes: { type: 'boolean', description: 'The lengths and heights on the map, on or off.' },
      turning: { type: 'boolean', description: 'True turns slowly round the building, false stops it.' },
      full_view: { type: 'boolean', description: 'True hides the panels, false brings them back.' },
    }),
  },
  {
    name: 'make_file',
    description: 'Makes something to take away: a report to print, a spreadsheet, a 3D model (.glb), a picture of the map, or a link to this plan. Only when the user asks for it.',
    input_schema: takes({ file: oneOf(FILES, 'What to make.') }, ['file']),
  },
  {
    name: 'go_to',
    description: 'Moves to another part of the app: choosing land, drawing a plot by hand, editing the shape of this one, the example plot, or the one-minute tour. The example replaces the plan on the map. Only when the user asks for it.',
    input_schema: takes({ place: oneOf(PLACES, 'Where to go.') }, ['place']),
  },
  { name: 'undo', description: 'Takes back the last change to the plan.', input_schema: takes({}) },
];
