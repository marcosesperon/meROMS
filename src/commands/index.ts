import { invoke } from "@tauri-apps/api/core";
import type { MediaProfile, AppSettings, BackupEntry, EsdeDetectedPaths, Folder, MigrationMode, MigrationReport, NewRom, NewRomEntry, DetectResult, TrashResult, ScrapePolicy, RepeatedMedia, BrokenMediaRef, SwapResult, NormalizeItem, NormalizeResult, ReusableMedia, PendingStructure, Profile, RenameResult, RenameRule, NameSource, NameScraper, TagKeep, RuleTestResult, Game, GameList, RenameEntry, RenameRequest, ScrapeResult, ScrapeResumeInfo, ScrapeRunResult, ScrapeSearch, SystemInfo, UnusedMediaFile , ArticleMode, PegasusTarget } from "../types";

export async function getSettings(): Promise<AppSettings> {
  return invoke("get_settings");
}

export async function saveSettings(settings: AppSettings): Promise<void> {
  return invoke("save_settings", { settings });
}

export async function exportSettings(destPath: string): Promise<void> {
  return invoke("export_settings", { destPath });
}

export async function importSettings(filePath: string): Promise<AppSettings> {
  return invoke("import_settings", { filePath });
}

/** Reads ROM/media folders from an ES-DE folder's settings/es_settings.xml */
export async function detectEsdePaths(esdeHome: string): Promise<EsdeDetectedPaths> {
  return invoke("detect_esde_paths", { esdeHome });
}

export async function scanSystems(rootPath: string, task?: string): Promise<SystemInfo[]> {
  return invoke("scan_systems", { rootPath, task });
}

export async function loadGamelist(systemPath: string, task?: string): Promise<GameList> {
  return invoke("load_gamelist", { systemPath, task });
}

export async function saveGamelist(
  systemPath: string,
  gamelist: GameList
): Promise<void> {
  return invoke("save_gamelist", { systemPath, gamelist });
}

export async function addGame(
  systemPath: string,
  game: Game
): Promise<GameList> {
  return invoke("add_game", { systemPath, game });
}

export async function removeGame(
  systemPath: string,
  gamePath: string
): Promise<GameList> {
  return invoke("remove_game", { systemPath, gamePath });
}

export async function generateGamelist(
  systemPath: string,
  task?: string
): Promise<GameList> {
  return invoke("generate_gamelist", { systemPath, task });
}

/** Which scrapers can be used (ScreenScraper developer credentials may be built into the app) */
export interface ScraperStatus {
  built_in_dev: boolean;
  screenscraper: boolean;
  tgdb: boolean;
  /** LaunchBox database downloaded */
  launchbox: boolean;
}

/** LaunchBox database copy (Settings) */
export interface LaunchBoxStatus {
  downloaded: boolean;
  /** Unix seconds */
  downloaded_at: number | null;
  games: number;
  platforms: number;
}

export async function launchboxStatus(): Promise<LaunchBoxStatus> {
  return invoke("launchbox_status");
}

/** Downloads Metadata.zip (~110 MB) and keeps it summarised per platform; emits launchbox-progress */
export async function launchboxDownload(): Promise<LaunchBoxStatus> {
  return invoke("launchbox_download");
}

export async function launchboxDelete(): Promise<void> {
  return invoke("launchbox_delete");
}

export async function scraperStatus(): Promise<ScraperStatus> {
  return invoke("scraper_status");
}

export async function scrapeGame(
  systemPath: string,
  gamePath: string
): Promise<ScrapeResult> {
  return invoke("scrape_game", { systemPath, gamePath });
}

/** Manual search for one game: ScreenScraper (ROM match + text) and TheGamesDB, in one list */
export async function searchScrape(
  systemPath: string,
  gamePath: string,
  query: string,
  allSystems: boolean
): Promise<ScrapeSearch> {
  return invoke("search_scrape", { systemPath, gamePath, query, allSystems });
}

/** Small cover of a ScreenScraper result of the last search (data: URI, or null) */
export async function scrapeThumbnail(id: string): Promise<string | null> {
  return invoke("scrape_thumbnail", { id });
}

/** Full data of the picked result, written into the game as the policy says (not saved) */
export async function applyScrape(
  systemPath: string,
  gamePath: string,
  source: string,
  id: string
): Promise<ScrapeResult> {
  return invoke("apply_scrape", { systemPath, gamePath, source, id });
}

/** Scrape a whole system, or only `gamePaths` (e.g. the ROMs just added); `policy` = what may be
 * updated this time (missing = Settings) */
export async function scrapeSystem(
  systemPath: string,
  gamePaths?: string[],
  policy?: ScrapePolicy,
  /** Continue the run left halfway in this system (its games and rules) */
  resume?: boolean,
  /** Scrape again the games the scraper didn't find before (missing = skip them) */
  retryMisses?: boolean
): Promise<ScrapeRunResult> {
  return invoke("scrape_system", { systemPath, gamePaths, policy, resume, retryMisses });
}

/** Stop the running Scrape All (the game in progress finishes; what's done is saved) */
export async function cancelScrape(): Promise<void> {
  return invoke("cancel_scrape");
}

/** Scrape All left halfway in this system (app closed, crash or Stop), if any */
export async function getScrapeResume(systemPath: string): Promise<ScrapeResumeInfo | null> {
  return invoke("get_scrape_resume", { systemPath });
}

/** Region and language order the scraper uses (saved, or defaults from the app language) */
export async function getScrapeOrder(): Promise<{ regions: string[]; languages: string[] }> {
  return invoke("get_scrape_order");
}

/** What the scraper may update (saved, or derived from the old "media to download" list) */
export async function getScrapePolicy(): Promise<ScrapePolicy> {
  return invoke("get_scrape_policy");
}

/** Swap two media types (gamelist fields, e.g. "image" and "thumbnail") in the given games */
export async function swapMedia(systemPath: string, gamePaths: string[], fieldA: string, fieldB: string, task?: string): Promise<SwapResult> {
  return invoke("swap_media", { systemPath, gamePaths, fieldA, fieldB, task });
}

/** Games whose cover and screenshot look swapped */
export async function detectSwappedMedia(systemPath: string, task?: string): Promise<DetectResult> {
  return invoke("detect_swapped_media", { systemPath, task });
}

/** ROM files in the system folder that the gamelist doesn't have */
export async function listNewRoms(systemPath: string, task?: string): Promise<NewRom[]> {
  return invoke("list_new_roms", { systemPath, task });
}

