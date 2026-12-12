// The last analyzed song's overview (sections and energy), shared from Song analysis to the player bar.
import type { SongMapScene } from './scene';

export const songOverview = $state<{ assetId: string; scene: SongMapScene | null }>({ assetId: '', scene: null });
