import Image from "next/image";
import clsx from "clsx";
import { APP_SHOTS, appShotSrc, type AppShot } from "@/lib/images";

export function AppWindow({
  shot,
  alt,
  className,
  eager = false,
}: {
  shot: AppShot;
  alt: string;
  className?: string;
  eager?: boolean;
}) {
  return (
    <figure className={clsx("app-window", className)}>
      <Image
        src={appShotSrc(shot)}
        alt={alt}
        {...APP_SHOTS[shot]}
        loading={eager ? "eager" : "lazy"}
      />
    </figure>
  );
}
