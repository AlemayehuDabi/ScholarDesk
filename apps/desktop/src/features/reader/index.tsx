import { FEATURES } from "../registry";
import { ReaderPage } from "./ReaderPage";

// The reader has no sidebar entry: documents open from the library, search results and citation chips.
FEATURES.register({ id: "reader", order: 51, routes: [{ path: "reader/:docId", element: <ReaderPage /> }] });
