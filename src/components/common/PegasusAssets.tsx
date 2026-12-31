import { useTranslation } from "../../i18n";
import type { TranslationKeys } from "../../i18n/en";

/**
 * Casillas «Medios que se exportan» del metadata.pegasus.txt. Cada una es una clave `assets.*`
 * de Pegasus (la misma que `ASSETS` en `commands/pegasus.rs`); se guarda la lista de las
 * desmarcadas (`pegasus_skip_assets`), así sin nada guardado sale todo. Se usa en Ajustes y en
 * la ventana «Exportar a Pegasus…».
 */
const ASSETS: { key: string; label: TranslationKeys }[] = [
  { key: "boxFront", label: "filter.media.image" },
  { key: "boxBack", label: "filter.media.boxback" },
  { key: "screenshot", label: "filter.media.thumbnail" },
  { key: "titlescreen", label: "filter.media.titleshot" },
  { key: "logo", label: "pegasus.assetLogo" },
  { key: "cartridge", label: "filter.media.cartridge" },
  { key: "background", label: "filter.media.fanart" },
  { key: "video", label: "filter.media.video" },
];

interface PegasusAssetsProps {
  /** Claves desmarcadas (undefined = todas marcadas) */
  skip: string[] | undefined;
  /** Nueva lista de desmarcadas; undefined cuando vuelven a estar todas */
  onChange: (skip: string[] | undefined) => void;
}

export function PegasusAssets({ skip, onChange }: PegasusAssetsProps) {
  const { t } = useTranslation();
  const skipped = skip ?? [];

  function toggle(key: string, on: boolean) {
    const next = on ? skipped.filter((k) => k !== key) : [...skipped, key];
    onChange(next.length > 0 ? next : undefined);
  }

  return (
    <div>
      <span className="block text-sm text-zinc-300 mb-2">{t("pegasus.assets")}</span>
      <div className="grid grid-cols-2 gap-x-4 gap-y-1.5">
        {ASSETS.map(({ key, label }) => (
          <label key={key} className="flex items-center gap-2 cursor-pointer text-sm text-zinc-300">
            <input
              type="checkbox"
              checked={!skipped.includes(key)}
              onChange={(e) => toggle(key, e.target.checked)}
              className="rounded border-zinc-600 bg-zinc-700 text-indigo-600"
            />
            {t(label)}
          </label>
        ))}
      </div>
    </div>
  );
}