/** Move files of the system folder to the system trash (only paths inside that folder) */
export async function trashFiles(systemPath: string, paths: string[], task?: string): Promise<TrashResult> {
  return invoke("trash_files", { systemPath, paths, task });
}

/** Games of the gamelist whose ROM file/folder no longer exists */
export interface MissingRoms {
  games: { path: string; name: string }[];
  /** Every ROM is missing: the folder or drive is probably not connected */
  all_missing: boolean;
}

export async function listMissingRoms(systemPath: string, task?: string): Promise<MissingRoms> {
  return invoke("list_missing_roms", { systemPath, task });
}

/** Add ROMs to the gamelist with the given names; returns how many were added */
export async function addNewRoms(systemPath: string, entries: NewRomEntry[], task?: string): Promise<number> {
  return invoke("add_new_roms", { systemPath, entries, task });
}

export async function findUnusedMedia(
  systemPath: string,
  task?: string
): Promise<UnusedMediaFile[]> {
  return invoke("find_unused_media", { systemPath, task });
}

/** Media files named after one game's ROM that the game doesn't use. */
export async function findGameLeftoverMedia(
  systemPath: string,
  gamePath: string
): Promise<UnusedMediaFile[]> {
  return invoke("find_game_leftover_media", { systemPath, gamePath });
}

/** Same file in more than one media type (optionally only one game) */
export async function findRepeatedMedia(systemPath: string, gamePath?: string, task?: string): Promise<RepeatedMedia[]> {
  return invoke("find_repeated_media", { systemPath, gamePath, task });
}

/** Gamelist media fields pointing to missing files (Classic; optionally only one game) */
export async function findBrokenMediaRefs(systemPath: string, gamePath?: string, task?: string): Promise<BrokenMediaRef[]> {
  return invoke("find_broken_media_refs", { systemPath, gamePath, task });
}

/** Remove those fields from the gamelist (one save, with backup); returns how many */
export async function clearMediaRefs(systemPath: string, refs: BrokenMediaRef[]): Promise<number> {
  return invoke("clear_media_refs", { systemPath, refs });
}

/** Send media files of the system to the trash (Classic: clears the gamelist fields using them) */
export async function trashMedia(systemPath: string, paths: string[], task?: string): Promise<TrashResult> {
  return invoke("trash_media", { systemPath, paths, task });
}

/** Lo que la vista previa de Renombrar necesita saber (ver `previewRequest` en utils/renameSources) */
export interface RenamePreviewOptions {
  sources: NameSource[];
  scraper: NameScraper;
  rules: boolean;
  keep: TagKeep;
  /** Para el título propuesto, que el backend repite hasta que no cambia */
  article: ArticleMode;
  rename_files: boolean;
  change_titles: boolean;
}

/** With gamePath, only that game is proposed (game detail panel). scraper: which one, for the "scraper" source. */
/** Vista previa de Renombrar: el nombre de fichero propuesto para cada juego (todos o `gamePaths`).
 *  El scraper solo se pregunta con `askScraper` (botón Buscar); si no, vale su caché. */
export async function renamePreview(
  systemPath: string,
  options: RenamePreviewOptions,
  gamePaths: string[] | undefined,
  askScraper: boolean,
  task?: string
): Promise<RenameEntry[]> {
  return invoke("rename_preview", { systemPath, options, gamePaths: gamePaths ?? null, askScraper, task });
}

export async function renameRoms(
  systemPath: string,
  renames: RenameRequest[],
  task?: string
): Promise<RenameResult> {
  return invoke("rename_roms", { systemPath, renames, task });
}

// ROM name cleanup rules
export async function getDefaultRenameRules(): Promise<RenameRule[]> {
  return invoke("get_default_rename_rules");
}

export async function testRenameRules(name: string, rules: RenameRule[]): Promise<RuleTestResult> {
  return invoke("test_rename_rules", { name, rules });
}

export async function importRenameRules(filePath: string): Promise<RenameRule[]> {
  return invoke("import_rename_rules", { filePath });
}

/** Writes the enabled rules in the original rules.json format */
export async function exportRenameRules(rules: RenameRule[], destPath: string): Promise<void> {
  return invoke("export_rename_rules", { rules, destPath });
}

export async function listBackups(
  systemPath: string
): Promise<BackupEntry[]> {
  return invoke("list_backups", { systemPath });
}

export async function restoreBackup(
  systemPath: string,
  backupFilename: string
): Promise<void> {
  return invoke("restore_backup", { systemPath, backupFilename });
}

export async function deleteBackup(
  systemPath: string,
  backupFilename: string
): Promise<void> {
  return invoke("delete_backup", { systemPath, backupFilename });
}

/** Copies a picked file as a game's media using the active profile's naming.
 * Returns the value to store in the game field. */
export async function setGameMedia(
  systemPath: string,
  gamePath: string,
  field: string,
  source: string
): Promise<string> {
  return invoke("set_game_media", { systemPath, gamePath, field, source });
}

export async function scanGameMedia(
  systemPath: string,
  gamePath: string
): Promise<Record<string, string>> {
  return invoke("scan_game_media", { systemPath, gamePath });
}

/** «Exportar a Pegasus»: lo que ha pasado al escribir el metadata.pegasus.txt de cada sistema */
export interface PegasusExport {
  systems: number;
  changed: number;
  games: number;
  /** Media left out: outside the ROM folder's parent, the path wouldn't exist on the Pegasus device */
  skipped_media: number;
  errors: string[];
  stopped: boolean;
}

/** A RetroArch core ES-DE uses for a system (the first one is the suggested one) */
export interface PegasusCore {
  label: string;
  core: string;
}

/** RetroArch cores of each system, by folder name */
export async function pegasusCores(systemNames: string[]): Promise<Record<string, PegasusCore[]>> {
  return invoke("pegasus_cores", { systemNames });
}

/** Pegasus device worked out from the launch commands already in the files (null = none there) */
export async function pegasusProposal(systemPaths: string[]): Promise<PegasusTarget | null> {
  return invoke("pegasus_proposal", { systemPaths });
}

export async function exportPegasus(systemPaths: string[], skipAssets: string[], task?: string): Promise<PegasusExport> {
  return invoke("export_pegasus", { systemPaths, skipAssets, task });
}

export async function exportGamelist(
  systemPath: string,
  format: string,
  outputPath: string
): Promise<string> {
  return invoke("export_gamelist", { systemPath, format, outputPath });
}

