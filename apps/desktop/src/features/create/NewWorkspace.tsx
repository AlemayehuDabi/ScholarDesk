import { Navigate, useParams } from "react-router-dom";
import { NewDocument } from "./pages/NewDocument";
import { NewDeck } from "./slides/NewDeck";

/** A new presentation or document before it exists. Nothing is saved until you ask for it, so leaving this page leaves
 *  nothing behind. */
export function NewWorkspace() {
  const { kind } = useParams();
  if (kind === "presentation") return <NewDeck />;
  if (kind === "document") return <NewDocument />;
  return <Navigate to="/create" replace />;
}
