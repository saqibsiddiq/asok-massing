// Whether a call from Claude has the right fields. Its input arrives as it is written, so nothing has looked at it before.
import { TOOLS } from './tools.js';

/** Something Claude can put right, said in words it can use. */
export class Wrong extends Error {}

export type Given = Record<string, unknown>;
/** The input when it has the right fields and kinds, or an error that says what is wrong. */
export function checked(name: string, input: unknown): Given {
  const tool = TOOLS.find((t) => t.name === name);
  if (!tool) throw new Wrong(`There is no tool called ${name}.`);
  if (typeof input !== 'object' || input === null || Array.isArray(input)) throw new Wrong('The input has to be an object.');
  const fields = tool.input_schema.properties as Record<string, { type: string; enum?: string[] }>;
  for (const [key, value] of Object.entries(input)) {
    const field = fields[key];
    if (!field) throw new Wrong(`${key} is not a field of ${name}.`);
    if (typeof value !== field.type || (typeof value === 'number' && !Number.isFinite(value))) throw new Wrong(`${key} has to be a ${field.type}.`);
    if (field.enum && !field.enum.includes(value as string)) throw new Wrong(`${key} has to be one of ${field.enum.join(', ')}.`);
  }
  for (const key of tool.input_schema.required ?? []) if (!(key in input)) throw new Wrong(`${key} is missing.`);
  return input as Given;
}