export async function switchImageType(
  systemPath: string,
  primarySubfolder: string,
  fallbackSubfolders: string[]
): Promise<GameList> {
  return invoke("switch_image_type", {
    systemPath,
    primarySubfolder,
    fallbackSubfolders,
  });
}

// Where a system's data lives with the active profile (shown in the system summary)
export interface SystemLocations {
  structure: "classic" | "esde";
  rom_dir: string;
  gamelist_path: string;
  gamelist_exists: boolean;
  rom_dir_exists: boolean;
  backups_dir: string;
  backups_exists: boolean;
  media_dir: string;
  media_dir_exists: boolean;
  media_folders: { folder: string; path: string; files: number }[];
  collections_dir: string;
  collections_exists: boolean;
}

/** Abre una carpeta en el Finder/Explorador (lo de dentro) o, si es un fichero, su carpeta con él seleccionado */
export async function openLocation(path: string): Promise<void> {
  return invoke("open_location", { path });
}

export async function systemLocations(systemPath: string): Promise<SystemLocations> {
  return invoke("system_locations", { systemPath });
}

// DAT files (per system)
export interface DatSummary {
  name: string;
  games: number;
  clones: number;
  bios: number;
  /** Saved with ROM CRCs (DATs associated before can't be checked by content: pick them again) */
  has_crcs: boolean;
}

export interface DatMark {
  game_path: string;
  /** "clone" | "bios" | "device" */
  kind: string;
  parent: string | null;
}

export interface DatMissing {
  name: string;
  description: string;
  cloneof: string | null;
  year: string;
  manufacturer: string;
  /** Beta, proto, demo, sample, pirate, hack, Unl... (doesn't count to complete the collection) */
  unwanted: boolean;
}

/** A missing game with all its versions; the first is the preferred one (Settings region/language order) */
export interface DatGroup {
  versions: DatMissing[];
  /** Every version is unwanted */
  unwanted: boolean;
}

/** How much of the DAT's collection is there: games (not versions), unwanted ones left out */
export interface DatProgress {
  dat: string;
  have: number;
  total: number;
  /** 0 = matched only by file name */
  content_matched: number;
  has_crcs: boolean;
}

export interface DatReport {
  summary: DatSummary;
  /** Every missing version on its own */
  missing: DatMissing[];
  /** The missing games, versions grouped */
  missing_groups: DatGroup[];
  progress: DatProgress;
  unknown_files: string[];
  marks: DatMark[];
  names: { game_path: string; current: string | null; proposed: string }[];
  /** Files recognised by content (CRC already in the cache) */
  content_matched: number;
}

export async function setSystemDat(systemPath: string, datPath: string): Promise<DatSummary> {
  return invoke("set_system_dat", { systemPath, datPath });
}

export async function clearSystemDat(systemPath: string): Promise<void> {
  return invoke("clear_system_dat", { systemPath });
}

/** null when the system has no DAT */
/** A source's placeholder: the same file (byte for byte) in many different games of the system */
export interface PlaceholderGroup {
  md5: string;
  size: number;
  fields: string[];
  games: number;
  files: { path: string; field: string; game_path: string; game_name: string }[];
}

/** A media file that is empty, not what its extension says, or cut short */
export interface DamagedMedia {
  path: string;
  field: string;
  game_path: string;
  game_name: string;
  damage: "empty" | "not_media" | "truncated";
  size: number;
  /** Scraper media types that fill this field (to download it again) */
  scraper_types: string[];
}

export async function findDamagedMedia(systemPath: string, gamePath?: string, task?: string): Promise<DamagedMedia[]> {
  return invoke("find_damaged_media", { systemPath, gamePath, task });
}

export async function findPlaceholderMedia(systemPath: string, task?: string): Promise<PlaceholderGroup[]> {
  return invoke("find_placeholder_media", { systemPath, task });
}

/** Add placeholders to the blocklist: the scraper won't save them again. Returns how many were new */
export async function learnPlaceholders(entries: { size: number; md5: string; field: string }[]): Promise<number> {
  return invoke("learn_placeholders", { entries });
}

export async function placeholderCount(): Promise<number> {
  return invoke("placeholder_count");
}

export async function forgetPlaceholders(): Promise<void> {
  return invoke("forget_placeholders");
}

/** "Export to device": what is exported and where */
export interface ExportOptions {
  dest: string;
  /** ROM folders of the systems */
  systems: string[];
  games: "all" | "favorites" | "visible";
  /** Media type folders to copy (covers, videos...) */
  media: string[];
  remove_extra: boolean;
}

export interface ExportPreview {
  copy_files: number;
  copy_bytes: number;
  up_to_date: number;
  remove_files: number;
  remove_sample: string[];
  games: number;
}

export interface DeviceChange {
  system_path: string;
  system: string;
  game_path: string;
  name: string;
  field: "favorite" | "hidden" | "playcount" | "lastplayed" | "gametime";
  from: string | null;
  to: string | null;
}

export async function planExport(options: ExportOptions): Promise<ExportPreview> {
  return invoke("plan_export", { options });
}

/** Copies the selection (emits export-progress); cancelExport stops it between files */
export async function runExport(options: ExportOptions): Promise<{ copied: number; removed: number; failed: string[]; stopped: boolean }> {
  return invoke("run_export", { options });
}

export async function cancelExport(): Promise<void> {
  return invoke("cancel_export");
}

/** What changed in the destination (favourite, hidden, play stats) */
export async function pullChanges(dest: string, systems: string[]): Promise<DeviceChange[]> {
  return invoke("pull_changes", { dest, systems });
}

export async function applyPull(changes: DeviceChange[]): Promise<number> {
  return invoke("apply_pull", { changes });
}

/** "Compare with another folder": one side of a game (size of all its files, newest date) */
export interface CompareSide {
  size: number;
  modified: number;
  files: number;
}

export interface CompareGame {
  path: string;
  name: string;
  here: CompareSide | null;
  there: CompareSide | null;
}

export interface SystemCompare {
  system: string;
  only_here: CompareGame[];
  only_there: CompareGame[];
  different: CompareGame[];
  same: number;
}

/** A game copied to the other folder ("there") or into the library ("here") */
export interface CompareAction {
  system: string;
  game_path: string;
  to: "here" | "there";
}

