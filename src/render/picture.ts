// Lets the page ask the map for a picture of itself, without the page knowing about the map.
let take: (() => Promise<string>) | null = null;
export const setCamera = (camera: () => Promise<string>): void => { take = camera; };
export const takePicture = (): Promise<string> => (take ? take() : Promise.reject(new Error('The map is not ready')));
