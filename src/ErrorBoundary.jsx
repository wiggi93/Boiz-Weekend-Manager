import { Component } from 'react';

export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }
  static getDerivedStateFromError(error) {
    return { error };
  }
  componentDidCatch(error, info) {
    console.error('App crashed:', error, info);
  }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="ww-crash">
        <h1 className="ab-title">Da ist was gerissen</h1>
        <p>Deine Daten sind sicher, sie liegen auf dem Server. Lade die App neu, dann geht es weiter.</p>
        <button className="ww-big-cta" onClick={() => location.replace('/?_r=' + Date.now())}>Neu laden</button>
        <details>
          <summary>Technische Details</summary>
          <pre>{String(this.state.error?.stack || this.state.error)}</pre>
          <button className="ww-text-btn" onClick={() => { localStorage.clear(); location.replace('/?_r=' + Date.now()); }}>
            Kommt immer wieder? Abmelden und neu starten
          </button>
        </details>
      </div>
    );
  }
}