/** Compares the library with `dest` (emits compare-progress; cancelCompare stops it) */
export async function compareFolders(dest: string, checkCrc: boolean): Promise<{ systems: SystemCompare[] }> {
  return invoke("compare_folders", { dest, checkCrc });
}

export async function applyCompare(
  dest: string,
  actions: CompareAction[],
): Promise<{ to_there: number; to_here: number; replaced: number; failed: string[]; stopped: boolean }> {
  return invoke("apply_compare", { dest, actions });
}

export async function cancelCompare(): Promise<void> {
  return invoke("cancel_compare");
}

/** "Convert to CHD": where chdman is (null = not found) */
export async function chdStatus(): Promise<{ path: string | null; version: string | null }> {
  return invoke("chd_status");
}

export interface ChdCandidate {
  path: string;
  name: string;
  /** Discs converted (relative to the system folder) */
  discs: string[];
  size: number;
  /** "exists" = there is already a .chd with that name */
  blocked: "exists" | null;
}

export async function listChdCandidates(systemPath: string, task?: string): Promise<{ supported: boolean; games: ChdCandidate[] }> {
  return invoke("list_chd_candidates", { systemPath, task });
}

export interface ChdResult {
  converted: number;
  skipped: string[];
  failed: string[];
  originals_failed: string[];
  bytes_before: number;
  bytes_after: number;
  stopped: boolean;
}

/** Converts the games (emits chd-progress; cancelChd stops the running chdman) */
export async function convertToChd(
  systemPath: string,
  gamePaths: string[],
  originals: "trash" | "keep" | "subfolder",
  subfolder?: string,
): Promise<ChdResult> {
  return invoke("convert_to_chd", { systemPath, gamePaths, originals, subfolder });
}

export async function cancelChd(): Promise<void> {
  return invoke("cancel_chd");
}

/** BIOS list (libretro System.dat) downloaded in Settings */
export interface BiosListStatus {
  downloaded: boolean;
  downloaded_at: number | null;
  files: number;
}

export interface BiosCheck {
  name: string;
  status: "ok" | "missing" | "mismatch";
  expected_md5: string | null;
  found: string | null;
}

export interface SystemBios {
  system: string;
  section: string;
  ok: number;
  total: number;
  files: BiosCheck[];
}

export async function biosStatus(): Promise<BiosListStatus> {
  return invoke("bios_status");
}

export async function biosDownload(): Promise<BiosListStatus> {
  return invoke("bios_download");
}

export async function biosDelete(): Promise<void> {
  return invoke("bios_delete");
}

/** BIOS folder proposed for a profile without one */
export async function suggestedBiosDir(profile: Profile): Promise<string | null> {
  return invoke("suggested_bios_dir", { profile });
}

/** BIOS of these systems (folder names) in the profile's BIOS folder; null = list not downloaded */
export async function checkBios(systems: string[]): Promise<{ bios_dir: string | null; systems: SystemBios[] } | null> {
  return invoke("check_bios", { systems });
}

/** The last file operation that can be undone, or null («order» = the steps of Put it all in order) */
export interface UndoInfo {
  kind: "rename" | "move" | "normalize" | "swap" | "set_aside" | "order";
  system: string;
  files: number;
}

export async function undoStatus(): Promise<UndoInfo | null> {
  return invoke("undo_status");
}

/** Undoes the last rename / move / normalize / swap (files, gamelists, collections) */
export async function undoLast(): Promise<{ restored: number; skipped: string[] }> {
  return invoke("undo_last");
}

/** Junta las operaciones siguientes en una sola para Deshacer (Ponerlo todo en orden) */
export async function undoGroupBegin(): Promise<void> {
  return invoke("undo_group_begin");
}

/** Cierra ese grupo: se deshace todo de una vez */
export async function undoGroupEnd(systemPath: string): Promise<void> {
  return invoke("undo_group_end", { systemPath });
}

/** Lo que se apartó a la carpeta de apartados del perfil */
export interface SetAsideResult {
  moved: number;
  skipped: string[];
  folder: string;
}

/** Aparta juegos (ROM + medios) a la carpeta de apartados y los quita de la gamelist.
 *  Sin carpeta elegida falla con «no_set_aside_dir». */
export async function setAsideGames(systemPath: string, gamePaths: string[], task?: string): Promise<SetAsideResult> {
  return invoke("set_aside_games", { systemPath, gamePaths, task });
}

/** Aparta ficheros de medios (sobrantes o dañados) a la carpeta de apartados */
export async function setAsideMedia(systemPath: string, paths: string[], task?: string): Promise<SetAsideResult> {
  return invoke("set_aside_media", { systemPath, paths, task });
}

/** «Volver a revisar» (o tras scrapear): olvida lo guardado de las comprobaciones del sistema */
export async function forgetSystemStatus(systemPath: string): Promise<void> {
  return invoke("forget_system_status", { systemPath });
}

/** Guarda la foto del último estado del sistema (se enseña al volver a entrar, sin analizar) */
export async function saveStatusSnapshot(systemPath: string, snapshot: unknown): Promise<void> {
  return invoke("save_status_snapshot", { systemPath, snapshot });
}

/** La foto guardada del estado del sistema (null si no hay) */
export async function loadStatusSnapshot<T>(systemPath: string): Promise<T | null> {
  return invoke("load_status_snapshot", { systemPath });
}

/** Copia de la gamelist con etiqueta (p. ej. «order», antes de Ponerlo todo en orden) */
export async function backupLabeled(systemPath: string, label: string): Promise<void> {
  return invoke("backup_labeled", { systemPath, label });
}

/** One version of a game in "Best version" (tags read from the file name) */
export interface GameVersion {
  game_path: string;
  name: string;
  file: string;
  tags: { regions: string[]; languages: string[]; revision: number; unwanted: boolean; verified: boolean };
  chosen: boolean;
}

/** Versions of one game with the proposed one; reason: not_unwanted | region | language | revision | verified | shortest */
export interface VersionGroup {
  title: string;
  reason: string;
  versions: GameVersion[];
}

/** Groups of versions of the same game (by DAT if any, else by name) with the preferred one proposed */
export async function bestVersions(systemPath: string, task?: string): Promise<VersionGroup[]> {
  return invoke("best_versions", { systemPath, task });
}

/** Translate texts with DeepL to the app language (en, es, fr, pt, it, de); text null = already in that language */
export async function translateTexts(texts: string[], target: string): Promise<{ text: string | null }[]> {
  return invoke("translate_texts", { texts, target });
}

