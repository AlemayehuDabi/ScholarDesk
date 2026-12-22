// The global stylesheet loads first: it declares the cascade-layer order that the Astryx theme CSS relies on.
import "./index.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app/App";
import { initI18n } from "./lib/i18n";
import { useUi } from "./stores/ui";

void initI18n(useUi.getState().language).then(() => {
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
});
