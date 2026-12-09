import type { CollectionRules, Game, RenameOptions } from "../types";
import {
  detectSwappedMedia,
  findDamagedMedia,
  findDuplicates,
  findPlaceholderMedia,
  findRepeatedMedia,
  findReusableMedia,
  findUnusedMedia,
  planMediaNormalization,
  renamePreview,
  arcadeCheck,
  type ArcadeReport,
  type ScraperStatus,
} from "../commands";
import { hasRomsetName, isCheckedArcadeSystem, notRomsetNamed, systemFolderOf } from "./arcade";
import { collectionRulesFrom } from "./collectionRules";
import { hasMedia, MEDIA_FILTER_FIELDS } from "./mediaFilter";
import { isBadReleaseDate } from "./format";
import { planRename, renameOptionsFrom, previewRequest } from "./renameSources";

/**
 * Estado del sistema: qué no cumple lo que pide «Mi colección» (Ajustes). Lo caro (versiones,
 * medios dañados, placeholders, sobrantes, cambiados, con nombre antiguo, nombres fuera de
 * formato) son las comprobaciones de cada herramienta, pedidas a la vez: cada número sale en
 * cuanto llega su parte. El backend guarda el resultado completo de cada una (memoria y disco,
 * `system_status.rs` `remember`), así que «Ver» abre la herramienta al momento y, si nada ha
 * cambiado, entrar en el sistema también es inmediato. Lo barato (datos y medios obligatorios)
 * se calcula aquí con lo que ya está en memoria.
 */

/** Cada línea del estado; también es el valor del filtro «Con problemas de…» de la lista */
export type IssueKind =
  | "newRoms"
  | "missingRoms"
  /** La misma ROM más de una vez en la gamelist */
  | "entries"
  | "versions"
  | "names"
  /** Arcade: ficheros sin el nombre del romset (el emulador no los encuentra) */
  | "romset"
  | "arrmSort"
  | "data"
  | "invalid"
  | "media"
  | "damaged"
  | "placeholders"
  | "unused"
  /** Sobrantes que son de un juego con otro nombre (Reaprovechar) */
  | "reuse"
  | "swapped"
  /** Carátulas y capturas al revés en todo el sistema (se intercambia el sistema entero) */
  | "swappedWhole"
  | "legacy"
  /** No encontrados por el scraper (solo informa: no hay nada que arreglar solo) */
  | "scrapeMiss"
  /** Arcade: el set no está completo para el emulador que usaría Jugar */
  | "arcade";

/** Nombres fuera de formato: juegos cuyo fichero o cuyo título cambiarían al renombrar */
export interface NamesStatus {
  files: string[];
  titles: string[];
}

/**
 * ROMs con la entrada repetida: la misma ruta en más de un `<game>`. Sale de los juegos en
 * memoria, sin preguntar al backend (qué entrada se queda lo decide la fusión, con el MD5).
 */
export function repeatedPaths(games: Game[]): Set<string> {
  const seen = new Set<string>();
  const repeated = new Set<string>();
  for (const g of games) {
    if (seen.has(g.path)) repeated.add(g.path);
    else seen.add(g.path);
  }
  return repeated;
}

/** Cuántos ficheros y de qué juegos */
export interface StatusItems {
  files: number;
  games: string[];
}

/** Lo caro del estado, parte por parte (una parte que no está es que aún no ha llegado) */
export interface StatusParts {
  /** Grupos de versiones del mismo juego (rutas), sin los de discos de un mismo juego */
  versions?: string[][];
  damaged?: StatusItems;
  placeholders?: StatusItems;
  /** Medios que no usa ningún juego (sin los que «Normalizar» recupera) */
  unused?: StatusItems;
  /** Sobrantes que se pueden incorporar a un juego (cuentan aparte de los que sobran de verdad) */
  reuse?: StatusItems;
  swapped?: StatusItems;
  /** Todo el sistema parece al revés (mejor «Intercambiar tipos») */
  swappedWhole?: boolean;
  legacy?: StatusItems;
  /** Arcade: juegos cuyo set no va con su emulador, y cuántos tienen otro propuesto */
  /** Arcade: juegos que no van con su emulador, cuántos tienen otro propuesto y cuántos no (les faltan ficheros) */
  arcade?: { games: string[]; proposals: number; others: number };
}

