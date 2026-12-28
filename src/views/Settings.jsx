import { useState, useEffect } from 'react';
import { Check, Copy, Crown, Pause, Play, RotateCcw, Share2, Trash2, UserMinus } from 'lucide-react';
import { listEventInvites, getInviteContacts, createInvite, isSiteAdmin, isEventCreator } from '../api.js';
import { AnnounceForm } from './Inbox.jsx';

// ============================================================
// Invite people: friends first, then the code for everybody else
// ============================================================

function EventCodeCard({ event }) {
  const [flash, setFlash] = useState('');
  const code = event?.code || '';
  if (!code) return null;
  const url = `${location.origin}/?code=${encodeURIComponent(code)}`;
  const note = (t) => { setFlash(t); setTimeout(() => setFlash(''), 1800); };
  const copy = async () => { try { await navigator.clipboard.writeText(code); note('Code kopiert'); } catch { /* blocked */ } };
  const share = async () => {
    try {
      if (navigator.share) { await navigator.share({ title: event.name, text: `Komm zu „${event.name}“. Code: ${code}`, url }); return; }
      await navigator.clipboard.writeText(url); note('Link kopiert');
    } catch { /* share sheet dismissed */ }
  };
  return (
    <div className="iv-code">
      <span className="iv-code-label">{flash || 'Code zum Beitreten'}</span>
      <button className="iv-code-val" onClick={copy} aria-label={`Code ${code} kopieren`}>{code} <Copy size={18} /></button>
      <button className="ww-big-cta" onClick={share}><Share2 size={18} /><span>Link teilen</span></button>
    </div>
  );
}

function InvitePeople({ eventId }) {
  const [contacts, setContacts] = useState(null); // null = loading
  const [pending, setPending] = useState([]);
  const [busy, setBusy] = useState({});
  const [err, setErr] = useState('');

  useEffect(() => {
    let alive = true;
    Promise.all([getInviteContacts(eventId), listEventInvites(eventId)]).then(([c, inv]) => {
      if (!alive) return;
      setContacts(c);
      setPending(inv.filter(i => i.status === 'pending').map(i => ({ id: i.invitedUser, ...i.expand?.invitedUser })));
    }).catch(() => { if (alive) setContacts([]); });
    return () => { alive = false; };
  }, [eventId]);

  const invite = async (list) => {
    setErr('');
    setBusy(b => ({ ...b, ...Object.fromEntries(list.map(u => [u.id, true])) }));
    const done = [];
    for (const u of list) { try { await createInvite(eventId, u.id); done.push(u); } catch { setErr('Nicht alle Einladungen gingen raus. Versuch es noch mal.'); } }
    const ids = new Set(done.map(u => u.id));
    setPending(p => [...p, ...done]); setContacts(c => c.filter(u => !ids.has(u.id))); setBusy({});
  };

  if (contacts === null) return <p className="ab-hint">Lädt …</p>;
  return (
    <>
      {contacts.length > 0 && (
        <>
          <div className="iv-head">
            <h2 className="ab-section-title">Direkt einladen</h2>
            {contacts.length > 1 && <button className="ww-text-btn" disabled={Object.keys(busy).length > 0} onClick={() => invite(contacts)}>Alle einladen</button>}
          </div>
          <div className="ab-group">
            {contacts.map(u => (
              <div key={u.id} className="fr-row">
                <span className="cv-avatar">{u.emoji || '🙂'}</span>
                <span className="fr-main"><span className="fr-name">{u.displayName || '?'}</span><span className="fr-sub">{u.friend ? 'Befreundet' : u.last}</span></span>
                <button className="ab-pill-btn" disabled={busy[u.id]} onClick={() => invite([u])}>{busy[u.id] ? '…' : 'Einladen'}</button>
              </div>
            ))}
          </div>
          <p className="ab-hint">Eingeladene bekommen eine Mitteilung und eine Mail.</p>
        </>
      )}
      {err && <div className="ww-err">{err}</div>}
      {pending.length > 0 && (
        <>
          <h2 className="ab-section-title">Eingeladen, noch keine Antwort</h2>
          <div className="iv-chips">{pending.map(u => <span key={u.id}>{u.emoji || '🙂'} {u.displayName || '?'}</span>)}</div>
        </>
      )}
    </>
  );
}

export function InviteView({ event, admin }) {
  return (
    <div>
      <EventCodeCard event={event} />
      {admin && <InvitePeople eventId={event.id} />}
    </div>
  );
}

// ============================================================
// Event settings (host)
// ============================================================

