import { useState, useEffect } from 'react';
import {
  UserPlus, ChevronRight, Users, Check, X, RotateCcw, AlertTriangle, ShieldCheck, Play, Pause, Crown, Mail,
} from 'lucide-react';
import {
  listEventInvites, getInviteContacts, createInvite, isSiteAdmin, isEventCreator, broadcastEmail,
} from '../api.js';
import { appConfirm } from '../ui.jsx';

// ============================================================
// Event code card (prominent share for hosts at top of Home)
// ============================================================

function EventCodeCard({ event }) {
  const [flash, setFlash] = useState(null);
  const code = event?.code || '';
  if (!code) return null;
  const shareUrl = `${location.origin}/?code=${encodeURIComponent(code)}`;
  const handle = async () => {
    try {
      if (navigator.share) {
        await navigator.share({
          title: event.name,
          text: `Join "${event.name}" mit Code ${code}`,
          url: shareUrl,
        });
        setFlash('Geteilt ✓');
      } else if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(code);
        setFlash('Code kopiert ✓');
      }
    } catch (_) { /* user dismissed share sheet — silently ignore */ }
    if (flash !== null) return;
    setTimeout(() => setFlash(null), 1500);
  };
  return (
    <button className="ww-event-code-card" onClick={handle}>
      <div className="ww-event-code-card-left">
        <div className="ww-event-code-card-label">JOIN-CODE</div>
        <div className="ww-event-code-card-val">{code}</div>
      </div>
      <div className="ww-event-code-card-cta">
        {flash || (navigator.share ? '📤 Teilen' : '📋 Kopieren')}
      </div>
    </button>
  );
}

// ============================================================
// Event Settings (host) — slim, module configs live in module drawers
// ============================================================

// Host invites contacts (people they've shared an event with) → push + email.
function InvitePeople({ eventId }) {
  const [contacts, setContacts] = useState(null); // null = not loaded
  const [invited, setInvited] = useState({});
  const [pending, setPending] = useState([]);
  const [open, setOpen] = useState(false);
  const [busyId, setBusyId] = useState(null);

  // Load right away (not lazily on expand) and auto-open when there is
  // actually someone to invite — as a collapsed row the feature was invisible.
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [c, inv] = await Promise.all([getInviteContacts(eventId), listEventInvites(eventId)]);
        if (!alive) return;
        setContacts(c);
        setPending(inv.filter(i => i.status === 'pending'));
        if (c.length > 0) setOpen(true);
      } catch { if (alive) setContacts([]); }
    })();
    return () => { alive = false; };
  }, [eventId]);

  const invite = async (uid) => {
    setBusyId(uid);
    try { await createInvite(eventId, uid); setInvited(m => ({ ...m, [uid]: true })); }
    catch (_) {}
    finally { setBusyId(null); }
  };

  return (
    <div className="ww-section ww-invite-section">
      <button className="ww-collapse-head" onClick={() => setOpen(o => !o)}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <UserPlus size={16} /><h3 style={{ margin: 0 }}>Personen einladen</h3>
          {contacts?.length > 0 && <span className="ww-invite-count">{contacts.length}</span>}
        </span>
        <ChevronRight size={18} style={{ transform: open ? 'rotate(90deg)' : 'none', transition: 'transform .15s' }} />
      </button>
      {open && (<>
        <p className="ww-muted" style={{ fontSize: 12, marginTop: 6 }}>
          Nur Leute, mit denen du schon mal ein Event hattest. Sie kriegen Push + E-Mail mit Beitreten-Link.
        </p>
        {pending.length > 0 && (
          <div style={{ margin: '4px 0 8px' }}>
            <div className="ww-muted" style={{ fontSize: 11 }}>Eingeladen (wartet auf Antwort):</div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 4 }}>
              {pending.map(i => <span key={i.id} className="ww-invite-chip">{i.expand?.invitedUser?.emoji || '🍺'} {i.expand?.invitedUser?.displayName || '?'}</span>)}
            </div>
          </div>
        )}
        {contacts === null && <div className="ww-muted" style={{ fontSize: 12 }}>Lade Kontakte…</div>}
        {contacts && contacts.length === 0 && <div className="ww-muted" style={{ fontSize: 12 }}>Niemand zum Einladen — alle Kontakte sind schon dabei oder eingeladen.</div>}
        <div className="ww-user-mgmt">
          {(contacts || []).map(u => (
            <div key={u.id} className="ww-user-mgmt-row">
              <span className="ww-user-mgmt-emoji">{u.emoji || '🍺'}</span>
              <span className="ww-user-mgmt-name">{u.displayName || '?'}</span>
              {invited[u.id]
                ? <span className="ww-invite-chip">✓ eingeladen</span>
                : <button className="ww-mini-btn green" disabled={busyId === u.id} onClick={() => invite(u.id)}>{busyId === u.id ? '…' : <><UserPlus size={12} /> Einladen</>}</button>}
            </div>
          ))}
        </div>
      </>)}
    </div>
  );
}

