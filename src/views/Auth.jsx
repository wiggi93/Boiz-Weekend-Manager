import { useState, useEffect } from 'react';
import { LogOut, Mail, Check, Lock, ArrowLeft, UserPlus } from 'lucide-react';
import {
  requestVerification, logout, confirmPasswordReset, confirmVerification, requestPasswordReset,
} from '../api.js';
import { EMOJI_AVATARS, EmojiAvatarPicker, MirrorBall } from '../ui.jsx';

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
    try { await requestVerification(me.email); setMsg('✓ Mail ist unterwegs. Schau auch im Spam-Ordner.'); }
    catch (_) { setMsg('Die Mail ging nicht raus. Versuch es gleich noch mal.'); }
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
        <h2 className="ww-pending-title">Fast geschafft, {me.displayName || 'du'}!</h2>
        <p className="ww-pending-text">Zwei Dinge fehlen noch, die Reihenfolge ist egal:</p>

        <div className="ww-onb-steps">
          <Step done={!needsEmail} icon="📧" head="E-Mail bestätigen">
            {needsEmail ? <>Link an <b>{me.email}</b> geschickt. Tipp ihn an.</> : 'Bestätigt.'}
          </Step>
          <Step done={!needsApproval} icon="🛡️" head="Freischalten lassen">
            {needsApproval ? 'Ein Admin weiß Bescheid und schaltet dich frei.' : 'Erledigt.'}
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
          Danach geht es hier von selbst weiter.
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
      setErr('Der Link ist abgelaufen. Lass dir beim Anmelden einen neuen schicken.');
    } finally { setBusy(false); }
  };

  if (done) {
    return (
      <div className="ww-pending">
        <div className="ww-pending-card">
          <div className="ww-pending-emoji">✅</div>
          <h2 className="ww-pending-title">Passwort geändert!</h2>
          <p className="ww-pending-text">Melde dich jetzt damit an.</p>
          <button className="ww-big-cta" onClick={onDone}><Check size={18} /><span>Zum Anmelden</span></button>
        </div>
      </div>
    );
  }

  return (
    <div className="ww-pending">
      <div className="ww-pending-card">
        <div className="ww-pending-emoji">🔑</div>
        <h2 className="ww-pending-title">Neues Passwort</h2>
        <p className="ww-pending-text">Mindestens 8 Zeichen.</p>
        <label className="ww-label" style={{ textAlign: 'left' }}><Lock size={12} /> Neues Passwort</label>
        <input className="ww-input" type="password" autoComplete="new-password" placeholder="••••••••" value={pw} onChange={e => setPw(e.target.value)} />
        <label className="ww-label" style={{ textAlign: 'left' }}><Lock size={12} /> Noch einmal</label>
        <input className="ww-input" type="password" autoComplete="new-password" placeholder="••••••••" value={pw2} onChange={e => setPw2(e.target.value)} />
        {pw2 && pw !== pw2 && <div className="ww-err" style={{ marginTop: 6 }}>Die beiden Passwörter sind verschieden.</div>}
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
              ? 'Sobald dich ein Admin freigeschaltet hat, geht es los.'
              : 'Du kannst dich jetzt anmelden.'}
          </p>
          <button className="ww-big-cta" onClick={onDone}><Check size={18} /><span>Weiter</span></button>
        </>)}
        {state === 'err' && (<>
          <div className="ww-pending-emoji">⚠️</div>
          <h2 className="ww-pending-title">Dieser Link gilt nicht mehr</h2>
          <p className="ww-pending-text">
            Vielleicht hast du ihn schon benutzt. Melde dich
            an, dort kannst du dir eine neue Mail schicken lassen.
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
          <MirrorBall size={84} />
          <h1 className="ww-title-huge">Boiz</h1>
          <p className="ww-muted">
            {sessionExpired
              ? 'Du warst lange nicht da. Melde dich neu an, dann ist alles wieder da.'
              : 'Events mit Freunden: Spiele, Challenges, Chat.'}
          </p>
        </div>
        <div className="ww-auth-tabs">
          <button className={`ww-auth-tab ${view === 'login' ? 'active' : ''}`} onClick={() => setView('login')}>Anmelden</button>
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
        setErr('Deine E-Mail ist noch nicht bestätigt. Schau in dein Postfach, auch im Spam.');
      } else {
        setErr('E-Mail oder Passwort stimmt nicht.');
      }
    }
    finally { setBusy(false); }
  };
  const doReset = async () => {
    if (!email.includes('@')) { setResetMsg('Gib zuerst deine E-Mail ein.'); return; }
    setBusy(true); setResetMsg('');
    try {
      await requestPasswordReset(email.trim());
      setResetMsg('✓ Mail ist unterwegs. Über den Link darin setzt du ein neues Passwort.');
    } catch (e) {
      setResetMsg('Die Mail ging nicht raus. Stimmt die Adresse?');
    } finally { setBusy(false); }
  };

  if (resetMode) {
    return (
      <div>
        <label className="ww-label"><Mail size={12} /> E-Mail</label>
        <input className="ww-input" type="email" autoComplete="email" placeholder="deine@email.de" value={email} onChange={e => setEmail(e.target.value)} />
        {resetMsg && <div className={resetMsg.startsWith('✓') ? 'ww-notif-banner-ok' : 'ww-err'} style={{ marginTop: 8 }}>{resetMsg}</div>}
        <button className={`ww-big-cta ${email.includes('@') && !busy ? '' : 'disabled'}`} onClick={doReset} disabled={!email.includes('@') || busy}>
          {busy ? <span className="ww-spinner" /> : <Mail size={18} />}<span>Link für neues Passwort senden</span>
        </button>
        <button className="ww-text-btn" onClick={() => { setResetMode(false); setResetMsg(''); }}>
          <ArrowLeft size={14} /> Zurück
        </button>
      </div>
    );
  }

  return (
    <div>
      <label className="ww-label"><Mail size={12} /> E-Mail</label>
      <input className="ww-input" type="email" autoComplete="email" placeholder="deine@email.de" value={email} onChange={e => setEmail(e.target.value)} />
      <label className="ww-label"><Lock size={12} /> Passwort</label>
      <input className="ww-input" type="password" autoComplete="current-password" placeholder="••••••••" value={password} onChange={e => setPassword(e.target.value)} />
      {err && <div className="ww-err">{err}</div>}
      <button className={`ww-big-cta ${valid && !busy ? '' : 'disabled'}`} onClick={submit} disabled={!valid || busy}>
        {busy ? <span className="ww-spinner" /> : <Check size={20} />}<span>{busy ? 'Moment …' : 'Anmelden'}</span>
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
        : 'Das Konto konnte nicht angelegt werden. Vielleicht gibt es die E-Mail schon?');
    } finally { setBusy(false); }
  };
  const resend = async () => {
    setResendMsg('');
    try { await requestVerification(email.trim()); setResendMsg('✓ Mail ist unterwegs.'); }
    catch (_) { setResendMsg('Die Mail ging nicht raus.'); }
  };

  if (done) {
    return (
      <div className="ww-verify-done">
        <div className="ww-verify-emoji">📧</div>
        <h3 className="ww-verify-title">Bestätige deine E-Mail</h3>
        <p className="ww-verify-text">
          Wir haben dir einen Link an <b>{email.trim()}</b> geschickt. Klick ihn an,
          danach kannst du dich anmelden. Schau auch im Spam-Ordner.
        </p>
        <p className="ww-verify-text" style={{ color: 'var(--muted-2)', fontSize: 12 }}>
          Ein Admin schaltet dich dann noch frei.
        </p>
        {resendMsg && <div className={resendMsg.startsWith('✓') ? 'ww-notif-banner-ok' : 'ww-err'} style={{ marginTop: 4 }}>{resendMsg}</div>}
        <button className="ww-big-cta" onClick={onGoLogin} style={{ marginTop: 12 }}>
          <Check size={18} /><span>Zum Anmelden</span>
        </button>
        <button className="ww-text-btn" onClick={resend}>Mail erneut senden</button>
      </div>
    );
  }
  return (
    <div>
      <label className="ww-label"><Mail size={12} /> E-Mail</label>
      <input className="ww-input" type="email" autoComplete="email" placeholder="deine@email.de" value={email} onChange={e => setEmail(e.target.value)} />
      <label className="ww-label"><Lock size={12} /> Passwort (mindestens 8 Zeichen)</label>
      <input className="ww-input" type="password" autoComplete="new-password" placeholder="••••••••" value={password} onChange={e => setPassword(e.target.value)} />
      <label className="ww-label">Dein Name</label>
      <input className="ww-input" placeholder="z.B. Max" value={displayName} onChange={e => setDisplayName(e.target.value)} maxLength={20} />
      <label className="ww-label">Avatar</label>
      <EmojiAvatarPicker value={emoji} onPick={setEmoji} />
      {err && <div className="ww-err">{err}</div>}
      <button className={`ww-big-cta ${valid && !busy ? '' : 'disabled'}`} onClick={submit} disabled={!valid || busy}>
        {busy ? <span className="ww-spinner" /> : <UserPlus size={20} />}<span>{busy ? 'Moment …' : 'Konto anlegen'}</span>
      </button>
    </div>
  );
}
