import { Component, type ErrorInfo, type ReactNode } from "react";

interface State {
  failed: boolean;
}

/** Catches a page that failed to load (for example a lost connection while its code was downloading) and offers a reload. */
export class RouteErrorBoundary extends Component<{ children: ReactNode }, State> {
  override state: State = { failed: false };

  static getDerivedStateFromError(): State {
    return { failed: true };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error("page failed to load", error, info.componentStack);
  }

  override render(): ReactNode {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="notice" role="alert">
        <strong>This page did not load.</strong> Check your connection, then{" "}
        <button type="button" onClick={() => window.location.reload()}>reload the page</button>.
      </div>
    );
  }
}
