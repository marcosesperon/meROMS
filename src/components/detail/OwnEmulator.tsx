import { useState } from "react";
import { useTranslation } from "../../i18n";
import type { Game } from "../../types";
import { showMessage } from "../../utils/dialogs";
import { setGameEmulator } from "../../utils/gameEmulator";
import { reportWithUndo } from "../../utils/undo";

/**
 * Ficha del juego (Metadatos): el emulador propio que tiene guardado el juego y un botón para
 * quitárselo, de modo que vuelva a jugarse con el del sistema. Vale para cualquier sistema; si el
 * juego no tiene emulador propio no pinta nada.
 */
export function OwnEmulator({ game, systemPath }: { game: Game; systemPath: string }) {
  const { t } = useTranslation();
  const [saving, setSaving] = useState(false);
  const own = game.altemulator?.trim();
  if (!own) return null;

  async function remove() {
    setSaving(true);
    try {
      await setGameEmulator(systemPath, game.path, null);
      await reportWithUndo(t("arcade.metaReset"));
    } catch (e) {
      await showMessage(String(e), "error");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-2">
      <p className="text-xs text-zinc-400">
        {t("arcade.metaPlaysWith", { emulator: own })}
        <span className="text-zinc-500"> ({t("arcade.ownEmulator")})</span>
      </p>
      <button onClick={remove} disabled={saving} className="px-3 py-1.5 text-xs bg-zinc-700 text-zinc-200 rounded hover:bg-zinc-600 disabled:opacity-50">
        {t("arcade.metaBackToSystem")}
      </button>
    </div>
  );
}