/** ROM subfolders of a system (relative, with "/"), for "Move to..." */
export async function listSubfolders(systemPath: string): Promise<string[]> {
  return invoke("list_subfolders", { systemPath });
}

/** Move games to another system or subfolder with their files, media, gamelist entry and collections */
export async function moveGames(
  systemPath: string,
  gamePaths: string[],
  destSystemPath: string,
  destSubfolder?: string,
  task?: string
): Promise<{ moved: number; skipped: string[] }> {
  return invoke("move_games", { systemPath, gamePaths, destSystemPath, destSubfolder, task });
}

export async function datReport(systemPath: string, task?: string): Promise<DatReport | null> {
  return invoke("dat_report", { systemPath, task });
}

/** Progress of the system's collection against its DAT (null without a DAT); cached like the system status */
export async function datProgress(systemPath: string): Promise<DatProgress | null> {
  return invoke("dat_progress", { systemPath });
}

/** "Check by content": computes the missing ROM CRCs (emits dat-crc-progress); returns the files the DAT recognises */
export async function datComputeCrcs(systemPath: string): Promise<number> {
  return invoke("dat_compute_crcs", { systemPath });
}

// Duplicates
export interface DuplicateGroup {
  /** "screenscraper_id" | "hash" | "similar_name" */
  reason: string;
  /** Extra detail (the ScreenScraper ID) */
  detail: string | null;
  games: Game[];
  /** Suggested game to keep (path), for "Mark automatically" */
  keep: string;
  /** Why it stays: best.reason_* keys + "media" | "data" */
  keep_reason: string;
  /** Media files of each game, same order as games */
  media: number[];
  /** Favourite or played (same order as games): never marked automatically */
  protected: boolean[];
  /** Some version has several discs: each version goes or stays with all its discs (label only) */
  discs: boolean;
  /** Version of each game (same order as `games`): the discs of one version share it */
  versions: number[];
}

export async function findDuplicates(systemPath: string, task?: string): Promise<DuplicateGroup[]> {
  return invoke("find_duplicates", { systemPath, task });
}

export interface RemoveResult {
  removed: number;
  files: string[];
  failed: string[];
}

/** Remove games from the gamelist and send their ROM + media to the trash (dryRun: only list) */
export async function removeGamesWithFiles(systemPath: string, gamePaths: string[], dryRun: boolean, task?: string, permanent = false): Promise<RemoveResult> {
  return invoke("remove_games_with_files", { systemPath, gamePaths, dryRun, permanent, task });
}

// Collections
export interface DiscGroup {
  base_name: string;
  files: string[];
}

export async function detectMultidiscGames(systemPath: string, task?: string): Promise<DiscGroup[]> {
  return invoke("detect_multidisc_games", { systemPath, task });
}

export async function generateM3uPlaylists(systemPath: string, groups: DiscGroup[]): Promise<string[]> {
  return invoke("generate_m3u_playlists", { systemPath, groups });
}

/** Writes the collection where the active profile keeps them (system folder or ES-DE collections/). */
export async function generateCollection(systemPath: string, name: string, gamePaths: string[]): Promise<string> {
  return invoke("generate_collection", { systemPath, name, gamePaths });
}

// Media normalizer (Classic profiles)
export async function planMediaNormalization(systemPath: string, gamePath?: string, task?: string): Promise<NormalizeItem[]> {
  return invoke("plan_media_normalization", { systemPath, gamePath, task });
}

export async function applyMediaNormalization(systemPath: string, items: NormalizeItem[], task?: string): Promise<NormalizeResult> {
  return invoke("apply_media_normalization", { systemPath, items, task });
}

// Entradas repetidas: la misma ROM más de una vez en la gamelist (repeated_entries.rs)
export interface RepeatedEntrySummary {
  name: string | null;
  year: string | null;
  developer: string | null;
  publisher: string | null;
  /** Su MD5 es el de la ROM */
  matches_rom: boolean;
  filled: number;
}

export interface RepeatedEntry {
  path: string;
  entries: RepeatedEntrySummary[];
  /** La que se queda (posición en `entries`) */
  keep: number;
  reason: "md5" | "complete" | "first";
}

export async function findRepeatedEntries(systemPath: string, gamePaths?: string[]): Promise<RepeatedEntry[]> {
  return invoke("find_repeated_entries", { systemPath, gamePaths });
}

export async function mergeRepeatedEntries(systemPath: string, gamePaths?: string[]): Promise<{ merged: number; removed: number }> {
  return invoke("merge_repeated_entries", { systemPath, gamePaths });
}

// Reaprovechar medios: sobrantes que son de un juego con otro nombre (y referencias rotas)
export async function findReusableMedia(systemPath: string, task?: string): Promise<ReusableMedia[]> {
  return invoke("find_reusable_media", { systemPath, task });
}

/** Incorpora esos ficheros al nombre unificado de su juego y tipo (se puede deshacer) */
export async function applyMediaReuse(
  systemPath: string,
  choices: { path: string; game_path: string; field: string }[],
  task?: string
): Promise<NormalizeResult> {
  return invoke("apply_media_reuse", { systemPath, choices, task });
}

// Structure migration (Classic <-> ES-DE). The target always keeps the source's ROM folder.
/** systems: only these systems (omit for all) */
export async function planMigration(
  source: Profile,
  target: Profile,
  mode: MigrationMode,
  systems?: string[]
): Promise<MigrationReport> {
  return invoke("plan_migration", { source, target, mode, systems });
}

export async function runMigration(
  source: Profile,
  target: Profile,
  mode: MigrationMode,
  systems?: string[]
): Promise<MigrationReport> {
  return invoke("run_migration", { source, target, mode, systems });
}

export async function detectPendingStructure(): Promise<PendingStructure | null> {
  return invoke("detect_pending_structure");
}

/** Qué perfiles están disponibles ahora (por id): su carpeta existe (una SD sin conectar, no) */
export async function profilesAvailable(profiles: Profile[]): Promise<Record<string, boolean>> {
  return invoke("profiles_available", { profiles });
}

// Folders
export async function addFolder(systemPath: string, folder: Folder): Promise<GameList> {
  return invoke("add_folder", { systemPath, folder });
}

export async function removeFolder(systemPath: string, folderPath: string): Promise<GameList> {
  return invoke("remove_folder", { systemPath, folderPath });
}

