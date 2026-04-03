import { Component, type ReactNode } from "react";

interface Props {
  children: ReactNode;
}

interface State {
  error: Error | null;
}

export default class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  render() {
    if (this.state.error) {
      return (
        <div style={{
          padding: 24,
          fontFamily: "sans-serif",
          maxWidth: 600,
          margin: "40px auto",
        }}>
          <h2 style={{ color: "#e63946", margin: "0 0 12px" }}>Something went wrong</h2>
          <pre style={{
            background: "#f1f3f5",
            padding: 12,
            borderRadius: 6,
            fontSize: 12,
            whiteSpace: "pre-wrap",
            wordBreak: "break-word",
          }}>
            {this.state.error.message}
          </pre>
          <button
            type="button"
            onClick={() => { this.setState({ error: null }); }}
            style={{
              marginTop: 12,
              padding: "8px 16px",
              background: "#264653",
              color: "#fff",
              border: "none",
              borderRadius: 4,
              cursor: "pointer",
              fontSize: 13,
            }}
          >
            Try again
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
