/**
 * Sistemas cuyas ROMs llevan el nombre corto de MAME (se consultan en ArcadeItalia, que no
 * necesita cuenta). El emulador busca el juego por ese nombre, así que el fichero no se renombra
 * nunca (solo el título). Misma lista que `is_arcade_system` en scraper_adb.rs.
 */
const ARCADE_SYSTEMS = new Set([
  "arcade", "mame", "mame-advmame", "mame-mame4all", "hbmame", "fba", "fbneo", "cps", "cps1", "cps2", "cps3",
  "neogeo", "naomi", "naomi2", "naomigd", "atomiswave", "model2", "model3", "stv", "daphne",
]);

export const isArcadeSystem = (folderName: string) => ARCADE_SYSTEMS.has(folderName.toLowerCase());

/** Nombre de la carpeta del sistema (el último trozo de la ruta) */
export const systemFolderOf = (path: string): string => path.split(/[\\/]/).filter(Boolean).pop() ?? "";

/** ¿Parece un nombre de romset? Una palabra corta de letras, números y «_» (`sfa`, `mslug3h`).
 * Mismo criterio que `looks_like_short_name` en scraper_adb.rs. */
export const looksLikeRomsetName = (stem: string): boolean => /^[A-Za-z0-9_]{1,20}$/.test(stem.trim());

/** ¿El fichero del juego lleva nombre de romset? Si no, ningún DAT lo encuentra («no está» en todos) */
export function hasRomsetName(game: { path: string }): boolean {
  const file = game.path.split("/").pop() ?? "";
  const dot = file.lastIndexOf(".");
  return looksLikeRomsetName(dot > 0 ? file.slice(0, dot) : file);
}

/** Juegos cuyo fichero no lleva nombre de romset (sin mirar el sistema) */
export const notRomsetNamed = <T extends { path: string }>(games: T[]): T[] => games.filter((g) => !hasRomsetName(g));

/** Juegos de un sistema arcade cuyo fichero no lleva nombre de romset: el emulador no los encuentra */
export const withoutRomsetName = <T extends { path: string }>(games: T[], systemFolder: string): T[] =>
  isArcadeSystem(systemFolder) ? notRomsetNamed(games) : [];

/** Arcade systems whose sets are checked against the MAME/FBNeo cores ("Emulator per game"): all but
 * Model 2/3 and Daphne, which use other emulators. Same as `is_checked_system` in commands/arcade.rs. */
export const isCheckedArcadeSystem = (folderName: string) => isArcadeSystem(folderName) && !["model2", "model3", "daphne"].includes(folderName.toLowerCase());
