import { useState, useEffect } from 'react';
import { LogOut, Mail, Check, Lock, ArrowLeft, UserPlus } from 'lucide-react';
import {
  requestVerification, logout, confirmPasswordReset, confirmVerification, requestPasswordReset,
} from '../api.js';
import { EMOJI_AVATARS, EmojiAvatarPicker } from '../ui.jsx';

// Combined onboarding gate: email confirmation AND admin approval shown side
// by side, both required, both fulfillable in parallel. Polls the auth record
// so each flips to ✓ live.
export function OnboardingGate({ me, onLogout, onRefresh }) {
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const needsEmail = !me.verified;
  const needsApproval = !me.approved && me.role !== 'admin';

  useEffect(() => {
    const t = setInterval(() => { onRefresh?.(); }, 4000);
    const onFocus = () => onRefresh?.();
    window.addEventListener('focus', onFocus);
    return () => { clearInterval(t); window.removeEventListener('focus', onFocus); };
  }, [onRefresh]);

  const resend = async () => {
    setBusy(true); setMsg('');
    try { await requestVerification(me.email); setMsg('✓ Bestätigungs-Mail erneut verschickt — schau auch im Spam-Ordner.'); }
    catch (_) { setMsg('Konnte Mail gerade nicht senden — versuch es gleich nochmal.'); }
    finally { setBusy(false); }
  };

  const Step = ({ done, icon, head, children }) => (
    <div className={`ww-onb-step ${done ? 'done' : 'pending'}`}>
      <span className="ww-onb-state">{done ? '✅' : '⏳'}</span>
      <div className="ww-onb-body">
        <div className="ww-onb-head">{icon} {head}</div>
        <div className="ww-onb-sub">{children}</div>
      </div>
    </div>
  );

  return (
    <div className="ww-pending">
      <div className="ww-pending-card">
        <div className="ww-pending-emoji">🎉</div>
        <h2 className="ww-pending-title">Fast geschafft, {me.displayName || 'Boi'}!</h2>
        <p className="ww-pending-text">Zwei Dinge fehlen noch — beides läuft parallel:</p>

        <div className="ww-onb-steps">
          <Step done={!needsEmail} icon="📧" head="E-Mail bestätigen">
            {needsEmail ? <>Link an <b>{me.email}</b> — klick ihn an.</> : 'Bestätigt.'}
          </Step>
          <Step done={!needsApproval} icon="🛡️" head="Admin-Freigabe">
            {needsApproval ? 'Ein Admin muss dich noch freischalten.' : 'Freigegeben.'}
          </Step>
        </div>

        {needsEmail && (
          <>
            {msg && <div className={msg.startsWith('✓') ? 'ww-notif-banner-ok' : 'ww-err'}>{msg}</div>}
            <button className="ww-big-cta" onClick={resend} disabled={busy} style={{ marginTop: 8 }}>
              {busy ? <span className="ww-spinner" /> : <Mail size={18} />}<span>Mail erneut senden</span>
            </button>
          </>
        )}
        <p className="ww-pending-text" style={{ fontSize: 12, marginTop: 12, opacity: 0.8 }}>
          Sobald beides ✅ ist, geht's automatisch los — die Seite aktualisiert sich selbst.
        </p>
        <button className="ww-text-btn" onClick={onLogout}><LogOut size={14} /> Abmelden</button>
      </div>
    </div>
  );
}