// Game statuses (game_status.rs): kept by meROMS; "completed" also goes to the gamelist
export type PlayStatus = "incomplete" | "finished" | "completed" | "abandoned" | "never";
export const PLAY_STATUSES: PlayStatus[] = ["incomplete", "finished", "completed", "abandoned", "never"];

export interface GameStatus {
  status?: PlayStatus;
  playing?: boolean;
  backlog?: boolean;
}

/** What to change; a missing field is left as it is. `status: null` clears it */
export interface StatusChange {
  status?: PlayStatus | null;
  playing?: boolean;
  backlog?: boolean;
}

export async function getGameStatuses(systemPath: string): Promise<Record<string, GameStatus>> {
  return invoke("get_game_statuses", { systemPath });
}

export async function setGameStatuses(systemPath: string, gamePaths: string[], change: StatusChange): Promise<Record<string, GameStatus>> {
  return invoke("set_game_statuses", { systemPath, gamePaths, change });
}

// Not found by the scraper (scrape_misses.rs): games a scrape didn't find, or marked by hand
export interface ScrapeMiss {
  /** When (Unix seconds): the last scrape that didn't find it, or when it was marked by hand */
  at: number;
  /** Marked by hand, not by a scrape */
  manual?: boolean;
}

/** The marks of a system's games (only the marked ones), by game path */
export async function getScrapeMisses(systemPath: string): Promise<Record<string, ScrapeMiss>> {
  return invoke("get_scrape_misses", { systemPath });
}

/** Mark (by hand, today) or unmark some games; returns their marks as they are now */
export async function setScrapeMisses(systemPath: string, gamePaths: string[], marked: boolean): Promise<Record<string, ScrapeMiss>> {
  return invoke("set_scrape_misses", { systemPath, gamePaths, marked });
}

// Saves (saves.rs): save games and states of a game, in the profile's saves folder
export interface SaveFile {
  path: string;
  name: string;
  kind: "save" | "state";
  /** State slot: 0 = .state, N = .stateN, -1 = .state.auto */
  slot: number | null;
  size: number;
  /** Unix seconds */
  modified: number;
  thumbnail: string | null;
}

export async function suggestedSavesDir(profile: Profile): Promise<string | null> {
  return invoke("suggested_saves_dir", { profile });
}

export async function listSaves(systemPath: string, gamePath: string): Promise<{ dir: string | null; files: SaveFile[] }> {
  return invoke("list_saves", { systemPath, gamePath });
}

export async function trashSave(file: string): Promise<void> {
  return invoke("trash_save", { file });
}

export async function backupSaves(systemPath: string, gamePath: string, dest: string): Promise<string> {
  return invoke("backup_saves", { systemPath, gamePath, dest });
}

export async function importSave(systemPath: string, gamePath: string, file: string): Promise<string> {
  return invoke("import_save", { systemPath, gamePath, file });
}

// Metadata tab (game_meta.rs)
export interface GameFiles {
  name: string;
  exists: boolean;
  is_dir: boolean;
  size: number;
  files: { path: string; size: number }[];
  archive: { name: string; size: number; crc: string }[] | null;
}

export interface GameHashes {
  target: string;
  inside_archive: boolean;
  size: number;
  crc: string;
  md5: string;
  sha1: string;
}

export interface DatMatch {
  dat: string;
  by: "content" | "name" | null;
  name: string | null;
  description: string | null;
  cloneof: string | null;
  bios: boolean;
}

export async function gameFiles(systemPath: string, gamePath: string): Promise<GameFiles> {
  return invoke("game_files", { systemPath, gamePath });
}

export async function gameHashes(systemPath: string, gamePath: string): Promise<GameHashes | null> {
  return invoke("game_hashes", { systemPath, gamePath });
}

export async function datGameInfo(systemPath: string, gamePath: string): Promise<DatMatch | null> {
  return invoke("dat_game_info", { systemPath, gamePath });
}

export async function rawGameFields(systemPath: string, gamePath: string): Promise<[string, string][]> {
  return invoke("raw_game_fields", { systemPath, gamePath });
}

export async function openManual(path: string): Promise<void> {
  return invoke("open_manual", { path });
}

// Global search (search.rs): games of every system of the active profile
export interface SearchHit {
  system_path: string;
  system_name: string;
  system_full_name: string;
  game_path: string;
  name: string;
  cover: string | null;
}

export async function searchGames(systemPaths: string[], query: string): Promise<SearchHit[]> {
  return invoke("search_games", { systemPaths, query });
}

/** Asks a long process to stop (between one game and the next); see `useTask` */
export async function cancelTask(task: string): Promise<void> {
  return invoke("cancel_task", { task });
}

/** The most common shape of a media type (gamelist field) in the system, for the grid cards; null = not enough images.
 *  Saved by the backend while the media folder doesn't change; force measures it again */
export async function usualMediaShape(systemPath: string, field: string, force?: boolean): Promise<MediaProfile | null> {
  return invoke("usual_media_shape", { systemPath, field, force: force ?? false });
}

/** Result of "Move/copy to another profile" */
export interface TransferResult {
  transferred: number;
  skipped: string[];
  media_unsupported: number;
  files_left: number;
  destination: string;
}

/** Takes a whole system (ROMs, media, gamelist, collections) to another saved profile */
export async function transferSystem(systemPath: string, targetProfile: string, mode: MigrationMode, task?: string): Promise<TransferResult> {
  return invoke("transfer_system", { systemPath, targetProfile, mode, task });
}

// Play (launch.rs): launch a game with ES-DE's configuration or the system's own command

/** What's missing to launch: an emulator or a core, and where it was looked for */
export interface LaunchMissing {
  kind: "emulator" | "core";
  name: string;
  searched: string[];
}

/** How a game would be launched: the final command, or what's missing */
export interface LaunchPlan {
  /** ES-DE emulator label (null with the own command) */
  label: string | null;
  custom: boolean;
  command: string | null;
  start_dir: string | null;
  missing: LaunchMissing | null;
  /** ES-DE doesn't know the system and there's no own command */
  no_config: boolean;
}

export interface LaunchOptions {
  /** ES-DE knows the system (otherwise only the own command) */
  known: boolean;
  options: { label: string; available: boolean }[];
  /** The one chosen in the gamelist (<alternativeEmulator>) */
  current: string | null;
}

/** Sent when the emulator closes (`game-exited`) */
export interface GameExited {
  system_path: string;
  game_path: string;
  seconds: number;
  /** The play counted (long enough) and was saved */
  counted: boolean;
  game: Game | null;
  error: string | null;
}