/** Lo que el store guarda del estado del sistema abierto */
export interface CollectionStatusState {
  system: string;
  parts: StatusParts;
  names: NamesStatus | null;
  /** Comprobándose ahora (los números van llegando) */
  checking: boolean;
  /** Comprobaciones que fallaron (el resto vale igual) */
  errors: string[];
  /** Cuándo terminó la última comprobación (ms) */
  checkedAt: number | null;
  /** Sale de la foto guardada y, desde entonces, cambió el número de juegos o de ROMs: [antes, ahora] */
  changed?: { games: [number, number]; roms: [number, number] } | null;
}

/**
 * «Foto» del estado de un sistema, guardada en disco al terminar cada análisis sin errores. Al
 * volver a entrar en el sistema (también otro día) se enseña tal cual, sin analizar. Solo vale
 * con la misma versión de la app y las mismas opciones de Renombrar con que se hizo; los
 * números de juegos y ROMs sirven para avisar de que algo cambió por fuera.
 */
export interface StatusSnapshot {
  appVersion: string;
  renameKey: string;
  parts: StatusParts;
  names: NamesStatus | null;
  checkedAt: number;
  games: number;
  roms: number;
}

/** Lo que distingue unas opciones de Renombrar de otras (los «fuera de formato» dependen de ellas) */
export function renameKeyOf(renameOptions: unknown, scraper: unknown): string {
  return JSON.stringify([renameOptions ?? null, scraper ?? null]);
}

/** Juegos y ROMs de ahora frente a los de la foto; null si coinciden */
export function snapshotChanges(snapshot: StatusSnapshot, games: number, roms: number): CollectionStatusState["changed"] {
  if (snapshot.games === games && snapshot.roms === roms) return null;
  return { games: [snapshot.games, games], roms: [snapshot.roms, roms] };
}

/** Cuenta ficheros y juegos distintos */
function items(gamePaths: string[]): StatusItems {
  return { files: gamePaths.length, games: [...new Set(gamePaths.filter(Boolean))] };
}

/**
 * Las comprobaciones caras, cada una con lo que aporta al estado. Se lanzan a la vez y cada
 * una se enseña al llegar. «Medios repetidos» no sale en el estado: se pide para que la pestaña
 * «Sobrantes» de la ventana Medios también abra al momento.
 */
export function statusChecks(systemPath: string): { name: string; run: () => Promise<StatusParts> }[] {
  return [
    {
      name: "versions",
      run: () => findDuplicates(systemPath).then((groups) => ({ versions: groups.map((g) => g.games.map((x) => x.path)) })),
    },
    { name: "legacy", run: () => planMediaNormalization(systemPath).then((list) => ({ legacy: items(list.filter((i) => i.status !== "conflict").map((i) => i.game_path)) })) },
    { name: "swapped", run: () => detectSwappedMedia(systemPath).then((r) => ({ swapped: items(r.proposals.map((p) => p.game_path)), swappedWhole: r.looks_swapped })) },
    { name: "damaged", run: () => findDamagedMedia(systemPath).then((list) => ({ damaged: items(list.map((d) => d.game_path)) })) },
    { name: "placeholders", run: () => findPlaceholderMedia(systemPath).then((groups) => ({ placeholders: items(groups.flatMap((g) => g.files.map((f) => f.game_path))) })) },
    // Los que «Normalizar» recupera no sobran (cuentan como nombre antiguo)
    { name: "unused", run: () => findUnusedMedia(systemPath).then((files) => ({ unused: items(files.filter((f) => !f.recoverable).map(() => "")) })) },
    // Sobrantes con dueño (sin las referencias rotas, que no son ficheros de más)
    { name: "reuse", run: () => findReusableMedia(systemPath).then((list) => ({ reuse: items(list.filter((i) => i.reason !== "broken_ref").map((i) => i.game_path)) })) },
    { name: "repeated", run: () => findRepeatedMedia(systemPath).then(() => ({})) },
    // Arcade (solo si hay DAT de algún núcleo): qué sets no van con su emulador
    ...(isCheckedArcadeSystem(systemFolderOf(systemPath))
      ? [{ name: "arcade", run: () => arcadeCheck(systemPath).then((r) => ({ arcade: arcadeStatusOf(r) })) }]
      : []),
  ];
}

