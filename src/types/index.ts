import type { TranslationKeys } from "../i18n/en";
export interface Game {
  // XML attributes (the Rust struct serializes them as "@id" / "@source")
  "@id"?: string;
  "@source"?: string;

  // Core
  path: string;
  name?: string;
  sortname?: string;
  desc?: string;

  // Media: images
  image?: string;
  thumbnail?: string;
  marquee?: string;
  fanart?: string;
  titleshot?: string;
  boxback?: string;
  boxart?: string;
  cartridge?: string;
  wheel?: string;
  mix?: string;
  manual?: string;

  // Media: video
  video?: string;

  // Metadata
  rating?: string;
  releasedate?: string;
  developer?: string;
  publisher?: string;
  genre?: string;
  genreid?: string;
  players?: string;
  family?: string;
  arcadesystemname?: string;
  region?: string;
  lang?: string;

  // Boolean flags ("true"/"false")
  favorite?: string;
  hidden?: string;
  kidgame?: string;
  /** ES-DE «completed» ("true"/"false"); kept in step with the game status */
  completed?: string;

  // Play stats
  playcount?: string;
  lastplayed?: string;
  gametime?: string;

  // Emulation overrides
  emulator?: string;
  core?: string;
  /** ES-DE emulator label for this game (<altemulator>); Play uses it too */
  altemulator?: string;

  // Hashes
  hash?: string;
  md5?: string;
  crc32?: string;

  // RetroAchievements
  cheevosHash?: string;
  cheevosId?: string;
}

export interface Folder {
  path: string;
  name?: string;
  desc?: string;
  image?: string;
  thumbnail?: string;
}

export interface Provider {
  system?: string;
  software?: string;
  database?: string;
  web?: string;
}

export interface GameList {
  games: Game[];
  folders: Folder[];
  provider?: Provider;
}

export interface SystemInfo {
  name: string;
  full_name: string;
  path: string;
  has_gamelist: boolean;
  game_count: number;
  rom_count: number;
}

/** How a library is organised on disk */
export type StructureKind = "classic" | "esde";

/** A saved library: where the ROMs are and which structure it follows */
export interface Profile {
  id: string;
  name: string;
  kind: StructureKind;
  rom_root_path: string;
  /** ES-DE only: ES-DE data folder (has settings/, gamelists/, collections/…) */
  esde_home_path?: string;
  /** ES-DE only: media folder when it isn't <ES-DE>/downloaded_media */
  media_dir?: string;
  /** "Don't ask again": no prompt when systems are found in the other structure */
  skip_structure_prompt?: boolean;
  /** Last system opened with this profile (folder name), reopened on start */
  last_system?: string;
  /** BIOS folder (Tools > BIOS); missing = the usual one next to the ROM folder */
  bios_dir?: string;
  /** Saves folder (save games and states); missing = the usual one next to the ROM folder */
  saves_dir?: string;
  /** Folder where versions and media set aside go (Settings > My collection); undefined = none chosen */
  set_aside_dir?: string;
  /** How each system looks in this profile (key: `systemKey(name)`); missing = automatic */
  system_views?: Record<string, SystemView>;
  /** "Pegasus device": where Pegasus Frontend runs, to write each system's launch command; missing = none */
  pegasus_target?: PegasusTarget;
}

/** Device Pegasus runs on and how each system is launched there (Rust `PegasusTarget`) */
export interface PegasusTarget {
  platform: "android" | "windows" | "linux" | "macos" | "";
  /** Android: app name; Windows/macOS: executable path; Linux: "retroarch", "flatpak" or a path */
  retroarch: string;
  /** By `systemKey(name)`; missing = the suggested core */
  systems: Record<string, PegasusLaunch>;
}

export interface PegasusLaunch {
  kind: "core" | "custom" | "none";
  /** The core (genesis_plus_gx) or the own command */
  value: string;
}

/** Systems of the active profile that are in the other structure, and where to migrate them from */
export interface PendingStructure {
  /** May be a profile that is not saved (detected classic data, or ~/ES-DE) */
  source: Profile;
  systems: string[];
}