/** `emulator`: an ES-DE label for this time only (instead of the game's <altemulator>) */
export async function resolveLaunch(systemPath: string, gamePath: string, emulator?: string): Promise<LaunchPlan> {
  return invoke("resolve_launch", { systemPath, gamePath, emulator: emulator ?? null });
}

export async function launchOptions(systemPath: string): Promise<LaunchOptions> {
  return invoke("launch_options", { systemPath });
}

/** ES-DE emulator for the system (null = the default), saved in the gamelist */
export async function setSystemEmulator(systemPath: string, label: string | null): Promise<void> {
  return invoke("set_system_emulator", { systemPath, label });
}

/** Starts the game; `game-exited` comes when the emulator closes */
export async function launchGame(systemPath: string, gamePath: string, emulator?: string): Promise<void> {
  return invoke("launch_game", { systemPath, gamePath, emulator: emulator ?? null });
}

/** Closes the running emulator */
export async function stopGame(): Promise<void> {
  return invoke("stop_game");
}

/** A hand-picked emulator: on macOS, the executable inside a .app; otherwise the same path */
export async function appExecutable(path: string): Promise<string> {
  return invoke("app_executable", { path });
}

// Library statistics (library_stats.rs): the start screen's panel

export interface SystemStats {
  path: string;
  name: string;
  games: number;
  favorites: number;
  hidden: number;
  /** Games whose ROM is gone */
  missing: number;
  played: number;
  playcount: number;
  /** Seconds played */
  gametime: number;
  /** Games per play status (incomplete, finished...) and flag (playing, backlog) */
  statuses: Record<string, number>;
  /** Games with each media type (by gamelist field: image, video...) */
  media: Record<string, number>;
}

export interface TopGame {
  system_path: string;
  system_name: string;
  game_path: string;
  name: string;
  playcount: number;
  gametime: number;
  lastplayed: string | null;
  /** Its cover (gamelist `image`: relative to the system folder or absolute) */
  cover: string | null;
}

export interface LibraryStats {
  systems: SystemStats[];
  most_played: TopGame[];
  recent: TopGame[];
  /** Covers for the start screen's mosaic: most played and recent first, then random ones */
  mosaic: { system_path: string; image: string }[];
}

/** Disk space measured for a profile (bytes; measured_at = Unix seconds) */
export interface DiskUsage {
  measured_at: number;
  systems: { path: string; roms: number; media: number }[];
}

export async function libraryStats(systemPaths: string[], task?: string): Promise<LibraryStats> {
  return invoke("library_stats", { systemPaths, task });
}

/** Measures ROM and media space (slow: walks every folder) and saves it for the active profile */
export async function libraryDiskUsage(systemPaths: string[], task?: string): Promise<DiskUsage> {
  return invoke("library_disk_usage", { systemPaths, task });
}

export async function libraryDiskCached(): Promise<DiskUsage | null> {
  return invoke("library_disk_cached");
}

/** A library game for "Which game?" (start screen draw); hidden games are left out */
export interface LibraryGame {
  system_path: string;
  system_name: string;
  game_path: string;
  name: string;
  cover: string | null;
  year: string | null;
  genre: string | null;
  played: boolean;
  favorite: boolean;
}

export async function libraryGames(systemPaths: string[]): Promise<LibraryGame[]> {
  return invoke("library_games", { systemPaths });
}

/** New ROMs (not in the gamelist) and missing ones (in the gamelist, not on disk) of a system */
export interface RomChanges {
  new_roms: number;
  missing: number;
}

/** Counts per system path (the systems given, those with a gamelist) */
export async function romChanges(systemPaths: string[]): Promise<Record<string, RomChanges>> {
  return invoke("rom_changes", { systemPaths });
}

/** Start (or stop) watching the active profile's ROM folder; changes arrive as "roms-changed" */
export async function watchRoms(enabled: boolean): Promise<void> {
  return invoke("watch_roms", { enabled });
}

/** "Continue playing": games marked Playing first, then the last played (no hidden or done ones) */
export interface ContinueGame {
  system_path: string;
  system_name: string;
  game_path: string;
  name: string;
  cover: string | null;
  lastplayed: string | null;
  playing: boolean;
  /** Its latest save: date (unix seconds) and the newest state screenshot, if any */
  last_save: { modified: number; thumbnail: string | null } | null;
}

export async function continuePlaying(systemPaths: string[]): Promise<ContinueGame[]> {
  return invoke("continue_playing", { systemPaths });
}

// RetroAchievements (retroachievements.rs): the user's profile, a game's achievements and progress,
// and "Check achievements" for a whole system

export interface RaProfile {
  user: string;
  user_pic: string;
  points: number;
  true_points: number;
  rank: number | null;
  total_ranked: number | null;
  recent_games: { game_id: number; title: string; console: string; icon: string; last_played: string; achievements_total: number }[];
  recent_achievements: { title: string; description: string; points: number; badge: string; game_title: string; date: string; hardcore: boolean }[];
}

export interface RaAchievement {
  id: number;
  title: string;
  description: string;
  points: number;
  badge: string;
  badge_locked: string;
  earned: string | null;
  earned_hardcore: string | null;
  order: number;
}

export interface RaGameReport {
  /** RetroAchievements has this console */
  known_console: boolean;
  /** Its hash can be computed (not a disc system yet) */
  hashable: boolean;
  hash: string | null;
  /** "hash" = compatible ROM; "name" = the game has achievements, another version; "none" */
  matched: "hash" | "name" | "none";
  game: {
    id: number;
    title: string;
    icon: string;
    points: number;
    num_achievements: number;
    awarded: number;
    awarded_hardcore: number;
    achievements: RaAchievement[];
  } | null;
}

/** A game's mark after "Check achievements" (badge and filter) */
export interface RaMark {
  status: "compatible" | "other" | "none" | "unsupported";
  ra_id: number | null;
  achievements: number;
  awarded: number;
}

export interface RaCheckSummary {
  total: number;
  compatible: number;
  other: number;
  none: number;
  unsupported: number;
}

export async function raCheckAccount(): Promise<RaProfile> {
  return invoke("ra_check_account");
}

export async function raProfile(): Promise<RaProfile> {
  return invoke("ra_profile");
}

export async function raGame(systemPath: string, gamePath: string): Promise<RaGameReport> {
  return invoke("ra_game", { systemPath, gamePath });
}

