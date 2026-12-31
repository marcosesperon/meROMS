import { useEffect, useState } from "react";
import { useTranslation } from "../../i18n";
import { pegasusCores, type PegasusCore } from "../../commands";
import type { PegasusLaunch, PegasusTarget, SystemInfo } from "../../types";
import { systemKey } from "../../utils/systemView";

type Platform = Exclude<PegasusTarget["platform"], "">;

const PLATFORMS: Platform[] = ["android", "windows", "linux", "macos"];

/** Dónde suele estar RetroArch en cada equipo (lo primero que se propone) */
export const RETROARCH_DEFAULT: Record<Platform, string> = {
  android: "com.retroarch",
  windows: "C:\\RetroArch-Win64\\retroarch.exe",
  linux: "retroarch",
  macos: "/Applications/RetroArch.app/Contents/MacOS/RetroArch",
};

/** Opciones fijas de RetroArch por equipo (Android: la app; Linux: normal o Flatpak); el resto, texto */
const RETROARCH_CHOICES: Partial<Record<Platform, { value: string; label: string }[]>> = {
  android: [
    { value: "com.retroarch", label: "RetroArch (com.retroarch)" },
    { value: "com.retroarch.aarch64", label: "RetroArch AArch64 (com.retroarch.aarch64)" },
    { value: "com.retroarch.ra32", label: "RetroArch 32-bit (com.retroarch.ra32)" },
  ],
  linux: [
    { value: "retroarch", label: "retroarch" },
    { value: "flatpak", label: "Flatpak (org.libretro.RetroArch)" },
  ],
};

interface PegasusTargetFormProps {
  /** Valores con los que empieza: el destino guardado, el deducido del fichero o null */
  initial: PegasusTarget | null;
  systems: SystemInfo[];
  onCancel: () => void;
  onSave: (target: PegasusTarget) => void;
}

/**
 * Asistente del «destino de Pegasus» en tres pasos: equipo, dónde está RetroArch allí y cómo se
 * lanza cada sistema (núcleo de los de ES-DE, comando propio o sin comando). El comando lo
 * compone Rust (`pegasus.rs`) al escribir el fichero.
 */