// "Leute einladen": join code for everyone, direct invites for hosts.
export function InviteView({ event, admin }) {
  return (
    <div>
      <EventCodeCard event={event} />
      <p className="ww-muted" style={{ fontSize: 14, margin: '10px 2px 0' }}>
        Wer den Code hat, kann unter „Beitreten" mitmachen.
      </p>
      {admin && <InvitePeople eventId={event.id} />}
    </div>
  );
}

export function EventSettingsView({ event, me, members, onSave, onToggleActive, onToggleModule, onResetCounters, onDeleteEvent, onKickMember, onToggleEventHost }) {
  const canManageHosts = isEventCreator(me, event) || isSiteAdmin(me);
  const [name, setName] = useState(event.name || '');
  const [date, setDate] = useState(event.date || '');

  return (
    <div>
      <button className={`ww-big-cta ${event.active ? '' : 'green'}`} style={{ marginTop: 0 }} onClick={onToggleActive}>
        {event.active ? <><Pause size={20} /><span>Pausieren</span></> : <><Play size={20} /><span>Event starten</span></>}
      </button>

      <label className="ww-label">EVENT-NAME</label>
      <input className="ww-input" value={name} onChange={e => setName(e.target.value)} />
      <label className="ww-label">DATUM</label>
      <input className="ww-input" type="date" value={date} onChange={e => setDate(e.target.value)} />
      <button className="ww-big-cta" onClick={() => onSave({ name: name.trim(), date })}>
        <Check size={20} /><span>Speichern</span>
      </button>

      <p className="ww-muted" style={{ fontSize: 12, marginTop: 14 }}>
        📦 <b>Module verwalten</b> findest du jetzt direkt im Home-Tab — der ＋-Button rechts neben den Modulleiste.
      </p>

      <div className="ww-section">
        <div className="ww-section-head"><Users size={16} /><h3>MITGLIEDER ({members.length})</h3></div>
        <p className="ww-muted" style={{ fontSize: 12, marginTop: -4 }}>
          {canManageHosts
            ? 'Event-Host-Rolle gilt nur in diesem Event (start/pause, Module, scoren). Entfernen wirft den User nur aus diesem Event.'
            : 'Wer ist in diesem Event drin.'}
        </p>
        <div className="ww-user-mgmt">
          {members.map(m => {
            const u = m.expand?.user; if (!u) return null;
            const isMe = u.id === me.id;
            const isCreator = event.createdBy === u.id;
            const isThisEventHost = Array.isArray(event.hostUsers) && event.hostUsers.includes(u.id);
            return (
              <div key={m.id} className="ww-user-mgmt-row">
                <span className="ww-user-mgmt-emoji">{u.emoji || '🍺'}</span>
                <span className="ww-user-mgmt-name">
                  {u.displayName || u.email}{isMe && <span className="ww-you">DU</span>}
                  {isCreator && <span className="ww-host-badge"><Crown size={9} /> CREATOR</span>}
                  {!isCreator && isThisEventHost && <span className="ww-event-host-badge"><Crown size={9} /> EVENT-HOST</span>}
                  {u.role === 'admin' && <span className="ww-admin-badge"><ShieldCheck size={9} /> ADMIN</span>}
                </span>
                {canManageHosts && !isMe && !isCreator && (
                  <button
                    className={`ww-mini-btn ${isThisEventHost ? 'active' : ''}`}
                    onClick={() => onToggleEventHost(u.id, !isThisEventHost)}
                    title={isThisEventHost ? 'Event-Host-Rolle entziehen' : 'Zum Event-Host machen'}
                  >
                    {isThisEventHost ? '→ Member' : '→ Host'}
                  </button>
                )}
                {!isMe && !isCreator && (
                  <button className="ww-mini-btn red" onClick={() => onKickMember(m.id)} title="Aus Event entfernen">
                    <X size={12} />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>

      <BroadcastSection eventId={event.id} memberCount={members.length} />

      <div className="ww-danger">
        <div className="ww-danger-head"><AlertTriangle size={14} /> Gefahrenzone</div>
        <button className="ww-danger-btn" onClick={onResetCounters}>
          <RotateCcw size={14} /> Wettkampf-Ergebnisse &amp; Bonuspunkte zurücksetzen
        </button>
        <button className="ww-danger-btn red" onClick={onDeleteEvent}>
          <X size={14} /> Event endgültig löschen
        </button>
      </div>
    </div>
  );
}

// Host → all members email broadcast.
function BroadcastSection({ eventId, memberCount }) {
  const [open, setOpen] = useState(false);
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const valid = subject.trim().length >= 2 && body.trim().length >= 2;

  const send = async () => {
    if (!valid) return;
    if (!await appConfirm(`Nachricht an alle ${memberCount} Teilnehmer per E-Mail senden?`, { title: 'Broadcast senden?', destructive: false, okLabel: 'Senden' })) return;
    setBusy(true); setMsg('');
    try {
      const r = await broadcastEmail(eventId, subject.trim(), body.trim());
      setMsg(`✓ ${r.sent} verschickt${r.failed ? `, ${r.failed} fehlgeschlagen` : ''}.`);
      setSubject(''); setBody('');
    } catch (e) {
      setMsg(`Fehler: ${String(e?.message || e).slice(0, 120)}`);
    } finally { setBusy(false); }
  };

  return (
    <div className="ww-section">
      <button className="ww-section-head" onClick={() => setOpen(o => !o)} style={{ background: 'none', border: 'none', width: '100%', cursor: 'pointer', color: 'inherit' }}>
        <Mail size={16} /><h3 style={{ flex: 1, textAlign: 'left' }}>NACHRICHT AN ALLE (E-MAIL + PUSH)</h3>
        <ChevronRight size={16} style={{ transform: open ? 'rotate(90deg)' : 'none', transition: 'transform .15s' }} />
      </button>
      {open && (
        <div style={{ marginTop: 8 }}>
          <label className="ww-label">BETREFF</label>
          <input className="ww-input" value={subject} onChange={e => setSubject(e.target.value)} maxLength={120} placeholder="z.B. Wichtige Info zum Wochenende" />
          <label className="ww-label">NACHRICHT</label>
          <textarea className="ww-textarea" rows={4} value={body} onChange={e => setBody(e.target.value)} placeholder="Deine Nachricht an alle Teilnehmer…" />
          {msg && <div className={msg.startsWith('✓') ? 'ww-notif-banner-ok' : 'ww-err'} style={{ marginTop: 8 }}>{msg}</div>}
          <button className={`ww-big-cta ${valid && !busy ? '' : 'disabled'}`} onClick={send} disabled={!valid || busy}>
            {busy ? <span className="ww-spinner" /> : <Mail size={18} />}<span>{busy ? 'SENDE…' : `AN ${memberCount} SENDEN`}</span>
          </button>
        </div>
      )}
    </div>
  );
}