export async function raCheckSystem(systemPath: string, task?: string): Promise<RaCheckSummary> {
  return invoke("ra_check_system", { systemPath, task });
}

export async function raSystemMarks(systemPath: string): Promise<Record<string, RaMark>> {
  return invoke("ra_system_marks", { systemPath });
}

// Eliminar un sistema entero (delete_system.rs)
export interface DeleteSystemPlan {
  name: string;
  rom_dir: string;
  media_dir: string | null;
  gamelist_dir: string | null;
  games: number;
  media_files: number;
  bytes: number;
  emulator_dirs: { name: string; bytes: number }[];
  saves_dir: string | null;
  saves_files: number;
  saves_bytes: number;
  collection_lines: number;
}

export interface DeleteSystemOptions {
  permanent: boolean;
  emulators: boolean;
  saves: boolean;
  external: boolean;
}

export async function planDeleteSystem(systemPath: string): Promise<DeleteSystemPlan> {
  return invoke("plan_delete_system", { systemPath });
}

export async function deleteSystem(systemPath: string, options: DeleteSystemOptions, task?: string): Promise<{ removed: number; failed: string[]; stopped: boolean }> {
  return invoke("delete_system", { systemPath, options, task });
}

// Importar ROMs de otra carpeta (import_roms.rs)
export interface ImportSource {
  kind: "classic" | "esde" | "loose";
  folder: string;
  esde_home: string | null;
  gamelist: string | null;
}

export interface ImportGame {
  path: string;
  name: string;
  status: "new" | "same_rom" | "other_version" | "taken";
  other: string | null;
  /** Misma ROM: la ruta de tu juego (el que se completa) */
  mine: string | null;
  /** Misma ROM: datos vacíos de tu juego que rellenaría */
  fills: number;
  /** Medios que trae (misma ROM: solo los que a tu juego le faltan) */
  media: string[];
  bytes: number;
  known_extension: boolean;
}

/** Un juego que ya tienes y se completa con lo del origen */
export interface ImportComplete {
  path: string;
  mine: string;
}

export interface ImportOptions {
  mode: MigrationMode;
  media: "all" | "required" | "none";
  required: string[];
}

export async function planImport(systemPath: string, folder: string, esdeHome: string | null, task?: string): Promise<{ source: ImportSource; games: ImportGame[] }> {
  return invoke("plan_import", { systemPath, folder, esdeHome, task });
}

export async function importRoms(
  systemPath: string,
  folder: string,
  esdeHome: string | null,
  paths: string[],
  complete: ImportComplete[],
  options: ImportOptions,
  task?: string
): Promise<{ imported: string[]; completed: string[]; skipped: string[]; media: number; stopped: boolean }> {
  return invoke("import_roms", { systemPath, folder, esdeHome, paths, complete, options, task });
}

// Arcade: which emulator runs each set ("Emulator per game")
/** Core ids: fbneo | mame | mame2010 | mame2003plus */
export type ArcadeCoreId = "fbneo" | "mame" | "mame2010" | "mame2003plus";

export interface ArcadeDatMeta {
  version: string;
  /** libretro | mamedev | standalone */
  source: string;
  updated: string;
  games: number;
}

export interface ArcadeStatus {
  cores: { id: ArcadeCoreId; dat: ArcadeDatMeta | null }[];
  /** Preference order (ids) */
  order: ArcadeCoreId[];
  mame_path: string | null;
  mame_version: string | null;
  /** Chosen MAME version for the "MAME - Current" DAT (null = the latest / the installed one) */
  mame_version_setting: string | null;
}

/** How a set is for one core */
export interface SetCheck {
  /** ok | needs (BIOS/parent/device/CHD missing) | wrong (another version) | absent | not_a_game */
  state: "ok" | "needs" | "wrong" | "absent" | "not_a_game";
  /** good | imperfect | preliminary | "" */
  driver: string;
  bios?: string;
  parent?: string;
  devices?: string[];
  chd?: string[];
  bad_chips: number;
  chips: number;
  missing_chips?: string[];
}

export interface ArcadeGame {
  path: string;
  name: string | null;
  /** Label Play would use now (null: own command or a system ES-DE doesn't know) */
  current: string | null;
  current_core: ArcadeCoreId | null;
  own_emulator: boolean;
  checks: Partial<Record<ArcadeCoreId, SetCheck>>;
  proposal: string | null;
  proposal_core: ArcadeCoreId | null;
}

export interface ArcadeReport {
  /** Cores with a DAT, in preference order */
  cores: ArcadeCoreId[];
  /** ES-DE emulators of the system: [label, available on this computer] */
  labels: [string, boolean][];
  custom: boolean;
  games: ArcadeGame[];
}

export async function arcadeStatus(): Promise<ArcadeStatus> {
  return invoke("arcade_status");
}

/** Published MAME versions ("0.289", ...) for the version picker */
export async function mameVersions(): Promise<string[]> {
  return invoke("mame_versions");
}

export async function arcadeDownload(coreId: ArcadeCoreId, task?: string): Promise<ArcadeDatMeta> {
  return invoke("arcade_download", { coreId, task });
}

export async function arcadeDelete(coreId: ArcadeCoreId): Promise<void> {
  return invoke("arcade_delete", { coreId });
}

/** The system's games (or only some) against each core's DAT; the whole system is cached */
export async function arcadeCheck(systemPath: string, gamePaths?: string[], task?: string): Promise<ArcadeReport> {
  return invoke("arcade_check", { systemPath, gamePaths: gamePaths ?? null, task });
}

/** An arcade file without its romset name and the one it should have (see `romset_names`) */
export interface RomsetFix {
  path: string;
  name?: string;
  /** File name now, without extension */
  current: string;
  /** Proposed romset name (null = unknown) */
  proposed: string | null;
  /** "backup" = from a gamelist backup, "dat" = recognised by its chips */
  source: "backup" | "dat" | null;
  core: ArcadeCoreId | null;
  /** "dat": the zip has every chip of the set */
  complete: boolean;
  conflict: "exists" | "duplicate" | null;
}

/** Arcade files renamed away from their romset name, with the name to give back */
export async function romsetNames(systemPath: string, task?: string): Promise<RomsetFix[]> {
  return invoke("romset_names", { systemPath, task });
}

/** Writes <altemulator> for those games (label null = back to the system's); backup + Undo */
export async function applyEmulators(systemPath: string, changes: { path: string; label: string | null }[]): Promise<number> {
  return invoke("apply_emulators", { systemPath, changes });
}
