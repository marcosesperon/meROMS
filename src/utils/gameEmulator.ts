import { applyEmulators } from "../commands";
import { useAppStore } from "../store/useAppStore";
import type { Game } from "../types";

/**
 * Cambia el emulador propio de un juego (`<altemulator>`; `null` = lo quita y vuelve al del
 * sistema). Lo escribe en la gamelist (con copia y Deshacer) y también en memoria: si no, al
 * guardar el juego en el editor volvería a escribir el de antes.
 */
export async function setGameEmulator(systemPath: string, gamePath: string, label: string | null): Promise<void> {
  await applyEmulators(systemPath, [{ path: gamePath, label }]);
  const { games, selectedGame, refreshUndo } = useAppStore.getState();
  const patch = (g: Game): Game => (g.path === gamePath ? { ...g, altemulator: label ?? undefined } : g);
  useAppStore.setState({ games: games.map(patch), selectedGame: selectedGame ? patch(selectedGame) : selectedGame });
  refreshUndo();
}
