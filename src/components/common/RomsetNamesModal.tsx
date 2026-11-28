import { useEffect, useState } from "react";
import { useTranslation } from "../../i18n";
import { renameRoms, romsetNames, type RomsetFix } from "../../commands";
import { showMessage } from "../../utils/dialogs";
import { reportWithUndo } from "../../utils/undo";
import { CORE_NAMES } from "../../utils/arcadeSets";
import { useTask } from "../../hooks/useTask";
import { useBlockClose } from "../../hooks/useBlockClose";
import { TaskProgress } from "./TaskProgress";
import { CloseButton } from "./CloseButton";
import { ProcessingLabel } from "./ProcessingLabel";

interface RomsetNamesModalProps {
  open: boolean;
  systemPath: string;
  onClose: () => void;
  /** Después de renombrar (recargar los juegos) */
  onDone: () => void;
}

/** Se puede aplicar: hay nombre y no choca con nada */
const applicable = (f: RomsetFix) => !!f.proposed && !f.conflict;

/**
 * Herramientas → «Recuperar nombres de romset» (arcade): los emuladores arcade buscan el juego
 * por el nombre del zip (`sfa.zip`), así que un fichero renombrado con las reglas deja de
 * funcionar. Aquí se le devuelve su nombre: el que tenía según las copias de la gamelist o, si
 * no, el del set que reconocen sus chips en los DAT. Se aplica con el renombrado de siempre
 * (medios, colecciones, `.m3u` y Deshacer); el título no cambia.
 */