/** Paths read from an ES-DE folder's es_settings.xml */
export interface EsdeDetectedPaths {
  /** ES-DE data folder to use (portable: the "ES-DE" subfolder of the one picked) */
  esde_home: string;
  /** Portable install (ES-DE.exe or portable.txt next to the data folder) */
  portable: boolean;
  rom_root_path: string;
  media_dir: string;
  settings_found: boolean;
  legacy_gamelist_location: boolean;
}

export interface AppSettings {
  /** Legacy single ROM root (before profiles). Migrated by the backend; don't use. */
  rom_root_path?: string;
  profiles?: Profile[];
  active_profile_id?: string;
  /** ROM name cleanup rules; undefined = built-in defaults */
  rename_rules?: RenameRule[];
  ss_devid?: string;
  ss_devpassword?: string;
  ss_user?: string;
  ss_password?: string;
  ss_media_types?: string[];
  /** What the scraper may update (missing = derived from ss_media_types by the backend) */
  scrape_fields?: ScrapePolicy;
  /** ScreenScraper region / language order (missing = defaults from the app language) */
  ss_regions?: string[];
  /** Table view: visible columns in order with their widths (same for every system) */
  table_columns?: { id: string; width?: number }[];
  /** Last list view */
  last_view?: "grid" | "table" | "carousel";
  /** Grid order (missing = by name) */
  grid_sort?: "name" | "sortname" | "most_played" | "recent" | "playtime" | "release" | "rating";
  /** Clic en un juego: enseñarlo en el panel derecho ("panel", por defecto) o abrir la ficha a pantalla completa */
  click_action?: "panel" | "full";
  /** Carousel effects (floor reflection + glint): "auto" (missing) measures the computer, "on" always, "off" never */
  carousel_effects?: "auto" | "on" | "off";
  /** "auto" found this computer too slow for them (remembered, so it doesn't measure again) */
  carousel_effects_slow?: boolean;
  /** 3D boxes (grid and carousel) open and play the game's video after 2 s still on them (missing = yes) */
  box_video?: boolean;
  /** Watch the ROM folders for new and missing ROMs (missing = yes) */
  watch_roms?: boolean;
  /** Rewrite the system's metadata.pegasus.txt after every gamelist save (missing = no) */
  pegasus_auto?: boolean;
  /** Pegasus asset keys left out of metadata.pegasus.txt (missing = all exported) */
  pegasus_skip_assets?: string[];
  /** Donation prompt: unix seconds of the first launch, then of the last time it was shown */
  donation_prompt_at?: number;
  /** Look for a new version at start and once a day (missing = yes) */
  check_updates?: boolean;
  ss_languages?: string[];
  tgdb_apikey?: string;
  /** "Export to device": destinations used, with their selection */
  /** What the collection must meet (Settings > My collection; see CollectionRules) */
  collection_rules?: Partial<CollectionRules>;
  /** New ROMs: rename the added ones automatically (after scraping) with the rename options */
  new_roms_rename?: boolean;
  /** Rename window options (managed by the UI; see RenameOptions) */
  rename_options?: Partial<RenameOptions>;
  export_targets?: { dest: string; systems: string[]; games: "all" | "favorites" | "visible"; media: string[]; remove_extra: boolean }[];
  /** "Compare with another folder": the last folder compared */
  compare_dest?: string;
  /** "Convert to CHD": chdman chosen by hand (missing = found in the PATH or the usual places) */
  chdman_path?: string;
  /** Arcade: preferred cores when several run a set (fbneo, mame, mame2010, mame2003plus) */
  arcade_core_order?: string[];
  /** MAME version of the "MAME - Current" DAT (missing = the latest / the installed MAME) */
  arcade_mame_version?: string;
  /** Standalone MAME chosen by hand (missing = look for it) */
  mame_path?: string;
  /** DeepL API key, to translate descriptions */
  deepl_apikey?: string;
  /** RetroAchievements user name and web API key (retroachievements.org -> Settings) */
  ra_user?: string;
  ra_apikey?: string;
  /** Order of the games when a gamelist is written (missing = as they are) */
  gamelist_sort?: "name" | "path";
  media_paths?: MediaPathConfig[];
  grid_media_field?: string;
  /** Grid cards drawn as 3D game boxes (each system can override it in its view) */
  grid_boxes_3d?: boolean;
  /** App language: "es", "en", etc. */
  language?: string;
  /** Per-system configuration (aspect ratio, etc.) keyed by normalized system name */
  system_configs?: Record<string, SystemConfig>;
}