/** Lo que el estado cuenta del diagnóstico de arcade. Los ficheros sin nombre de romset no
 * cuentan aquí: ya salen en su propia línea y se arreglan devolviéndoles el nombre. */
function arcadeStatusOf(report: ArcadeReport): { games: string[]; proposals: number; others: number } {
  const bad = report.games.filter((g) => {
    const current = g.current_core ? g.checks[g.current_core] : undefined;
    return hasRomsetName(g) && !!current && current.state !== "ok" && current.state !== "not_a_game";
  });
  const proposals = bad.filter((g) => g.proposal).length;
  return { games: bad.map((g) => g.path), proposals, others: bad.length - proposals };
}

/** Lo que hace falta para saber qué juegos tienen cada problema */
export interface IssueContext {
  games: Game[];
  rules: CollectionRules;
  broken: Set<string>;
  isEsde: boolean;
  status: CollectionStatusState | null;
  missingRomPaths: Set<string>;
  /** Juegos que el scraper no encontró (o marcados a mano) */
  scrapeMisses: Set<string>;
}

/** Medios obligatorios que existen en esta estructura (ES-DE no tiene wheels) */
export function requiredMediaFields(rules: CollectionRules, isEsde: boolean): (keyof Game)[] {
  return MEDIA_FILTER_FIELDS.filter((m) => rules.required_media.includes(m.field as string) && !(isEsde && m.classicOnly)).map((m) => m.field);
}

/**
 * Datos no válidos del scraper: ScreenScraper llama «ZZZ(notgame):…» a las ROMs que conoce pero
 * que no son un juego, y versiones antiguas de meROMS (u otras herramientas) lo guardaron como
 * título. Con «#» detrás («#UNKNOWN GAME», «#NONGAME») no hay nombre que salvar; si no
 * («ZZZ(notgame):Game Boy Camera»), el nombre es bueno y solo sobra el prefijo.
 */
const NOT_GAME = /zzz\(notgame\):\s*/i;
const NOT_GAME_FIELDS: (keyof Game)[] = ["name", "sortname"];

export function hasNotGameData(game: Game): boolean {
  return NOT_GAME_FIELDS.some((f) => NOT_GAME.test(String(game[f] ?? "")));
}

/** Datos no válidos del scraper: el título «no es un juego» o la fecha en otro formato
 *  («1988-07-01», como se guardaba la de ScreenScraper; EmulationStation y ES-DE la leen mal) */
export function hasInvalidData(game: Game): boolean {
  return hasNotGameData(game) || isBadReleaseDate(game.releasedate);
}

/** El juego con esos datos arreglados: la fecha a AAAAMMDDTHHMMSS y el título sin «ZZZ(notgame)» */
export function withoutInvalidData(game: Game): Game {
  const fixed = withoutNotGameData(game);
  if (!isBadReleaseDate(fixed.releasedate)) return fixed;
  const digits = (fixed.releasedate ?? "").replace(/T.*$/, "").replace(/\D/g, "");
  const date = digits.length >= 8 ? `${digits.slice(0, 8)}T000000` : digits.length === 6 ? `${digits}01T000000` : digits.length === 4 ? `${digits}0101T000000` : undefined;
  return { ...fixed, releasedate: date };
}

/** El juego sin esos datos: el prefijo fuera o, si lo que sigue empieza por «#», el campo vacío */
export function withoutNotGameData(game: Game): Game {
  const next = { ...game } as Record<string, unknown>;
  for (const f of NOT_GAME_FIELDS) {
    const value = String(game[f] ?? "");
    const match = value.match(NOT_GAME);
    if (!match) continue;
    const rest = value.slice((match.index ?? 0) + match[0].length).trim();
    // El nombre para ordenar de ARRM («473 =-  ZZZ(notgame):X») no se salva: fuera entero
    if (rest.startsWith("#") || f === "sortname") delete next[f];
    else next[f] = rest;
  }
  return next as unknown as Game;
}

/**
 * Nombre para ordenar de ARRM («228 =-  0501 Future Warrior»): un número para fijar el orden y el
 * nombre que tenía el juego entonces. Tras renombrar ya no vale (ordena el juego como otro). Los
 * puestos a mano (sin «N =-» delante) no cuentan.
 */
const ARRM_SORTNAME = /^\s*\d+\s*=-/;

