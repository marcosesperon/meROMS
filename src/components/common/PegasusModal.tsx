import { useEffect, useState } from "react";
import { useTranslation } from "../../i18n";
import { useAppStore } from "../../store/useAppStore";
import { exportPegasus, pegasusProposal } from "../../commands";
import type { PegasusTarget, SystemInfo } from "../../types";
import { getActiveProfile } from "../../utils/profiles";
import { useTask } from "../../hooks/useTask";
import { TaskProgress } from "./TaskProgress";
import { useBlockClose } from "../../hooks/useBlockClose";
import { CloseButton } from "./CloseButton";
import { ProcessingLabel } from "./ProcessingLabel";
import { PegasusAssets } from "./PegasusAssets";
import { PegasusTargetForm } from "./PegasusTargetForm";

interface PegasusModalProps {
  open: boolean;
  system: SystemInfo | null;
  onClose: () => void;
}

/**
 * «Exportar a Pegasus…»: escribe el metadata.pegasus.txt (Pegasus Frontend) junto a las ROMs del
 * sistema abierto o de todos los del perfil. El trabajo lo hace `export_pegasus` en Rust.
 */
export function PegasusModal({ open, system, onClose }: PegasusModalProps) {
  const { t } = useTranslation();
  const systems = useAppStore((s) => s.systems);
  // Los medios que se exportan son un ajuste: cambiarlos aquí también lo guarda
  const skipAssets = useAppStore((s) => s.settings.pegasus_skip_assets);
  const patchSettings = useAppStore((s) => s.patchSettings);
  const settings = useAppStore((s) => s.settings);
  const updateSettings = useAppStore((s) => s.updateSettings);
  // Destino de Pegasus del perfil activo; si no hay, el deducido de los ficheros que ya existen
  const target = getActiveProfile(settings)?.pegasus_target ?? null;
  const [proposal, setProposal] = useState<PegasusTarget | null>(null);
  const [editing, setEditing] = useState(false);
  const [scope, setScope] = useState<"system" | "all">("system");
  const [result, setResult] = useState<{ text: string; errors: string[] } | null>(null);
  const task = useTask();
  // Escribiendo: no se puede cerrar (Cancelar sigue en la barra)
  useBlockClose(task.running);

  useEffect(() => {
    if (open) {
      setScope("system");
      setResult(null);
      setEditing(false);
      setProposal(null);
    }
  }, [open]);

  // Sin destino guardado: el `launch` que ya tengan los ficheros (de una exportación anterior o
  // escrito a mano) se propone en el asistente
  const hasTarget = target !== null;
  useEffect(() => {
    if (!open || hasTarget) return;
    const paths = systems.filter((s) => s.has_gamelist).map((s) => s.path);
    pegasusProposal(paths).then(setProposal).catch(() => setProposal(null));
  }, [open, hasTarget, systems]);

  if (!open || !system) return null;
  // Solo los sistemas con gamelist: sin ella no hay nada que exportar
  const withGamelist = systems.filter((s) => s.has_gamelist);

  /** Guarda el destino (o lo quita) en el perfil activo */
  async function saveTarget(next: PegasusTarget | null) {
    const active = getActiveProfile(settings);
    if (!active) return;
    await updateSettings({
      ...settings,
      profiles: (settings.profiles ?? []).map((p) => (p.id === active.id ? { ...p, pegasus_target: next ?? undefined } : p)),
    });
    setEditing(false);
  }

  function targetSummary(tg: PegasusTarget): string {
    const platform = tg.platform ? t(`pegasus.platform.${tg.platform}`) : "";
    return tg.platform === "linux" && tg.retroarch === "flatpak" ? `${platform} · Flatpak` : `${platform} · ${tg.retroarch}`;
  }

  async function start() {
    if (!system) return;
    const paths = scope === "system" ? [system.path] : withGamelist.map((s) => s.path);
    try {
      const r = await task.run((id) => exportPegasus(paths, skipAssets ?? [], id));
      if (!r) return;
      let text = t("pegasus.done", { systems: r.systems, games: r.games, changed: r.changed });
      if (r.skipped_media > 0) text += ` ${t("pegasus.skippedMedia", { n: r.skipped_media })}`;
      setResult({ text: r.stopped ? `${t("pegasus.stopped")} ${text}` : text, errors: r.errors });
    } catch (e) {
      setResult({ text: "", errors: [String(e)] });
    }
  }

  return (
    <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50">
      <div className="bg-zinc-800 border border-zinc-600 rounded-lg w-[520px] max-w-[calc(100vw-2rem)] flex flex-col mx-4">
        <div className="px-5 py-4 border-b border-zinc-700">
          <h3 className="text-base font-semibold text-zinc-100">{t("pegasus.title")}</h3>
          <p className="text-xs text-zinc-500 mt-1">{t("pegasus.intro")}</p>
        </div>

        {editing ? (
          <PegasusTargetForm
            initial={target ?? proposal}
            systems={withGamelist}
            onCancel={() => setEditing(false)}
            onSave={(next) => saveTarget(next).catch((e) => setResult({ text: "", errors: [String(e)] }))}
          />
        ) : task.running ? (
          <TaskProgress progress={task.progress} onCancel={task.cancel} cancelling={task.cancelling} />
        ) : (
          <div className="px-5 py-4 space-y-4">
            <div className="space-y-2 text-sm text-zinc-300">
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="radio" checked={scope === "system"} onChange={() => setScope("system")} className="text-indigo-600" />
                {t("pegasus.scopeSystem", { system: system.full_name })}
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="radio" checked={scope === "all"} onChange={() => setScope("all")} className="text-indigo-600" />
                {t("pegasus.scopeAll", { n: withGamelist.length })}
              </label>
            </div>
            {/* Destino: el equipo donde corre Pegasus, para escribir el comando de cada sistema */}
            <div className="p-3 bg-zinc-900/60 border border-zinc-700 rounded space-y-1">
              <div className="flex items-center gap-3">
                <span className="text-sm text-zinc-300 flex-1 min-w-0">
                  {t("pegasus.target")}:{" "}
                  <span className={target ? "text-zinc-100" : "text-zinc-500"}>{target ? targetSummary(target) : t("pegasus.targetNone")}</span>
                </span>
                {target && (
                  <button onClick={() => saveTarget(null).catch((e) => setResult({ text: "", errors: [String(e)] }))} className="text-xs text-zinc-400 hover:text-zinc-200">
                    {t("pegasus.removeTarget")}
                  </button>
                )}
                <button onClick={() => setEditing(true)} className="px-3 py-1 text-xs bg-zinc-700 text-zinc-200 rounded hover:bg-zinc-600">
                  {target ? t("pegasus.change") : t("pegasus.configure")}
                </button>
              </div>
              {!target && proposal && <p className="text-xs text-amber-400/90">{t("pegasus.targetFound")}</p>}
            </div>
            <PegasusAssets skip={skipAssets} onChange={(skip) => patchSettings({ pegasus_skip_assets: skip })} />
            <p className="text-xs text-zinc-500">{t("pegasus.keep")}</p>
            {result?.text && (
              <div className="p-3 bg-emerald-900/30 border border-emerald-700 rounded text-emerald-300 text-sm">{result.text}</div>
            )}
            {result && result.errors.length > 0 && (
              <div className="p-3 bg-red-900/30 border border-red-700 rounded text-red-300 text-xs space-y-1 max-h-40 overflow-y-auto">
                {result.errors.map((e) => (
                  <div key={e} className="break-all">{e}</div>
                ))}
              </div>
            )}
          </div>
        )}

        {!editing && <div className="border-t border-zinc-700 px-5 py-3 flex justify-end gap-3">
          <CloseButton onClick={onClose} />
          <button
            onClick={start}
            disabled={task.running}
            className="px-4 py-2 text-sm bg-indigo-600 text-white rounded hover:bg-indigo-500 disabled:opacity-50"
          >
            {task.running ? <ProcessingLabel /> : t("pegasus.export")}
          </button>
        </div>}
      </div>
    </div>
  );
}
