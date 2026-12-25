import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Switch } from "@/components/fields";
import { cn } from "@/lib/cn";
import { useUi, type ThemeMode } from "@/stores/ui";
import { help, label, NotSaved, Rows, Section, Setting } from "./parts";
import type { Saving } from "./saving";

const THEMES: { mode: ThemeMode; name: string }[] = [{ mode: "light", name: "common:settings.themeLight" }, { mode: "dark", name: "common:settings.themeDark" }, { mode: "system", name: "common:settings.themeSystem" }];

/* The two themes in a few colours (index.css). They are written out here, because each picture keeps its own colours
   whatever the theme is now. */
const LIGHT = { page: "#ffffff", menu: "#ffffff", line: "#dde1db", text: "#18211e", quiet: "#c6cdc6", wash: "#e9f0ed", main: "#1f3d35", brass: "#b48a3a" };
const DARK = { page: "#121a17", menu: "#18221e", line: "#2c3a34", text: "#e5ebe8", quiet: "#465851", wash: "#2b2618", main: "#cfa757", brass: "#cfa757" };

/** The app's window, drawn small. */
const Mini = ({ c }: { c: typeof LIGHT }) => (
  <svg viewBox="0 0 200 116" aria-hidden className="block w-full">
    <path fill={c.page} d="M0 0h200v116H0z" /><path fill={c.menu} d="M0 0h50v116H0z" /><path fill={c.line} d="M50 0h1v116h-1zM51 17h149v1H51z" />
    <rect fill={c.text} x="10" y="7" width="24" height="4" rx="2" /><rect fill={c.wash} x="5" y="44" width="40" height="12" rx="3" /><path fill={c.brass} d="M0 44h2.5v13l-1.25-2L0 57z" />
    {[[28, 26], [38, 20], [48, 26], [64, 22], [76, 28]].map(([y, w]) => <rect key={y} fill={y === 48 ? c.main : c.quiet} x="10" y={y} width={w} height="4" rx="2" />)}
    <rect fill={c.text} x="61" y="7" width="30" height="4" rx="2" /><rect fill={c.text} x="70" y="33" width="78" height="7" rx="3.5" />
    {[[50, 108], [59, 98], [68, 64]].map(([y, w]) => <rect key={y} fill={c.quiet} x="70" y={y} width={w} height="4" rx="2" />)}
    <rect fill={c.main} x="70" y="84" width="38" height="13" rx="4" />
  </svg>
);

export function AppearanceSection({ saving }: { saving: Saving }) {
  const { t, i18n } = useTranslation(["settings", "common"]), ui = useUi();
  // While the slider moves only the sample follows it. The app follows when it is let go: the slider would grow under the pointer.
  const [moving, setMoving] = useState<number | null>(null), scale = moving ?? ui.textScale;
  const keep = () => {
    if (moving !== null && moving !== ui.textScale) void saving.save("text_scale", moving, ui.textScale, ui.setTextScale);
    setMoving(null);
  };
  const percent = new Intl.NumberFormat(i18n.language, { style: "percent" }).format(scale);
  return (
    <Section title={t("appearance")}>
      <Rows>
        <div data-setting className="pb-5 pt-4">
          <p id="theme-name" className={label}>{t("common:settings.theme")}</p>
          {/* smaller pictures in a short window, so the sample stays in sight while the slider is used */}
          <div role="radiogroup" aria-labelledby="theme-name" className="mt-3 grid grid-cols-3 gap-5 [@media(max-height:700px)]:max-w-[22rem]">
            {THEMES.map(({ mode, name }) => (
              <label key={mode} className="group min-w-0 cursor-pointer">
                <span className={cn("relative block overflow-hidden rounded-[8px] outline-offset-2 ring-1 ring-border-strong rtl:scale-x-[-1]", ui.theme === mode ? "outline outline-2 outline-brass" : "group-hover:ring-muted")}>
                  <Mini c={mode === "dark" ? DARK : LIGHT} />
                  {mode === "system" && <span className="absolute inset-0 [clip-path:polygon(58%_0,100%_0,100%_100%,42%_100%)]"><Mini c={DARK} /></span>}
                </span>
                <span className="mt-3 flex items-start gap-2 text-[0.875rem] leading-5">
                  <input type="radio" name="theme" value={mode} checked={ui.theme === mode} onChange={() => void saving.save("theme", mode, ui.theme, ui.setTheme)} className="mt-0.5 size-4 shrink-0" />
                  <span className="min-w-0">{t(name)}{mode === "system" && <span className={cn("block", help)}>{t("systemHelp")}</span>}</span>
                </span>
              </label>
            ))}
          </div>
          <NotSaved of={saving.failed.theme} />
        </div>
        <Setting id="text-size" name={t("common:settings.textSize")} sub={t("textSizeHelp")} note={<NotSaved of={saving.failed.text_scale} />}>
          <span aria-hidden className="text-[0.8125rem] text-muted">A</span>
          <input id="text-size" type="range" min={0.9} max={1.5} step={0.05} value={scale} aria-valuetext={percent} className="w-44"
            onChange={(e) => setMoving(Number(e.target.value))} onPointerUp={keep} onKeyUp={keep} onBlur={keep} />
          <span aria-hidden className="text-[1.25rem] leading-none text-muted">A</span>
          <span aria-hidden className="w-12 text-end text-[0.875rem] tabular-nums">{percent}</span>
        </Setting>
        <Setting id="dyslexia" name={t("common:settings.dyslexiaFont")} sub={t("fontHelp")} note={<NotSaved of={saving.failed.dyslexia_font} />}>
          <Switch id="dyslexia" checked={ui.dyslexiaFont} onChange={(v) => void saving.save("dyslexia_font", v, ui.dyslexiaFont, ui.setDyslexiaFont)} />
        </Setting>
        <figure className="py-5" style={{ fontSize: `${scale / ui.textScale}rem` }}>
          <figcaption className={help}>{t("sample.label")}</figcaption>
          <p className="title-serif mt-2.5 text-[1.3em] leading-tight">{t("sample.title")}</p>
          <p className="read mt-1.5 max-w-[34em] text-[1.0625em]">{t("sample.text")}</p>
        </figure>
      </Rows>
    </Section>
  );
}
