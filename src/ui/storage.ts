const STORAGE_KEY = 'pulse_grid_save_v1';

export interface SaveData {
  highScore: number;
  bestTimeSeconds: number;
  victories: number;
  muted: boolean;
}

const DEFAULT_SAVE: SaveData = {
  highScore: 0,
  bestTimeSeconds: 0,
  victories: 0,
  muted: false,
};

export function loadSaveData(): SaveData {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SAVE };
    const parsed = JSON.parse(raw) as Partial<SaveData>;
    return {
      highScore: typeof parsed.highScore === 'number' && Number.isFinite(parsed.highScore) ? Math.max(0, Math.floor(parsed.highScore)) : 0,
      bestTimeSeconds:
        typeof parsed.bestTimeSeconds === 'number' && Number.isFinite(parsed.bestTimeSeconds)
          ? Math.max(0, parsed.bestTimeSeconds)
          : 0,
      victories: typeof parsed.victories === 'number' && Number.isFinite(parsed.victories) ? Math.max(0, Math.floor(parsed.victories)) : 0,
      muted: Boolean(parsed.muted),
    };
  } catch {
    return { ...DEFAULT_SAVE };
  }
}

export function persistSaveData(data: SaveData): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    // Ignore storage quota or privacy-mode errors.
  }
}