/** A system's view in a profile (its settings window); every missing field = automatic */
export interface SystemView {
  /** Grid media (gamelist field); missing = the global grid_media_field */
  grid_media?: string;
  /** Card shape ("3/4"); missing = measured from the media, else the fixed table */
  aspect_ratio?: string;
  /** Detail cover media; missing (or the game lacks it) = box art, then 3D box */
  cover?: string;
  /** Detail header background media; missing = fanart, screenshot, title screen */
  hero?: string;
  /** 3D boxes in the grid: "on" / "off"; missing = the global grid_boxes_3d */
  box3d?: "on" | "off";
  /** Own command to launch its games (with ES-DE's variables); missing = ES-DE's */
  launch_command?: string;
}

export interface SystemConfig {
  aspect_ratio?: string;
}

/** Available media fields that can be used as the grid image source */
export const GRID_MEDIA_OPTIONS: { id: string; labelKey: string }[] = [
  { id: "image", labelKey: "images.boxArt" },
  { id: "thumbnail", labelKey: "images.thumbnail" },
  { id: "marquee", labelKey: "images.marquee" },
  { id: "fanart", labelKey: "images.fanart" },
  { id: "titleshot", labelKey: "images.titleshot" },
  { id: "boxback", labelKey: "images.boxback" },
  { id: "boxart", labelKey: "images.boxart" },
  { id: "mix", labelKey: "images.mix" },
  { id: "wheel", labelKey: "images.wheel" },
  { id: "cartridge", labelKey: "images.cartridge" },
];

export interface ScrapeResult {
  game: Game;
  found: boolean;
}

export interface ScrapeProgress {
  current: number;
  total: number;
  game_name: string;
  /** ROM path of the game (the progress window offers a manual search for the ones not found) */
  game_path: string;
  status: string;
}

/** One result of a manual search (the full data is fetched with applyScrape once picked) */
export interface ScrapeCandidate {
  source: "screenscraper" | "thegamesdb" | "launchbox" | "arcadeitalia";
  id: string;
  name: string;
  system: string | null;
  year: string | null;
  developer: string | null;
  /** data: URI or public URL; ScreenScraper ones come later with scrapeThumbnail */
  thumbnail: string | null;
  /** ScreenScraper recognised the ROM file itself */
  rom_match: boolean;
}

/** How a Scrape All run ended */
export interface ScrapeRunResult {
  /** Ended by Stop: the rest can be continued from Scrape All */
  stopped: boolean;
}

/** Scrape All left halfway in a system */
export interface ScrapeResumeInfo {
  remaining: number;
  total: number;
  /** Unix seconds */
  started_at: number;
}

export interface ScrapeSearch {
  candidates: ScrapeCandidate[];
  /** Sources that failed (the others still give results) */
  errors: string[];
}

export interface UnusedMediaFile {
  path: string;
  relative: string;
  size: number;
  /** ES-DE: Classic-structure media still in the ROM folder (images/, videos/...) */
  leftover: boolean;
  /** For those, the ROM it belongs to by name */
  owner: string | null;
  /** ...and whether "Normalize media" would move it (ES-DE lacks that media); owned but not recoverable = an old copy */
  recoverable: boolean;
}

export interface BackupEntry {
  filename: string;
  path: string;
  timestamp: string;
  size: number;
  /** Por qué se hizo, si no es la copia de cada guardado («order» = antes de Ponerlo todo en orden) */
  label?: string;
}