export function EventSettingsView({ event, me, members, onSave, onToggleActive, onResetCounters, onDeleteEvent, onKickMember, onToggleEventHost }) {
  const canManageHosts = isEventCreator(me, event) || isSiteAdmin(me);
  const [name, setName] = useState(event.name || '');
  const [date, setDate] = useState(event.date || '');
  const [endDate, setEndDate] = useState(event.endDate || '');
  const dirty = name.trim() !== (event.name || '') || date !== (event.date || '') || endDate !== (event.endDate || '');
  const valid = name.trim().length >= 2;

  return (
    <div>
      <div className={`st-live ${event.active ? 'on' : ''}`}>
        <span className="ab-card-main">
          <span className="ab-card-title">{event.active ? 'Das Event läuft' : 'Das Event ist nicht gestartet'}</span>
          <span className="ab-card-sub ph-text">{event.active ? 'Alle können mitspielen und Punkte sammeln.' : 'Gäste haben schon Chat, Challenges und Programm. Die Spiele kommen dazu, wenn du startest.'}</span>
        </span>
        <button className={`ab-pill-btn ${event.active ? '' : 'solid'}`} onClick={onToggleActive}>
          {event.active ? <><Pause size={15} /> Pausieren</> : <><Play size={15} /> Starten</>}
        </button>
      </div>

      <h2 className="ab-section-title">Ansage an alle</h2>
      <AnnounceForm event={event} />

      <h2 className="ab-section-title">Name und Datum</h2>
      <input className="ww-input" aria-label="Name" value={name} maxLength={60} onChange={e => setName(e.target.value)} />
      <div className="ww-daterange">
        <label className="ww-daterange-field"><span className="ww-daterange-cap">Von</span>
          <input className="ww-input ww-input-date" type="date" value={date} onChange={e => { setDate(e.target.value); if (endDate && e.target.value > endDate) setEndDate(e.target.value); }} /></label>
        <span className="ww-daterange-sep">→</span>
        <label className="ww-daterange-field"><span className="ww-daterange-cap">Bis</span>
          <input className="ww-input ww-input-date" type="date" value={endDate} min={date || undefined} onChange={e => setEndDate(e.target.value)} /></label>
      </div>
      {dirty && (
        <button className={`ww-big-cta ${valid ? '' : 'disabled'}`} disabled={!valid} onClick={() => onSave({ name: name.trim(), date, endDate })}>
          <Check size={20} /><span>Speichern</span>
        </button>
      )}

      <h2 className="ab-section-title">Leute ({members.length})</h2>
      <div className="ab-group">
        {members.map(m => {
          const u = m.expand?.user; if (!u) return null;
          const isMe = u.id === me.id;
          const isCreator = event.createdBy === u.id;
          const isCoHost = Array.isArray(event.hostUsers) && event.hostUsers.includes(u.id);
          const label = [isMe && 'Du', isCreator ? 'Hat das Event erstellt' : isCoHost && 'Host'].filter(Boolean).join(' · ');
          return (
            <div key={m.id} className="fr-row">
              <span className="cv-avatar">{u.emoji || '🙂'}</span>
              <span className="fr-main"><span className="fr-name">{u.displayName || 'Unbekannt'}</span>{label && <span className="fr-sub">{label}</span>}</span>
              <span className="fr-btns">
                {canManageHosts && !isMe && !isCreator && (
                  <button className={`ab-pill-btn ${isCoHost ? '' : 'quiet'}`} aria-pressed={isCoHost} onClick={() => onToggleEventHost(u.id, !isCoHost)}><Crown size={14} /> Host</button>
                )}
                {!isMe && !isCreator && <button className="ab-iconbtn dim" onClick={() => onKickMember(m.id)} aria-label={`${u.displayName} entfernen`}><UserMinus size={18} /></button>}
              </span>
            </div>
          );
        })}
      </div>
      {canManageHosts && <p className="ab-hint">Hosts können das Event starten, Spiele einschalten und Punkte vergeben. Das gilt nur hier.</p>}

      <h2 className="ab-section-title">Löschen</h2>
      <div className="ab-group">
        <button className="ab-row danger" onClick={onResetCounters}><span className="ab-row-icon"><RotateCcw size={18} /></span><span className="ab-row-main"><span className="ab-row-title">Wettkämpfe und Bonuspunkte zurücksetzen</span></span></button>
        <button className="ab-row danger" onClick={onDeleteEvent}><span className="ab-row-icon"><Trash2 size={18} /></span><span className="ab-row-main"><span className="ab-row-title">Event löschen</span></span></button>
      </div>
    </div>
  );
}