// Sets a new password in-app from a reset link (?reset=…), so it works without
// the PocketBase dashboard.
export function ResetPasswordScreen({ token, onDone }) {
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const valid = pw.length >= 8 && pw === pw2;

  const submit = async () => {
    if (!valid) return;
    setBusy(true); setErr('');
    try {
      await confirmPasswordReset(token, pw, pw2);
      try { logout(); } catch (_) {} // reset invalidates sessions → sign in fresh
      setDone(true);
    } catch (_) {
      setErr('Link ungültig oder abgelaufen — fordere einen neuen Reset-Link an.');
    } finally { setBusy(false); }
  };

  if (done) {
    return (
      <div className="ww-pending">
        <div className="ww-pending-card">
          <div className="ww-pending-emoji">✅</div>
          <h2 className="ww-pending-title">Passwort geändert!</h2>
          <p className="ww-pending-text">Log dich jetzt mit deinem neuen Passwort ein.</p>
          <button className="ww-big-cta" onClick={onDone}><Check size={18} /><span>Zum Login</span></button>
        </div>
      </div>
    );
  }

  return (
    <div className="ww-pending">
      <div className="ww-pending-card">
        <div className="ww-pending-emoji">🔑</div>
        <h2 className="ww-pending-title">Neues Passwort</h2>
        <p className="ww-pending-text">Wähle ein neues Passwort (min. 8 Zeichen).</p>
        <label className="ww-label" style={{ textAlign: 'left' }}><Lock size={12} /> NEUES PASSWORT</label>
        <input className="ww-input" type="password" autoComplete="new-password" placeholder="••••••••" value={pw} onChange={e => setPw(e.target.value)} />
        <label className="ww-label" style={{ textAlign: 'left' }}><Lock size={12} /> WIEDERHOLEN</label>
        <input className="ww-input" type="password" autoComplete="new-password" placeholder="••••••••" value={pw2} onChange={e => setPw2(e.target.value)} />
        {pw2 && pw !== pw2 && <div className="ww-err" style={{ marginTop: 6 }}>Passwörter stimmen nicht überein.</div>}
        {err && <div className="ww-err" style={{ marginTop: 6 }}>{err}</div>}
        <button className={`ww-big-cta ${valid && !busy ? '' : 'disabled'}`} onClick={submit} disabled={!valid || busy} style={{ marginTop: 10 }}>
          {busy ? <span className="ww-spinner" /> : <Check size={18} />}<span>Passwort speichern</span>
        </button>
        <button className="ww-text-btn" onClick={onDone}>Abbrechen</button>
      </div>
    </div>
  );
}

// Confirms an email-verification token in-app (the mail link lands here via
// ?verify=…), so it works without the PocketBase dashboard.
export function VerifyConfirmScreen({ token, loggedIn, onRefresh, onDone }) {
  const [state, setState] = useState('pending'); // 'pending' | 'ok' | 'err'
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        await confirmVerification(token);
        if (!alive) return;
        setState('ok');
        if (loggedIn) { try { await onRefresh?.(); } catch (_) {} }
      } catch (_) { if (alive) setState('err'); }
    })();
    return () => { alive = false; };
  }, [token]);

  return (
    <div className="ww-pending">
      <div className="ww-pending-card">
        {state === 'pending' && (<>
          <div className="ww-pending-emoji">⏳</div>
          <h2 className="ww-pending-title">E-Mail wird bestätigt…</h2>
        </>)}
        {state === 'ok' && (<>
          <div className="ww-pending-emoji">✅</div>
          <h2 className="ww-pending-title">E-Mail bestätigt!</h2>
          <p className="ww-pending-text">
            {loggedIn
              ? 'Geschafft — sobald auch die Admin-Freigabe da ist, geht’s automatisch los.'
              : 'Du kannst dich jetzt einloggen.'}
          </p>
          <button className="ww-big-cta" onClick={onDone}><Check size={18} /><span>Weiter</span></button>
        </>)}
        {state === 'err' && (<>
          <div className="ww-pending-emoji">⚠️</div>
          <h2 className="ww-pending-title">Link ungültig oder abgelaufen</h2>
          <p className="ww-pending-text">
            Der Bestätigungslink ist abgelaufen oder wurde schon benutzt. Log dich
            ein und fordere im nächsten Schritt eine neue Mail an.
          </p>
          <button className="ww-big-cta" onClick={onDone}><span>Weiter</span></button>
        </>)}
      </div>
    </div>
  );
}

