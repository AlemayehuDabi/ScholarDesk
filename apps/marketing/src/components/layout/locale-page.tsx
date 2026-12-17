import type { ComponentType } from "react";
import { pageContext, type LocalePageProps, type PageContext } from "@/lib/page";
import { PageMain } from "./page-main";

/** Turns a page from `features/` into a route: `export default localePage(CreatePage)`. */
export function localePage(
  Page: ComponentType<PageContext>,
  { backCover = true }: { backCover?: boolean } = {},
) {
  return async function LocalePage({ params }: LocalePageProps) {
    const context = await pageContext(params);
    return (
      <PageMain locale={context.locale} backCover={backCover}>
        <Page {...context} />
      </PageMain>
    );
  };
}