export function RomsetNamesModal({ open, systemPath, onClose, onDone }: RomsetNamesModalProps) {
  const { t } = useTranslation();
  const [fixes, setFixes] = useState<RomsetFix[] | null>(null);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [applying, setApplying] = useState(false);
  const findTask = useTask();
  const renameTask = useTask();
  useBlockClose(applying);

  async function find() {
    try {
      const list = await findTask.run((task) => romsetNames(systemPath, task));
      if (!list) return onClose();
      setFixes(list);
      setChecked(new Set(list.filter(applicable).map((f) => f.path)));
    } catch (e) {
      await showMessage(String(e), "error");
    }
  }

  useEffect(() => {
    if (!open) {
      setFixes(null);
      return;
    }
    find();
    return () => findTask.cancel();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, systemPath]);

  if (!open) return null;

  const ready = (fixes ?? []).filter(applicable);
  const selected = ready.filter((f) => checked.has(f.path));
  const unknown = (fixes ?? []).filter((f) => !f.proposed).length;

  async function apply() {
    if (selected.length === 0) return;
    setApplying(true);
    try {
      const requests = selected.map((f) => ({ current_path: f.path, new_name: f.proposed! }));
      const result = await renameTask.run((task) => renameRoms(systemPath, requests, task));
      if (!result) return;
      onDone();
      const skipped = result.skipped.length > 0 ? " " + t("romset.skipped", { count: result.skipped.length }) : "";
      await reportWithUndo(t("romset.applied", { count: result.renamed }) + skipped);
      await find();
    } catch (e) {
      await showMessage(String(e), "error");
    } finally {
      setApplying(false);
    }
  }

  const toggle = (path: string) =>
    setChecked((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });

  /** De dónde sale el nombre propuesto (o por qué no se puede poner) */
  function sourceText(f: RomsetFix): { text: string; warn: boolean } {
    if (!f.proposed) return { text: t("romset.unknown"), warn: true };
    if (f.conflict === "exists") return { text: t("romset.conflictExists"), warn: true };
    if (f.conflict === "duplicate") return { text: t("romset.conflictDuplicate"), warn: true };
    if (f.source === "backup") return { text: t("romset.fromBackup"), warn: false };
    const core = f.core ? CORE_NAMES[f.core as keyof typeof CORE_NAMES] ?? f.core : "";
    return { text: t("romset.fromDat", { core }) + (f.complete ? "" : " · " + t("romset.incomplete")), warn: !f.complete };
  }

  return (
    <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50">
      <div className="bg-zinc-800 border border-zinc-600 rounded-lg w-[820px] max-w-[calc(100vw-2rem)] h-[80vh] flex flex-col mx-4">
        <div className="px-5 py-4 border-b border-zinc-700">
          <h3 className="text-base font-semibold text-zinc-100">{t("romset.title")}</h3>
          <p className="text-xs text-zinc-500 mt-1">{t("romset.help")}</p>
        </div>

        <div className="flex-1 overflow-y-auto">
          {findTask.running || !fixes ? (
            <TaskProgress progress={findTask.progress} label={t("romset.checking")} onCancel={findTask.cancel} cancelling={findTask.cancelling} />
          ) : renameTask.running ? (
            <TaskProgress progress={renameTask.progress} label={t("romset.renaming")} onCancel={renameTask.cancel} cancelling={renameTask.cancelling} />
          ) : fixes.length === 0 ? (
            <p className="py-12 text-center text-sm text-emerald-400">{t("romset.allFine")}</p>
          ) : (
            <>
              {unknown > 0 && <p className="px-5 py-2 text-xs text-amber-300 border-b border-zinc-700/50">{t("romset.unknownHelp", { count: unknown })}</p>}
              <table className="w-full text-xs">
                <thead className="text-zinc-500">
                  <tr className="border-b border-zinc-700/50">
                    {/* Mismo margen que el resto de la ventana (px-5): casilla y última columna */}
                    <th className="w-12 pl-5 pr-2" />
                    <th className="text-left font-medium py-1.5">{t("romset.colNow")}</th>
                    <th className="text-left font-medium pl-2 pr-5">{t("romset.colName")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-700/30">
                  {fixes.map((f) => {
                    const source = sourceText(f);
                    const file = f.path.replace(/^\.\//, "");
                    return (
                      <tr key={f.path} className="hover:bg-zinc-700/20">
                        <td className="pl-5 pr-2">
                          {applicable(f) && (
                            <input type="checkbox" checked={checked.has(f.path)} onChange={() => toggle(f.path)} className="rounded border-zinc-600 bg-zinc-700 text-indigo-600" />
                          )}
                        </td>
                        <td className="py-1.5 pr-2 max-w-0 w-1/2">
                          <p className="text-sm text-zinc-200 truncate">{f.name || file}</p>
                          <p className="text-zinc-500 truncate" title={file}>{file}</p>
                        </td>
                        <td className="pl-2 pr-5 py-1.5 max-w-0 w-1/2">
                          <p className={`font-mono text-sm truncate ${f.proposed ? "text-indigo-300" : "text-zinc-500"}`}>{f.proposed ?? "—"}</p>
                          <p className={`truncate ${source.warn ? "text-amber-300" : "text-zinc-500"}`}>{source.text}</p>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </>
          )}
        </div>

        <div className="border-t border-zinc-700 px-5 py-3 flex items-center gap-2">
          <CloseButton onClick={onClose}>{t("rename.close")}</CloseButton>
          <div className="flex-1" />
          {ready.length > 0 && (
            <div className="flex gap-2 text-xs mr-2">
              <button onClick={() => setChecked(new Set(ready.map((f) => f.path)))} className="text-indigo-300 hover:text-indigo-200">
                {t("cleanup.selectAll")}
              </button>
              <button onClick={() => setChecked(new Set())} className="text-indigo-300 hover:text-indigo-200">
                {t("bulk.selectNone")}
              </button>
            </div>
          )}
          <button
            onClick={apply}
            disabled={applying || selected.length === 0}
            className="px-4 py-2 text-sm bg-indigo-600 text-white rounded hover:bg-indigo-500 disabled:opacity-50"
          >
            {applying ? <ProcessingLabel /> : t("romset.apply", { count: selected.length })}
          </button>
        </div>
      </div>
    </div>
  );
}