export interface RenameEntry {
  current_path: string;
  current_name: string;
  game_title?: string;
  proposed_name: string;
  /** Título propuesto (ya estable: repetido hasta que no cambia); sin él, el título no cambia */
  proposed_title?: string;
  /** Which source gave the name; "current" = none did (current name cleaned by rules/tag boxes) */
  source: NameSource | "current";
  can_rename: boolean;
  /** Tracks of a .cue/.gdi renamed along with it (the ones named after the game) */
  tracks?: number;
  /** duplicate = another ROM would get the same name · exists = a different file has it */
  conflict?: "duplicate" | "exists";
  /** "scraper" source: ROM not asked yet (or the search stopped before it); Search asks */
  pending?: boolean;
  /** "scraper" source: the scraper didn't answer for this ROM (timeout...); Search retries it */
  unanswered?: boolean;
  /** Arcade: el fichero se queda con el nombre del romset; solo puede cambiar el título */
  file_locked?: boolean;
}

/** Qué hacer con las versiones que sobran: apartarlas (carpeta de apartados), ocultarlas o a la papelera */
export type VersionsAction = "set_aside" | "hide" | "trash";

/** Lo que debe cumplir la colección (Ajustes → Mi colección) */
export interface CollectionRules {
  /** Campos de datos que todo juego debería tener */
  required_data: string[];
  /** Campos de medios (los del filtro «Le falta…») que todo juego debería tener */
  required_media: string[];
  versions_action: VersionsAction;
  /** No tocar nunca favoritos ni jugados al quitar versiones */
  protect_played: boolean;
  /** Medios sobrantes y dañados: a la papelera o a la carpeta de apartados */
  leftover_media_action: "trash" | "set_aside";
}

/** Fuentes del nombre de fichero en Renombrar (en cadena: gana la primera que da nombre) */
export type NameSource = "dat" | "scraper" | "goodtools" | "scraper_title" | "title";

/** Qué tipos de etiqueta se quedan en el nombre de fichero */
export interface TagKeep {
  region: boolean;
  language: boolean;
  revision: boolean;
  status: boolean;
  dump: boolean;
  other: boolean;
}

/** Artículo en el título: como venga, al final («Zelda, The») o al principio («The Zelda») */
export type ArticleMode = "keep" | "end" | "front";

/** Opciones de la ventana de Renombrar (se guardan en Ajustes como rename_options) */
export interface RenameOptions {
  /** Fuentes activas, por prioridad */
  sources: NameSource[];
  /** Fuentes apagadas, para que no pierdan su sitio en la lista */
  disabled: NameSource[];
  scraper: NameScraper;
  /** Reglas de limpieza sobre el nombre (no sobre las etiquetas) */
  rules: boolean;
  keep: TagKeep;
  article: ArticleMode;
  renameFiles: boolean;
  changeTitles: boolean;
}
/** Scrapers que dan el nombre de fichero de la ROM (fuente «Scraper» de Renombrar) */
export type NameScraper = "screenscraper";

export interface RenameResult {
  gamelist: GameList;
  renamed: number;
  /** Games whose title changed */
  titled: number;
  skipped: string[];
}

/** ROM name cleanup rule (rules.json format of ES-DE-Roms-Renamer, plus "enabled") */
export interface RenameRule {
  pattern: string;
  replacement: string;
  description?: string;
  enabled: boolean;
}

export interface RuleTestResult {
  result: string;
  errors: { index: number; message: string }[];
}

export interface RenameRequest {
  current_path: string;
  /** New file name without extension (the current one = only the title changes) */
  new_name: string;
  /** New gamelist title (undefined = keep it) */
  new_title?: string;
}

/** What the scraper does with one data field or media type */
export type FieldPolicy = "overwrite" | "if_empty" | "keep";

export interface ScrapePolicy {
  data: Record<string, FieldPolicy>;
  media: Record<string, FieldPolicy>;
}

