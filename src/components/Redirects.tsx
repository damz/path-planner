import { Navigate } from "react-router";

export function NewSession() {
  return <Navigate to="/new" replace />;
}

/** Redirect old hash-based URLs (/#uuid) to the new path format. */
export function HashRedirect() {
  const hash = window.location.hash.replace(/^#/, "");
  if (hash) {
    return <Navigate to={`/${hash}`} replace />;
  }
  return <NewSession />;
}
