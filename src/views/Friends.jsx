import { useState } from 'react';
import { MessageCircle, Share2, UserMinus } from 'lucide-react';
import { appConfirm } from '../ui.jsx';

// Friends list, independent of events: requests, friends, people from shared
// events, and a link for everybody who isn't there yet.
export function FriendsView({ me, people, onAct, onChat }) {
  const [busy, setBusy] = useState(null);
  const [copied, setCopied] = useState(false);
  const u = (id) => people.users[id] || {};
  const byName = (a, b) => (u(a).displayName || '').localeCompare(u(b).displayName || '');
  const act = async (action, id) => { setBusy(id); await onAct(action, id); setBusy(null); };
  const taken = new Set([...people.friends, ...people.incoming, ...people.outgoing]);
  const suggestions = Object.keys(people.known).filter(id => !taken.has(id) && people.users[id])
    .sort((a, b) => people.known[b].n - people.known[a].n || byName(a, b));

  const link = `${window.location.origin}/?freund=${me.id}`;
  const share = async () => {
    try {
      if (navigator.share) { await navigator.share({ title: 'Boiz', text: `${me.displayName || 'Ich'} bei Boiz als Freund hinzufügen`, url: link }); return; }
      await navigator.clipboard.writeText(link);
      setCopied(true); setTimeout(() => setCopied(false), 1800);
    } catch { /* share sheet dismissed */ }
  };

  const row = (id, sub, actions) => (
    <div key={id} className="fr-row">
      <span className="cv-avatar">{u(id).emoji || '🙂'}</span>
      <span className="fr-main"><span className="fr-name">{u(id).displayName || 'Unbekannt'}</span>{sub && <span className="fr-sub">{sub}</span>}</span>
      {actions}
    </div>
  );

  return (
    <div className="fr">
      {people.incoming.length > 0 && (
        <>
          <h2 className="ab-section-title">Anfragen an dich</h2>
          <div className="ab-group">
            {people.incoming.map(id => row(id, 'möchte mit dir befreundet sein', (
              <span className="fr-btns">
                <button className="ab-pill-btn solid" disabled={busy === id} onClick={() => act('accept', id)}>Annehmen</button>
                <button className="ab-pill-btn quiet" disabled={busy === id} onClick={() => act('remove', id)}>Ablehnen</button>
              </span>
            )))}
          </div>
        </>
      )}

      <h2 className="ab-section-title">Freunde{people.friends.length ? ` (${people.friends.length})` : ''}</h2>
      {people.friends.length === 0 ? (
        <p className="ab-hint">Mit Freunden kannst du schreiben und sie zu Events einladen, auch wenn ihr gerade kein gemeinsames habt.</p>
      ) : (
        <div className="ab-group">
          {[...people.friends].sort(byName).map(id => row(id, people.known[id] ? `${people.known[id].n} ${people.known[id].n === 1 ? 'Event' : 'Events'} zusammen` : '', (
            <span className="fr-btns">
              <button className="ab-iconbtn" onClick={() => onChat(id)} aria-label={`${u(id).displayName} schreiben`}><MessageCircle size={20} /></button>
              <button className="ab-iconbtn dim" aria-label={`${u(id).displayName} entfernen`} onClick={async () => {
                if (await appConfirm(`${u(id).displayName} aus deinen Freunden entfernen? Eure Nachrichten bleiben.`, { title: 'Freundschaft beenden?', okLabel: 'Entfernen' })) act('remove', id);
              }}><UserMinus size={18} /></button>
            </span>
          )))}
        </div>
      )}

      <button className="ab-card fr-share" onClick={share}>
        <span className="ab-card-icon"><Share2 size={20} /></span>
        <span className="ab-card-main">
          <span className="ab-card-title">{copied ? 'Link kopiert' : 'Deinen Freundes-Link teilen'}</span>
          <span className="ab-card-sub">Wer ihn öffnet, schickt dir eine Anfrage.</span>
        </span>
      </button>

      {people.outgoing.length > 0 && (
        <>
          <h2 className="ab-section-title">Wartet auf Antwort</h2>
          <div className="ab-group">
            {people.outgoing.map(id => row(id, '', <button className="ab-pill-btn quiet" disabled={busy === id} onClick={() => act('remove', id)}>Zurückziehen</button>))}
          </div>
        </>
      )}

      {suggestions.length > 0 && (
        <>
          <h2 className="ab-section-title">Kennst du von Events</h2>
          <div className="ab-group">
            {suggestions.map(id => row(id, people.known[id].n > 1 ? `${people.known[id].n} Events zusammen` : people.known[id].last, (
              <button className="ab-pill-btn" disabled={busy === id} onClick={() => act('request', id)}>Hinzufügen</button>
            )))}
          </div>
        </>
      )}
    </div>
  );
}
