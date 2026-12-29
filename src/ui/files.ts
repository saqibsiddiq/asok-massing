// Files the user takes away.
import { takePicture } from '../render/picture.ts';
import { land, useStore } from '../state/store.ts';
import { pieceName } from '../land/words.ts';
import { optionsOf } from './compare.ts';

function save(file: Blob, name: string): void {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(file);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
}
export const today = () => new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });

/** The view on the screen, without the buttons. */
export async function savePicture(): Promise<void> {
  save(await (await fetch(await takePicture())).blob(), 'my-building.jpg');
}

export async function saveModel(): Promise<void> {
  const { designs, shown, solution } = useStore.getState();
  const result = designs[shown];
  if (!result?.ok || !solution?.ok) return;
  const { modelFile } = await import('../export/model.ts');
  save(await modelFile(result.design, solution.site.ring), 'my-building.glb');
}

export async function saveSheet(): Promise<void> {
  const { designs, solution, input, prices } = useStore.getState();
  if (!solution?.ok || !input) return;
  const options = optionsOf(designs, input.openPct);
  if (!options.length) return;
  const { workbook } = await import('../export/workbook.ts');
  const first = input.pieces?.[0] && land.get(input.pieces[0]);
  const bytes = workbook({ name: first ? pieceName(first) : 'My plot', input, site: solution.site, options, prices, date: today(), link: location.href });
  save(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), 'my-plan.xlsx');
}
