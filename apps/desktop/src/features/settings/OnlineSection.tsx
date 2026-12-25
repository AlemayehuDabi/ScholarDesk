import { useState } from "react";
import { useTranslation } from "react-i18next";
import { inputClass, Switch } from "@/components/fields";
import { Failed, Loading } from "@/components/page";
import { cn } from "@/lib/cn";
import { help, NotSaved, Problem, Rows, Section, Setting } from "./parts";
import { useSettings, type Saving } from "./saving";

/** Good enough to catch a slip, such as a missing end. */
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function OnlineSection({ saving }: { saving: Saving }) {
  const { t } = useTranslation(["settings", "common"]), settings = useSettings(), s = settings.data;
  const [typed, setTyped] = useState<string | null>(null), [wrong, setWrong] = useState(false);
  const keep = () => {
    if (typed === null || !s) return;
    const email = typed.trim();
    if (email && !EMAIL.test(email)) { setWrong(true); return; }
    // what was typed stays in the field until it is saved
    if (email !== s.contact_email) void saving.save("contact_email", email, s.contact_email).then((ok) => { if (ok) setTyped(null); });
    else if (!saving.busy) setTyped(null);
  };
  return (
    <Section title={t("common:settings.online")} intro={t("onlineIntro")}>
      {!s ? (settings.isError ? <Failed onRetry={() => void settings.refetch()} /> : <Loading label={t("common:settings.online")} rows={2} />) : (
        <Rows>
          <Setting id="online" name={t("onlineUse")} sub={t("common:settings.onlineHelp")} note={<NotSaved of={saving.failed.online_enabled} />}>
            <Switch id="online" checked={s.online_enabled} onChange={(v) => void saving.save("online_enabled", v, s.online_enabled)} />
          </Setting>
          <Setting id="contact-email" name={t("common:settings.contactEmail")} sub={t("common:settings.contactEmailHelp")}
            note={wrong ? <Problem className="mt-2">{t("emailWrong")}</Problem> : <NotSaved of={saving.failed.contact_email} />}>
            <input
              id="contact-email" type="email" dir="ltr" autoComplete="email" maxLength={200} placeholder="name@example.org" value={typed ?? s.contact_email} aria-invalid={wrong || undefined}
              onChange={(e) => { setTyped(e.target.value); setWrong(false); }} onBlur={keep} onKeyDown={(e) => { if (e.key === "Enter") keep(); }}
              className={cn(inputClass, "w-64")}
            />
          </Setting>
        </Rows>
      )}
      <p className={cn("mt-4 max-w-[62ch]", help)}>{t("downloads")}</p>
    </Section>
  );
}
