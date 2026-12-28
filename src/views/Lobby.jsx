import { Check, X, ShieldCheck, Mail, Shield, Play, Pause } from 'lucide-react';
import { isSiteAdmin, isHost } from '../api.js';
import { formatEventDates } from '../lib/format.js';
import { JoinForm, CreateEventForm } from '../shell.jsx';
import { ProfileView } from './Profile.jsx';

// ============================================================
// Lobby
// ============================================================

export function Lobby({
  me, memberships, allEvents, allUsers, view, setView, onPick, onJoin, onCreate,
  onLogout, onSaveProfile, onDeleteEvent, onToggleActiveAdmin, onSetUserRole, onDeleteUser, onSetUserApproved, onSetUserVerified,
  invites = [], onAcceptInvite, onDeclineInvite,
}) {
  const siteAdmin = isSiteAdmin(me);
  const canCreate = isHost(me);
  const onProfile = view === 'profile';
  return (
    <div className="ww-auth">
      <div className="ww-auth-fixed">
        <div className="ww-lobby-top">
          <div className="ww-auth-header" style={{ flex: 1 }}>
            <div className="ww-tag">SERVUS, {(me.displayName || me.email).toUpperCase()}</div>
            <h1 className="ww-display ww-title-huge">{onProfile ? 'Profil' : 'Events'}</h1>
            {!onProfile && <p className="ww-muted">Tritt einem Event bei{canCreate ? ' oder erstelle ein neues' : ''}.</p>}
          </div>
          <button
            className={`ww-avatar-btn ${onProfile ? 'active' : ''}`}
            onClick={() => setView(onProfile ? 'list' : 'profile')}
            aria-label="Profil"
            title="Profil & Einstellungen"
          >
            {me.emoji || '🍺'}
          </button>
        </div>
        {!onProfile && (
          <div className="ww-auth-tabs">
            <button className={`ww-auth-tab ${view === 'list' ? 'active' : ''}`} onClick={() => setView('list')}>Meine</button>
            <button className={`ww-auth-tab ${view === 'join' ? 'active' : ''}`} onClick={() => setView('join')}>Beitreten</button>
            {canCreate && <button className={`ww-auth-tab ${view === 'create' ? 'active' : ''}`} onClick={() => setView('create')}>NEU</button>}
            {siteAdmin && <button className={`ww-auth-tab ${view === 'admin' ? 'active' : ''}`} onClick={() => setView('admin')}>Alle</button>}
            {siteAdmin && <button className={`ww-auth-tab ${view === 'users' ? 'active' : ''}`} onClick={() => setView('users')}>User</button>}
          </div>
        )}
      </div>
      <div className="ww-auth-scroll">
        {!onProfile && (
          <>
            {view === 'list' && (
              <div>
                {invites.length > 0 && (
                  <div className="ww-invite-block">
                    <p className="ww-label" style={{ marginTop: 0 }}>🎉 EINLADUNGEN ({invites.length})</p>
                    {invites.map(inv => {
                      const ev = inv.expand?.event;
                      const by = inv.expand?.invitedBy;
                      return (
                        <div key={inv.id} className="ww-invite-card">
                          <div className="ww-invite-info">
                            <div className="ww-invite-name">{ev?.name || 'Event'}</div>
                            <div className="ww-invite-by">von {by ? `${by.emoji || '🍺'} ${by.displayName || by.email?.split('@')[0]}` : 'einem Host'}{ev?.date ? ` · ${ev.date}` : ''}</div>
                          </div>
                          <div className="ww-invite-actions">
                            <button className="ww-mini-btn green" onClick={() => onAcceptInvite?.(inv)}><Check size={13} /> Beitreten</button>
                            <button className="ww-mini-btn red" onClick={() => onDeclineInvite?.(inv.id)}><X size={12} /></button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
                {memberships.length === 0 && invites.length === 0 && <p className="ww-muted">Noch keine Events. Joine eins per Code 🎟️</p>}
                <div className="ww-user-grid">
                  {memberships.map(m => {
                    const ev = m.expand?.event;
                    if (!ev) return null;
                    return (
                      <button key={m.id} className="ww-user-card" onClick={() => onPick(ev.id)}>
                        <div className="ww-user-emoji">{ev.active ? '🟢' : '⏸'}</div>
                        <div>
                          <div className="ww-user-name">{ev.name}</div>
                          <div className="ww-muted" style={{ fontSize: 11 }}>{formatEventDates(ev)} · CODE {ev.code}</div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
            {view === 'join' && <JoinForm onSubmit={onJoin} />}
            {view === 'create' && canCreate && <CreateEventForm onSubmit={onCreate} />}
            {view === 'admin' && siteAdmin && (
              <AdminAllEvents events={allEvents} onPick={onPick} onDelete={onDeleteEvent} onToggleActive={onToggleActiveAdmin} />
            )}
            {view === 'users' && siteAdmin && (
              <AdminAllUsers me={me} users={allUsers} onSetRole={onSetUserRole} onDelete={onDeleteUser} onSetApproved={onSetUserApproved} onSetVerified={onSetUserVerified} />
            )}
          </>
        )}
        {onProfile && <ProfileView me={me} onSave={onSaveProfile} onLogout={onLogout} />}
      </div>
    </div>
  );
}

function AdminAllUsers({ me, users, onSetRole, onDelete, onSetApproved, onSetVerified }) {
  if (users.length === 0) return <p className="ww-muted">Lade…</p>;
  const others = users.filter(u => u.id !== me.id);
  const pending = others.filter(u => !u.approved && u.role !== 'admin');
  const renderRow = (u) => (
    <div key={u.id} className="ww-user-mgmt-row">
      <span className="ww-user-mgmt-emoji">{u.emoji || '🍺'}</span>
      <span className="ww-user-mgmt-name">
        {u.displayName || u.email}
        {u.role === 'admin' && <span className="ww-admin-badge"><ShieldCheck size={9} /> ADMIN</span>}
        {u.role === 'host' && <span className="ww-host-badge"><Shield size={9} /> HOST</span>}
        {!u.approved && u.role !== 'admin' && <span className="ww-pending-badge">WARTET</span>}
        {!u.verified && <span className="ww-pending-badge" style={{ background: 'var(--muted-2)', color: '#fff' }}>UNVERIFIZIERT</span>}
      </span>
      {!u.approved && u.role !== 'admin' ? (
        <button className="ww-mini-btn green" onClick={() => onSetApproved(u.id, true)} title="Freischalten">
          <Check size={13} /> OK
        </button>
      ) : (
        <div className="ww-role-pick" role="radiogroup" aria-label="Rolle">
          {['member', 'host', 'admin'].map(r => (
            <button
              key={r}
              className={`ww-role-btn ${(u.role || 'member') === r ? 'active' : ''}`}
              onClick={() => (u.role || 'member') !== r && onSetRole(u.id, r)}
              aria-pressed={(u.role || 'member') === r}
              title={r.toUpperCase()}
            >{r[0].toUpperCase()}</button>
          ))}
        </div>
      )}
      {!u.verified && onSetVerified && (
        <button className="ww-mini-btn" onClick={() => onSetVerified(u.id, true)} title="E-Mail manuell verifizieren">
          <Mail size={12} /> ✓
        </button>
      )}
      <button className="ww-mini-btn red" onClick={() => onDelete(u.id)} title="User löschen"><X size={12} /></button>
    </div>
  );
  return (
    <div>
      {pending.length > 0 && (
        <div className="ww-pending-block">
          <p className="ww-label" style={{ marginTop: 0 }}>⏳ WARTEN AUF FREIGABE ({pending.length})</p>
          <div className="ww-user-mgmt">{pending.map(renderRow)}</div>
        </div>
      )}
      <p className="ww-muted" style={{ fontSize: 12 }}>
        Alle registrierten User. Tap auf <b>M</b> / <b>H</b> / <b>A</b> setzt die Rolle:
        Member kann nur joinen, Host darf Events erstellen, Admin alles.
      </p>
      <div className="ww-user-mgmt">
        {others.filter(u => u.approved || u.role === 'admin').map(renderRow)}
      </div>
    </div>
  );
}

function AdminAllEvents({ events, onPick, onDelete, onToggleActive }) {
  if (!events.length) return <p className="ww-muted">Keine Events erstellt.</p>;
  return (
    <div className="ww-user-grid">
      {events.map(ev => (
        <div key={ev.id} className="ww-admin-event-card">
          <button className="ww-admin-event-main" onClick={() => onPick(ev.id)}>
            <div className="ww-user-emoji">{ev.active ? '🟢' : '⏸'}</div>
            <div>
              <div className="ww-user-name">{ev.name}</div>
              <div className="ww-muted" style={{ fontSize: 11 }}>{formatEventDates(ev)} · CODE {ev.code}</div>
            </div>
          </button>
          <div className="ww-admin-event-actions">
            <button className="ww-mini-btn" onClick={() => onToggleActive(ev.id, !ev.active)}>
              {ev.active ? <><Pause size={11} /> Pause</> : <><Play size={11} /> Start</>}
            </button>
            <button className="ww-mini-btn red" onClick={() => onDelete(ev.id)}><X size={11} /></button>
          </div>
        </div>
      ))}
    </div>
  );
}
