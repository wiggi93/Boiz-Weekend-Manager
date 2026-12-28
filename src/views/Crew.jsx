import { useContext, useState, useEffect } from 'react';
import { Beer, Check, Utensils, ChevronRight } from 'lucide-react';
import { computeTotalPoints } from '../lib/points.js';
import { CouplesContext, partnerIn, CouplesEditor } from '../teams.jsx';

// ============================================================
// Crew
// ============================================================

export function CrewView({ members, statsMap, event, competitions, matches, jeopardy, gg, sw, wz, party, challenges, challengeEntries, myId, onShowUserDetail, onSaveMyWishes, admin, onSetCouple }) {
  const couples = useContext(CouplesContext);
  const nameOf = (uid) => members.find(m => m.expand?.user?.id === uid)?.expand.user.displayName || '?';
  // Couples stand next to each other in the list.
  const sorted = [];
  for (const m of members) {
    if (sorted.includes(m)) continue;
    sorted.push(m);
    const p = partnerIn(couples, m.expand?.user?.id);
    const pm = p && members.find(x => x.expand?.user?.id === p);
    if (pm && !sorted.includes(pm)) sorted.push(pm);
  }
  const myMembership = members.find(m => (m.expand?.user?.id || m.user) === myId);
  return (
    <div className="ww-crew">
      {myMembership && (
        <MyEventWishes membership={myMembership} onSave={onSaveMyWishes} eventName={event.name} />
      )}
      {members.length > 1 && (
        <>
          <div className="ab-section-title">Pärchen</div>
          <CouplesEditor members={members} me={{ id: myId }} admin={admin} onSet={onSetCouple} />
        </>
      )}
      <div className="ab-section-title">Alle ({members.length})</div>
      <div className="ww-crew-list">
        {sorted.map(m => {
          const u = m.expand?.user; if (!u) return null;
          const s = statsMap[u.id] || {};
          const points = computeTotalPoints(u.id, s, competitions, matches, jeopardy, challenges, challengeEntries, gg, sw, wz, party);
          // Event-specific wishes live on the membership row.
          const food = m.foodWishes || '';
          const drink = m.drinkWishes || '';
          return (
            <div key={u.id} className={`ww-crew-card ${u.id === myId ? 'me' : ''}`}>
              <button className="ww-crew-head clickable" onClick={() => onShowUserDetail?.(u.id)}>
                <div className="ww-crew-emoji">{u.emoji || '🍺'}</div>
                <div className="ww-crew-name">{u.displayName || u.email}{u.id === myId && <span className="ww-you">Du</span>}
                  {partnerIn(couples, u.id) && <span className="cpl-with">💞 {nameOf(partnerIn(couples, u.id))}</span>}
                </div>
                <div className="ww-crew-pts">{points} pkt</div>
              </button>
              {food && <div className="ww-crew-line"><b>Essen:</b> {food}</div>}
              {drink && <div className="ww-crew-line"><b>Trinken:</b> {drink}</div>}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// Editable card for the current user's event-specific food/drink wishes.
function MyEventWishes({ membership, onSave, eventName }) {
  const [food, setFood] = useState(membership.foodWishes || '');
  const [drink, setDrink] = useState(membership.drinkWishes || '');
  const [open, setOpen] = useState(false);
  useEffect(() => {
    setFood(membership.foodWishes || '');
    setDrink(membership.drinkWishes || '');
  }, [membership.id, membership.foodWishes, membership.drinkWishes]);
  const dirty = food !== (membership.foodWishes || '') || drink !== (membership.drinkWishes || '');
  const hasWishes = (membership.foodWishes || '').trim() || (membership.drinkWishes || '').trim();

  return (
    <div className="ww-mywishes">
      <button className="ww-mywishes-head" onClick={() => setOpen(o => !o)}>
        <Utensils size={15} />
        <span className="ww-mywishes-title">Meine Wünsche für dieses Event</span>
        <ChevronRight size={16} style={{ transform: open ? 'rotate(90deg)' : 'none', transition: 'transform .15s' }} />
      </button>
      {!open && !hasWishes && (
        <p className="ww-muted" style={{ fontSize: 12, margin: '4px 2px 0' }}>
          Noch keine Wünsche — tippe zum Hinzufügen, was du auf {eventName} essen/trinken willst.
        </p>
      )}
      {!open && hasWishes && (
        <div className="ww-mywishes-summary">
          {membership.foodWishes && <div className="ww-crew-line"><b>Essen:</b> {membership.foodWishes}</div>}
          {membership.drinkWishes && <div className="ww-crew-line"><b>Trinken:</b> {membership.drinkWishes}</div>}
        </div>
      )}
      {open && (
        <div className="ww-mywishes-form">
          <label className="ww-label"><Utensils size={12} /> ESSENSWÜNSCHE (DIESES EVENT)</label>
          <textarea className="ww-textarea" rows={2} value={food} onChange={e => setFood(e.target.value)}
            placeholder="z.B. Spareribs, Grillkäse, viel Fleisch..." />
          <label className="ww-label"><Beer size={12} /> GETRÄNKEWÜNSCHE (DIESES EVENT)</label>
          <textarea className="ww-textarea" rows={2} value={drink} onChange={e => setDrink(e.target.value)}
            placeholder="z.B. Tannenzäpfle, Bourbon, Mate..." />
          <button className={`ww-big-cta ${dirty ? '' : 'disabled'}`} disabled={!dirty}
            onClick={() => onSave({ foodWishes: food.trim(), drinkWishes: drink.trim() })}>
            <Check size={18} /><span>Wünsche speichern</span>
          </button>
        </div>
      )}
    </div>
  );
}
