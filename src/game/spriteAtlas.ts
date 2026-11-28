export type SpriteKey =
  | 'runner-run-1'
  | 'runner-run-2'
  | 'runner-jump'
  | 'runner-duck'
  | 'pillar'
  | 'low-barrier'
  | 'high-gate'
  | 'boost-coin'
  | 'boost-air'
  | 'boost-low'
  | 'prop-tree'
  | 'prop-tree-tall'
  | 'prop-tree-small'
  | 'prop-building'
  | 'prop-lamp'
  | 'brick-cyan'
  | 'brick-gold'
  | 'brick-armored'
  | 'brick-target'
  | 'paddle-hd'
  | 'tetris-i'
  | 'tetris-o'
  | 'tetris-t'
  | 'tetris-s'
  | 'tetris-z'
  | 'tetris-j'
  | 'tetris-l'
  | 'keeper-glove'
  | 'keeper-ball'
  | 'keeper-striker'
  | 'keeper-striker-run'
  | 'balloon-shoe'
  | 'balloon-star';

const SPRITE_KEYS: readonly SpriteKey[] = [
  'runner-run-1',
  'runner-run-2',
  'runner-jump',
  'runner-duck',
  'pillar',
  'low-barrier',
  'high-gate',
  'boost-coin',
  'boost-air',
  'boost-low',
  'prop-tree',
  'prop-tree-tall',
  'prop-tree-small',
  'prop-building',
  'prop-lamp',
  'brick-cyan',
  'brick-gold',
  'brick-armored',
  'brick-target',
  'paddle-hd',
  'tetris-i',
  'tetris-o',
  'tetris-t',
  'tetris-s',
  'tetris-z',
  'tetris-j',
  'tetris-l',
  'keeper-glove',
  'keeper-ball',
  'keeper-striker',
  'keeper-striker-run',
  'balloon-shoe',
  'balloon-star'
];

export class SpriteAtlas {
  private readonly images = new Map<SpriteKey, HTMLImageElement>();
  private loadPromise: Promise<void> | null = null;
  private readyCount = 0;

  preload(): Promise<void> {
    if (this.loadPromise) return this.loadPromise;

    const tasks = SPRITE_KEYS.map(
      (key) =>
        new Promise<void>((resolve) => {
          const img = new Image();
          img.decoding = 'async';
          img.onload = () => {
            this.images.set(key, img);
            this.readyCount += 1;
            if (typeof img.decode === 'function') {
              img.decode().catch(() => undefined).finally(resolve);
            } else {
              resolve();
            }
          };
          img.onerror = () => {
            resolve();
          };
          img.src = `/sprites/${key}.webp`;
        })
    );

    this.loadPromise = Promise.all(tasks).then(() => undefined);
    return this.loadPromise;
  }

  get(key: SpriteKey): HTMLImageElement | null {
    const img = this.images.get(key);
    if (!img || !img.complete || img.naturalWidth <= 0) return null;
    return img;
  }

  isReady(): boolean {
    return this.readyCount === SPRITE_KEYS.length;
  }
}