export function PegasusTargetForm({ initial, systems, onCancel, onSave }: PegasusTargetFormProps) {
  const { t } = useTranslation();
  const [step, setStep] = useState(1);
  const [platform, setPlatform] = useState<Platform>(initial?.platform || "android");
  const [retroarch, setRetroarch] = useState(initial?.retroarch || RETROARCH_DEFAULT[initial?.platform || "android"]);
  const [choices, setChoices] = useState<Record<string, PegasusLaunch>>(initial?.systems ?? {});
  const [cores, setCores] = useState<Record<string, PegasusCore[]> | null>(null);
  // El último comando propio de cada sistema, para no perderlo al cambiar a un núcleo y volver
  const [customText, setCustomText] = useState<Record<string, string>>(() =>
    Object.fromEntries(Object.entries(initial?.systems ?? {}).filter(([, c]) => c.kind === "custom").map(([k, c]) => [k, c.value]))
  );

  useEffect(() => {
    pegasusCores(systems.map((s) => s.name)).then(setCores).catch(() => setCores({}));
  }, [systems]);

  function pickPlatform(p: Platform) {
    setPlatform(p);
    setRetroarch(RETROARCH_DEFAULT[p]);
  }

  /** La elección de un sistema: la guardada o, si no, el núcleo propuesto (sin núcleos: sin comando) */
  function choiceOf(system: SystemInfo): PegasusLaunch {
    const saved = choices[systemKey(system.name)];
    if (saved) return saved;
    const first = cores?.[system.name]?.[0];
    return first ? { kind: "core", value: first.core } : { kind: "none", value: "" };
  }

  function setChoice(system: SystemInfo, choice: PegasusLaunch) {
    setChoices({ ...choices, [systemKey(system.name)]: choice });
  }

  function save() {
    // Se guarda lo que se ve, también lo propuesto (así no cambia si ES-DE cambia su orden)
    const all: Record<string, PegasusLaunch> = { ...choices };
    for (const s of systems) all[systemKey(s.name)] = choiceOf(s);
    onSave({ platform, retroarch: retroarch.trim(), systems: all });
  }

  const fixed = RETROARCH_CHOICES[platform];
  const isFixed = fixed?.some((c) => c.value === retroarch) ?? false;
  const inputClass = "w-full bg-zinc-900 border border-zinc-600 rounded px-2 py-1.5 text-sm text-zinc-200 font-mono";

  return (
    <div className="flex flex-col min-h-0">
      <div className="px-5 py-4 space-y-3 overflow-y-auto max-h-[60vh]">
        <p className="text-xs text-zinc-500">{t("pegasus.stepOf", { n: step, total: 3 })}</p>

        {step === 1 && (
          <>
            <h4 className="text-sm font-medium text-zinc-200">{t("pegasus.step1")}</h4>
            <div className="space-y-2 text-sm text-zinc-300">
              {PLATFORMS.map((p) => (
                <label key={p} className="flex items-center gap-2 cursor-pointer">
                  <input type="radio" checked={platform === p} onChange={() => pickPlatform(p)} className="text-indigo-600" />
                  {t(`pegasus.platform.${p}`)}
                </label>
              ))}
            </div>
          </>
        )}

        {step === 2 && (
          <>
            <h4 className="text-sm font-medium text-zinc-200">{t("pegasus.step2")}</h4>
            {fixed ? (
              <div className="space-y-2 text-sm text-zinc-300">
                {fixed.map((c) => (
                  <label key={c.value} className="flex items-center gap-2 cursor-pointer">
                    <input type="radio" checked={retroarch === c.value} onChange={() => setRetroarch(c.value)} className="text-indigo-600" />
                    {c.label}
                  </label>
                ))}
                <label className="flex items-center gap-2 cursor-pointer">
                  <input type="radio" checked={!isFixed} onChange={() => setRetroarch("")} className="text-indigo-600" />
                  {t("pegasus.raOther")}
                </label>
                {!isFixed && (
                  <input value={retroarch} onChange={(e) => setRetroarch(e.target.value)} className={inputClass} autoFocus />
                )}
              </div>
            ) : (
              <input value={retroarch} onChange={(e) => setRetroarch(e.target.value)} className={inputClass} />
            )}
            <p className="text-xs text-zinc-500">{t(platform === "android" ? "pegasus.raAndroidHelp" : "pegasus.raPathHelp")}</p>
          </>
        )}

        {step === 3 && (
          <>
            <h4 className="text-sm font-medium text-zinc-200">{t("pegasus.step3")}</h4>
            <p className="text-xs text-zinc-500">{t("pegasus.coresHelp")}</p>
            {cores === null ? (
              <p className="text-sm text-zinc-400">{t("common.processing")}</p>
            ) : (
              <div className="space-y-2">
                {systems.map((s) => {
                  const choice = choiceOf(s);
                  const list = cores[s.name] ?? [];
                  const selectValue = choice.kind === "core" ? `core:${choice.value}` : choice.kind;
                  return (
                    <div key={s.path} className="space-y-1">
                      <div className="flex items-center gap-3">
                        <span className="text-sm text-zinc-300 flex-1 min-w-0 truncate" title={s.full_name}>{s.full_name}</span>
                        <select
                          value={selectValue}
                          onChange={(e) => {
                            const v = e.target.value;
                            if (v.startsWith("core:")) setChoice(s, { kind: "core", value: v.slice(5) });
                            else setChoice(s, { kind: v as "custom" | "none", value: v === "custom" ? customText[systemKey(s.name)] ?? "" : "" });
                          }}
                          className="w-56 bg-zinc-900 border border-zinc-600 rounded px-2 py-1 text-sm text-zinc-200"
                        >
                          {list.map((c) => (
                            <option key={c.core} value={`core:${c.core}`}>{c.label}</option>
                          ))}
                          {/* Un núcleo guardado que ES-DE ya no propone: que se vea igual */}
                          {choice.kind === "core" && !list.some((c) => c.core === choice.value) && (
                            <option value={`core:${choice.value}`}>{choice.value}</option>
                          )}
                          <option value="custom">{t("pegasus.custom")}</option>
                          <option value="none">{t("pegasus.noCommand")}</option>
                        </select>
                      </div>
                      {choice.kind === "custom" && (
                        <textarea
                          value={choice.value}
                          onChange={(e) => {
                            setCustomText({ ...customText, [systemKey(s.name)]: e.target.value });
                            setChoice(s, { kind: "custom", value: e.target.value });
                          }}
                          placeholder={t("pegasus.customHelp")}
                          rows={2}
                          className={inputClass}
                        />
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}
      </div>

      <div className="border-t border-zinc-700 px-5 py-3 flex justify-end gap-3">
        <button onClick={step === 1 ? onCancel : () => setStep(step - 1)} className="px-4 py-2 text-sm text-zinc-300 hover:text-zinc-100">
          {step === 1 ? t("confirm.cancel") : t("pegasus.back")}
        </button>
        {step < 3 ? (
          <button
            onClick={() => setStep(step + 1)}
            disabled={step === 2 && !retroarch.trim()}
            className="px-4 py-2 text-sm bg-indigo-600 text-white rounded hover:bg-indigo-500 disabled:opacity-50"
          >
            {t("pegasus.next")}
          </button>
        ) : (
          <button onClick={save} disabled={cores === null} className="px-4 py-2 text-sm bg-indigo-600 text-white rounded hover:bg-indigo-500 disabled:opacity-50">
            {t("pegasus.saveTarget")}
          </button>
        )}
      </div>
    </div>
  );
}