// ============================================================
// Auth
// ============================================================

export function AuthScreen({ view, setView, onLogin, onRegister, sessionExpired }) {
  return (
    <div className="ww-auth">
      <div className="ww-auth-fixed">
        <div className="ww-auth-header">
          <div className="ww-tag">BOIZ</div>
          <h1 className="ww-display ww-title-huge">Weekend Manager</h1>
          <p className="ww-muted">
            {sessionExpired
              ? 'Deine Sitzung ist abgelaufen — logg dich neu ein, dann sind deine Events wieder da.'
              : 'Logg dich ein oder mach einen Account.'}
          </p>
        </div>
        <div className="ww-auth-tabs">
          <button className={`ww-auth-tab ${view === 'login' ? 'active' : ''}`} onClick={() => setView('login')}>Login</button>
          <button className={`ww-auth-tab ${view === 'register' ? 'active' : ''}`} onClick={() => setView('register')}>Neu hier</button>
        </div>
      </div>
      <div className="ww-auth-scroll">
        {view === 'login' ? <LoginForm onSubmit={onLogin} /> : <RegisterForm onSubmit={onRegister} onGoLogin={() => setView('login')} />}
      </div>
    </div>
  );
}

function LoginForm({ onSubmit }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [resetMode, setResetMode] = useState(false);
  const [resetMsg, setResetMsg] = useState('');
  const valid = email.includes('@') && password.length >= 8;
  const submit = async () => {
    if (!valid) return;
    setBusy(true); setErr('');
    try { await onSubmit(email.trim(), password); }
    catch (e) {
      // PocketBase returns the verification-gate message in the response
      const msg = e?.response?.message || e?.message || '';
      if (/bestätige|verif/i.test(msg)) {
        setErr('E-Mail noch nicht bestätigt — schau in deine Inbox (auch Spam).');
      } else {
        setErr('Login fehlgeschlagen — falsche Daten?');
      }
    }
    finally { setBusy(false); }
  };
  const doReset = async () => {
    if (!email.includes('@')) { setResetMsg('Gib zuerst deine E-Mail ein.'); return; }
    setBusy(true); setResetMsg('');
    try {
      await requestPasswordReset(email.trim());
      setResetMsg('✓ E-Mail verschickt — folge dem Link zum Zurücksetzen.');
    } catch (e) {
      setResetMsg('Konnte keine E-Mail verschicken (E-Mail evtl. unbekannt).');
    } finally { setBusy(false); }
  };

  if (resetMode) {
    return (
      <div>
        <label className="ww-label"><Mail size={12} /> E-MAIL</label>
        <input className="ww-input" type="email" autoComplete="email" placeholder="deine@email.de" value={email} onChange={e => setEmail(e.target.value)} />
        {resetMsg && <div className={resetMsg.startsWith('✓') ? 'ww-notif-banner-ok' : 'ww-err'} style={{ marginTop: 8 }}>{resetMsg}</div>}
        <button className={`ww-big-cta ${email.includes('@') && !busy ? '' : 'disabled'}`} onClick={doReset} disabled={!email.includes('@') || busy}>
          {busy ? <span className="ww-spinner" /> : <Mail size={18} />}<span>Reset-Link senden</span>
        </button>
        <button className="ww-text-btn" onClick={() => { setResetMode(false); setResetMsg(''); }}>
          <ArrowLeft size={14} /> zurück zum Login
        </button>
      </div>
    );
  }

  return (
    <div>
      <label className="ww-label"><Mail size={12} /> E-MAIL</label>
      <input className="ww-input" type="email" autoComplete="email" placeholder="deine@email.de" value={email} onChange={e => setEmail(e.target.value)} />
      <label className="ww-label"><Lock size={12} /> PASSWORT</label>
      <input className="ww-input" type="password" autoComplete="current-password" placeholder="••••••••" value={password} onChange={e => setPassword(e.target.value)} />
      {err && <div className="ww-err">{err}</div>}
      <button className={`ww-big-cta ${valid && !busy ? '' : 'disabled'}`} onClick={submit} disabled={!valid || busy}>
        {busy ? <span className="ww-spinner" /> : <Check size={20} />}<span>{busy ? 'Einloggen…' : 'Einloggen'}</span>
      </button>
      <button className="ww-text-btn" onClick={() => { setResetMode(true); setErr(''); }} style={{ color: 'var(--muted)' }}>
        Passwort vergessen?
      </button>
    </div>
  );
}

