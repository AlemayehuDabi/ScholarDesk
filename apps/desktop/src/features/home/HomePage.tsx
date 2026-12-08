import { GraduationCap, MessageSquare, Sparkles } from "lucide-react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";

const CARDS = [
  { to: "/create", icon: Sparkles, title: "home.createTitle", body: "home.createBody" },
  { to: "/study", icon: GraduationCap, title: "home.studyTitle", body: "home.studyBody" },
  { to: "/chat", icon: MessageSquare, title: "home.chatTitle", body: "home.chatBody" },
] as const;

export function HomePage() {
  const { t } = useTranslation();
  return (
    <div className="mx-auto max-w-3xl p-10">
      <h1 className="mb-1 text-3xl font-semibold">{t("home.welcome")}</h1>
      <p className="mb-8 text-muted">{t("app.tagline")}</p>
      <div className="grid gap-4 sm:grid-cols-3">
        {CARDS.map(({ to, icon: Icon, title, body }) => (
          <Link key={to} to={to} className="rounded-xl border border-border bg-surface p-5 transition hover:border-accent">
            <Icon className="mb-3 size-6 text-accent" aria-hidden />
            <h2 className="mb-1 font-medium">{t(title)}</h2>
            <p className="text-sm text-muted">{t(body)}</p>
          </Link>
        ))}
      </div>
    </div>
  );
}