/** Image media types that can be swapped / re-typed (mirrors media::MEDIA_KINDS, ES-DE ones) */
export const SWAPPABLE_MEDIA: { field: keyof Game; labelKey: TranslationKeys }[] = [
  { field: "image", labelKey: "images.boxArt" },
  { field: "thumbnail", labelKey: "info.screenshot" },
  { field: "titleshot", labelKey: "images.titleshot" },
  { field: "boxart", labelKey: "images.boxart" },
  { field: "boxback", labelKey: "images.boxback" },
  { field: "marquee", labelKey: "images.marquee" },
  { field: "fanart", labelKey: "images.fanart" },
  { field: "mix", labelKey: "images.mix" },
  { field: "cartridge", labelKey: "images.cartridge" },
];

export interface SwapResult {
  swapped: number;
  skipped: string[];
}

export interface MediaFileInfo {
  path: string;
  width: number;
  height: number;
}

/** Usual size of covers / screenshots in a system */
export interface MediaProfile {
  width: number;
  height: number;
}

export interface DetectResult {
  cover_profile: MediaProfile | null;
  screenshot_profile: MediaProfile | null;
  /** The whole system looks the other way round (use "Swap media types") */
  looks_swapped: boolean;
  proposals: SwapProposal[];
}

/** A game whose cover and screenshot look swapped (compared with the system's usual sizes) */
export interface SwapProposal {
  game_path: string;
  game_name: string;
  cover: MediaFileInfo | null;
  screenshot: MediaFileInfo | null;
}

/** A ROM file in the system folder that isn't in the gamelist */
export interface NewRom {
  /** As it will go in the gamelist: "./sub/Game.sms" */
  path: string;
  proposed_name: string;
  /** false = extension not in the system's list (offered unchecked) */
  known_extension: boolean;
}

/** A gamelist media field pointing to a file that doesn't exist (Classic) */
export interface BrokenMediaRef {
  game_path: string;
  game_name: string;
  field: string;
  value: string;
}

/** A game with the same file in more than one media type */
export interface RepeatedMedia {
  game_path: string;
  game_name: string;
  keep_path: string;
  keep_field: string;
  remove: { path: string; field: string; size: number }[];
}

export interface TrashResult {
  trashed: number;
  failed: string[];
}

export interface NewRomEntry {
  path: string;
  name: string;
}

/** One proposed change of the media normalizer (Classic profiles) */
export interface NormalizeItem {
  game_path: string;
  game_name: string;
  field: string;
  from: string;
  to: string;
  from_relative: string;
  to_relative: string;
  /** move = file is moved/renamed · link = only the field changes · conflict = destination taken */
  status: "move" | "link" | "conflict";
}

/** Lo que un juego ya tiene de un tipo de medio (Reaprovechar medios) */
export interface CurrentMedia {
  path: string;
  relative: string;
  size: number;
  width: number | null;
  height: number | null;
}

/** Un sobrante (o el fichero de una referencia rota) que se puede incorporar a un juego */
export interface ReusableMedia {
  path: string;
  relative: string;
  size: number;
  width: number | null;
  height: number | null;
  game_path: string;
  game_name: string;
  /** Campo de la gamelist del tipo (image, fanart, video…) */
  field: string;
  /** Por qué se sabe de qué juego es (manual = asignado a mano en la ventana) */
  reason: "name" | "old_name" | "dat" | "mame" | "broken_ref" | "manual";
  current: CurrentMedia | null;
  /** Propuesta: quedarse con este (true) o con el actual (false) */
  keep_new: boolean;
  /** Arregla una referencia rota de la gamelist */
  fixes_broken: boolean;
}

export interface NormalizeResult {
  moved: number;
  linked: number;
  skipped: string[];
}

export type MigrationMode = "copy" | "move";

/** Per-system result (or preview) of a structure migration */
export interface MigrationSystemReport {
  name: string;
  has_gamelist: boolean;
  dest_gamelist_exists: boolean;
  /** Al juntar con la gamelist que ya había: juegos añadidos y juegos completados */
  games_added: number;
  games_filled: number;
  games: number;
  media_transferred: number;
  media_skipped_count: number;
  media_skipped: string[];
  media_unsupported: number;
  /** Classic -> ES-DE: legacy-named media that go over already renamed (included in media_transferred) */
  media_renamed: number;
}

export interface MigrationReport {
  dry_run: boolean;
  systems: MigrationSystemReport[];
  collections: string[];
  warnings: string[];
}

