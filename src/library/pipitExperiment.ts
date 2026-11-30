import { importModelJson } from './jsonIO';

export const pipitModelURL = './experiments/pipit.json';

export async function loadPipit(signal: AbortSignal) {
  const response = await fetch(pipitModelURL, { signal });
  if (!response.ok) throw Error('Could not load the saved walker.');
  const parsed = importModelJson(await response.text());
  if (!parsed.ok) throw Error(parsed.error);
  if (!parsed.value.environment) throw Error('The saved walker is missing its course.');
  return { ...parsed.value, environment: parsed.value.environment };
}