function RegisterForm({ onSubmit, onGoLogin }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [emoji, setEmoji] = useState(EMOJI_AVATARS[0]);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [resendMsg, setResendMsg] = useState('');
  const valid = email.includes('@') && password.length >= 8 && displayName.trim().length >= 2;
  const submit = async () => {
    if (!valid) return;
    setBusy(true); setErr('');
    try {
      await onSubmit({
        email: email.trim(), password,
        displayName: displayName.trim(), emoji,
      });
      setDone(true);
    } catch (e) {
      setErr(e?.response?.data
        ? Object.values(e.response.data).map(v => v.message).join(' / ')
        : 'Registrierung fehlgeschlagen');
    } finally { setBusy(false); }
  };
  const resend = async () => {
    setResendMsg('');
    try { await requestVerification(email.trim()); setResendMsg('✓ Bestätigungs-Mail erneut verschickt.'); }
    catch (_) { setResendMsg('Konnte Mail nicht erneut senden.'); }
  };

  if (done) {
    return (
      <div className="ww-verify-done">
        <div className="ww-verify-emoji">📧</div>
        <h3 className="ww-verify-title">Bestätige deine E-Mail</h3>
        <p className="ww-verify-text">
          Wir haben dir einen Link an <b>{email.trim()}</b> geschickt. Klick ihn an,
          danach kannst du dich einloggen. (Schau auch im Spam-Ordner.)
        </p>
        <p className="ww-verify-text" style={{ color: 'var(--muted-2)', fontSize: 12 }}>
          Danach muss dich noch ein Admin freischalten, bevor du loslegen kannst.
        </p>
        {resendMsg && <div className={resendMsg.startsWith('✓') ? 'ww-notif-banner-ok' : 'ww-err'} style={{ marginTop: 4 }}>{resendMsg}</div>}
        <button className="ww-big-cta" onClick={onGoLogin} style={{ marginTop: 12 }}>
          <Check size={18} /><span>Zum Login</span>
        </button>
        <button className="ww-text-btn" onClick={resend}>Mail erneut senden</button>
      </div>
    );
  }
  return (
    <div>
      <label className="ww-label"><Mail size={12} /> E-MAIL</label>
      <input className="ww-input" type="email" autoComplete="email" placeholder="deine@email.de" value={email} onChange={e => setEmail(e.target.value)} />
      <label className="ww-label"><Lock size={12} /> PASSWORT (min. 8)</label>
      <input className="ww-input" type="password" autoComplete="new-password" placeholder="••••••••" value={password} onChange={e => setPassword(e.target.value)} />
      <label className="ww-label">DEIN NAME</label>
      <input className="ww-input" placeholder="z.B. Max" value={displayName} onChange={e => setDisplayName(e.target.value)} maxLength={20} />
      <label className="ww-label">AVATAR</label>
      <EmojiAvatarPicker value={emoji} onPick={setEmoji} />
      {err && <div className="ww-err">{err}</div>}
      <button className={`ww-big-cta ${valid && !busy ? '' : 'disabled'}`} onClick={submit} disabled={!valid || busy}>
        {busy ? <span className="ww-spinner" /> : <UserPlus size={20} />}<span>{busy ? 'Erstelle…' : 'Account erstellen'}</span>
      </button>
    </div>
  );
}
