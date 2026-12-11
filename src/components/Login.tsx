import { useState, type FormEvent } from "react";
import type { AuthStatus } from "../../shared/types";
import { api } from "../api";

export function Login({ onSuccess }: { onSuccess: (status: AuthStatus) => void }) {
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const status = await api.login(password);
      setPassword("");
      onSuccess(status);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="login-page">
      <form className="login-card" onSubmit={(e) => void submit(e)}>
        <span className="brand-mark" aria-hidden="true">
          a<span>o</span>
        </span>
        <h1>Agent OS</h1>
        <p className="muted">
          One account. Your workspace stays on this host.
        </p>
        <label htmlFor="agent-os-password">Password</label>
        <input
          id="agent-os-password"
          type="password"
          autoComplete="current-password"
          autoFocus
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
        />
        {error && (
          <div role="alert" className="notice error">
            {error}
          </div>
        )}
        <button className="primary" disabled={busy || !password}>
          {busy ? "Signing in…" : "Sign in"}
        </button>
        <small>
          Set <code>AGENT_OS_PASSWORD</code> on the host to enable this gate.
          Cookies are signed and HttpOnly.
        </small>
      </form>
    </div>
  );
}