export function hasArrmSortname(game: Game): boolean {
  return ARRM_SORTNAME.test(game.sortname ?? "");
}

/** Le falta algún dato obligatorio */
export function lacksData(game: Game, rules: CollectionRules): boolean {
  return rules.required_data.some((field) => !String(game[field as keyof Game] ?? "").trim());
}

/** Datos obligatorios que le faltan (para «Revisar este juego») */
export function missingData(game: Game, rules: CollectionRules): string[] {
  return rules.required_data.filter((field) => !String(game[field as keyof Game] ?? "").trim());
}

/** Medios obligatorios que le faltan (campo vacío o que apunta a un fichero que no existe) */
export function missingMedia(game: Game, rules: CollectionRules, broken: Set<string>, isEsde: boolean): (keyof Game)[] {
  return requiredMediaFields(rules, isEsde).filter((field) => !hasMedia(game, field, broken));
}

/**
 * Juegos (rutas) con ese problema, para filtrar la lista. `null` = no se sabe todavía (el estado
 * no ha llegado) o el problema no es de juegos (ROMs nuevas, medios sobrantes).
 */
export function issueGames(kind: IssueKind, ctx: IssueContext): Set<string> | null {
  const parts = ctx.status?.parts;
  switch (kind) {
    case "data":
      return new Set(ctx.games.filter((g) => lacksData(g, ctx.rules)).map((g) => g.path));
    case "media":
      return new Set(ctx.games.filter((g) => missingMedia(g, ctx.rules, ctx.broken, ctx.isEsde).length > 0).map((g) => g.path));
    case "invalid":
      return new Set(ctx.games.filter(hasInvalidData).map((g) => g.path));
    case "arrmSort":
      return new Set(ctx.games.filter(hasArrmSortname).map((g) => g.path));
    case "missingRoms":
      return ctx.missingRomPaths;
    case "entries":
      return repeatedPaths(ctx.games);
    // Solo sale en sistemas arcade, así que aquí no hace falta mirar el sistema
    case "romset":
      return new Set(notRomsetNamed(ctx.games).map((g) => g.path));
    case "scrapeMiss":
      return ctx.scrapeMisses;
    case "names":
      return ctx.status?.names ? new Set([...ctx.status.names.files, ...ctx.status.names.titles]) : null;
    case "versions":
      return parts?.versions ? new Set(parts.versions.flat()) : null;
    case "arcade":
      return parts?.arcade ? new Set(parts.arcade.games) : null;
    case "damaged":
    case "placeholders":
    case "swapped":
    case "legacy":
    case "reuse":
      return parts?.[kind] ? new Set(parts[kind]!.games) : null;
    default:
      return null;
  }
}

/** Contexto a partir del estado del store (lo usan el filtro de la lista y el panel) */
export function issueContextOf(s: {
  games: Game[];
  settings: { collection_rules?: Partial<CollectionRules> };
  brokenMedia: Set<string>;
  collectionStatus: CollectionStatusState | null;
  missingRomPaths: Set<string>;
  scrapeMisses: Map<string, unknown>;
  isEsde: boolean;
}): IssueContext {
  return {
    games: s.games,
    rules: collectionRulesFrom(s.settings.collection_rules),
    broken: s.brokenMedia,
    isEsde: s.isEsde,
    status: s.collectionStatus,
    missingRomPaths: s.missingRomPaths,
    scrapeMisses: new Set(s.scrapeMisses.keys()),
  };
}

/**
 * Nombres fuera de formato: la vista previa de Renombrar con las opciones de Ajustes, solo con
 * la caché del scraper (no pregunta a nadie). Un fichero que no se puede renombrar por un
 * choque no cuenta: no hay nada que aplicar.
 */
export async function checkNames(systemPath: string, saved: Partial<RenameOptions> | undefined, scraper: ScraperStatus): Promise<NamesStatus> {
  const options = renameOptionsFrom(saved);
  const request = previewRequest(options, scraper);
  const entries = await renamePreview(systemPath, request, undefined, false);
  const plans = entries.map((e) => planRename(e, options));
  return {
    files: plans.filter((p) => p.fileChanges && !p.blocked).map((p) => p.entry.current_path),
    titles: plans.filter((p) => p.titleChanges).map((p) => p.entry.current_path),
  };
}