export interface MigrationProgress {
  current: number;
  total: number;
  system: string;
  /** Media file being copied/moved ("" when a system starts) */
  file: string;
}

export type ViewMode = "table" | "grid" | "carousel";
export type CurrentView = "browser" | "settings";

export const AVAILABLE_MEDIA_TYPES = [
  { id: "box-2D", label: "Box Art (2D)" },
  { id: "box-3D", label: "Box Art (3D)" },
  { id: "ss", label: "Screenshot" },
  { id: "sstitle", label: "Title Screen" },
  { id: "marquee", label: "Marquee" },
  { id: "wheel", label: "Wheel Logo" },
  { id: "wheel-hd", label: "Wheel Logo (HD)" },
  { id: "fanart", label: "Fan Art" },
  { id: "screenmarquee", label: "Screen Marquee" },
  { id: "mixrbv1", label: "Mix V1" },
  { id: "mixrbv2", label: "Mix V2" },
  { id: "video", label: "Video" },
  { id: "box-2D-back", label: "Back Cover" },
  { id: "support-2D", label: "Physical Media" },
  { id: "manuel", label: "Manual (PDF)" },
] as const;

export const DEFAULT_MEDIA_TYPES = ["box-2D", "ss", "marquee"];

/** Gamelist fields that can hold a media path */
export type MediaGameField =
  | "image" | "thumbnail" | "marquee" | "video" | "fanart" | "titleshot"
  | "boxback" | "boxart" | "wheel" | "mix" | "cartridge" | "manual";

export const MEDIA_GAME_FIELDS: MediaGameField[] = [
  "image", "thumbnail", "marquee", "video", "fanart", "titleshot",
  "boxback", "boxart", "wheel", "mix", "cartridge", "manual",
];

/**
 * Folder each scraper media type is saved to (ES-DE folder names, same in every profile).
 * Mirrors media::kind_for_scraper_type in Rust.
 */
export const MEDIA_TYPE_FOLDERS: Record<string, string> = {
  "box-2D": "covers",
  "box-3D": "3dboxes",
  ss: "screenshots",
  sstitle: "titlescreens",
  marquee: "marquees",
  wheel: "marquees",
  "wheel-hd": "marquees",
  fanart: "fanart",
  screenmarquee: "marquees",
  mixrbv1: "miximages",
  mixrbv2: "miximages",
  video: "videos",
  "box-2D-back": "backcovers",
  "support-2D": "physicalmedia",
  manuel: "manuals",
};

/** Per scraper media type: which gamelist field it fills (Classic structure only) */
export interface MediaPathConfig {
  /** Scraper media type ID (e.g. "box-2D", "ss") */
  mediaType: string;
  /** Legacy: folder used before the unified naming. Only a hint for the media normalizer. */
  subfolder?: string;
  /** Legacy: suffix used before the unified naming. Only a hint for the media normalizer. */
  suffix?: string;
  /** Which gamelist.xml field this maps to */
  gameField: MediaGameField;
}

/** Default field for each media type (meROMS' historical choice) */
export const DEFAULT_MEDIA_PATHS: MediaPathConfig[] = [
  { mediaType: "box-2D", gameField: "image" },
  { mediaType: "box-3D", gameField: "image" },
  { mediaType: "ss", gameField: "thumbnail" },
  { mediaType: "sstitle", gameField: "thumbnail" },
  { mediaType: "marquee", gameField: "marquee" },
  { mediaType: "wheel", gameField: "marquee" },
  { mediaType: "wheel-hd", gameField: "marquee" },
  { mediaType: "fanart", gameField: "image" },
  { mediaType: "screenmarquee", gameField: "marquee" },
  { mediaType: "mixrbv1", gameField: "image" },
  { mediaType: "mixrbv2", gameField: "image" },
  { mediaType: "video", gameField: "video" },
  { mediaType: "box-2D-back", gameField: "boxback" },
  { mediaType: "support-2D", gameField: "cartridge" },
  { mediaType: "manuel", gameField: "manual" },
];
