import { useEffect, useState } from 'react';
import { TOW, towFont, engraved } from '../design/tow';
import { geleden, wanneerVol } from '../lib/geleden';
import { useTheme } from '../theme';
import { usePwa } from '../pwa';
import { supabase, TOW_FEEDBACK } from '../lib/supabase';
import { useAuth, authSignIn, authSignUp, authSignOut, authResetPassword } from '../lib/auth';
import { useListSync } from '../listSync';
import { deriveKey, type CloudLists, type CloudVersie } from '../lib/listSync';
import {
  useCampagnes, kiesCampagne, verversCampagnes, hernoemRegiment, regimentSlug, isCampagneLijst,
} from '../lib/campaign';
import { usePersistentState, setPersisted } from '../store';
import {
  useTestAccounts, voegTestAccountToe, verwijderTestAccount, wisselNaarTestAccount,
  STANDAARD_TESTACCOUNTS, type TestAccount,
} from '../lib/testAccounts';
import { LogoMark } from './LogoMark';
import { campaignUnitId } from '../lib/owbBuilder';
import { withViewTransition } from '../lib/motion';

const eb = engraved as React.CSSProperties;
const APP_VERSION = __APP_VERSION__;
const BUILD_SHA = __BUILD_SHA__;
const BUILD_DATE = __BUILD_DATE__;
// e.g. "0.1.0 · 0dea538 · 2026-06-14"
const BUILD_LABEL = `${APP_VERSION} · ${BUILD_SHA} · ${BUILD_DATE}`;

// Settings screen — currently the home of "install app" and "updates", with room to grow.
export function SettingsMode({ onTactics }: { onTactics?: () => void } = {}) {
  const { canInstall, installed, promptInstall, needRefresh, updateApp, checkForUpdate } = usePwa();
  const { mode, set: setTheme } = useTheme();
  // Target calculator op de unitkaart in een game: standaard uit (22-11-2026). Zelfde sleutel als UnitCard.
  const [targetAan, setTargetAan] = usePersistentState<boolean>('tow:target-calc', false);
  const [checking, setChecking] = useState(false);
  const [checkedNote, setCheckedNote] = useState<string | null>(null);

  const card: React.CSSProperties = {
    border: `1px solid ${TOW.line}`,
    borderRadius: 14,
    background: TOW.panel2,
    padding: 16,
    marginBottom: 12,
  };
  const goldBtn: React.CSSProperties = {
    border: 'none',
    borderRadius: 11,
    cursor: 'pointer',
    padding: '12px 18px',
    background: `linear-gradient(180deg, ${TOW.goldBright}, ${TOW.gold} 55%, ${TOW.goldDeep})`,
    color: TOW.onGrad,
    fontFamily: towFont.display,
    fontWeight: 700,
    fontSize: 15,
  };
  const ghostBtn: React.CSSProperties = {
    border: `1px solid ${TOW.lineStrong}`,
    borderRadius: 11,
    cursor: 'pointer',
    padding: '11px 16px',
    background: 'transparent',
    color: TOW.goldDeep,
    fontFamily: towFont.display,
    fontWeight: 600,
    fontSize: 14,
  };
  const title: React.CSSProperties = { ...eb, fontSize: 9.5, color: TOW.goldDeep, marginBottom: 6 };
  const body: React.CSSProperties = { fontFamily: towFont.serif, fontSize: 14, color: TOW.parchDim, lineHeight: 1.45 };

  const onCheck = () => {
    setChecking(true);
    setCheckedNote(null);
    checkForUpdate();
    // The SW update is async; give it a moment, then report.
    window.setTimeout(() => {
      setChecking(false);
      setCheckedNote(needRefresh ? null : 'You’re on the latest version.');
    }, 2500);
  };

  return (
    <div className="tow-field" style={{ height: '100%', overflowY: 'auto', color: TOW.ink }}>
      <div style={{ maxWidth: 560, margin: '0 auto', padding: '20px 16px 40px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 18 }}>
          <LogoMark size={40} radius={9} />
          <div>
            <h1 style={{ fontFamily: towFont.display, fontWeight: 700, fontSize: 24, color: TOW.ink, margin: 0 }}>Settings</h1>
            <div style={{ ...eb, fontSize: 9, color: TOW.muted, marginTop: 2 }}>Old World Companion · v{APP_VERSION}</div>
          </div>
        </div>

        {/* Install */}
        <div style={card}>
          <div style={title}>Install app</div>
          {installed ? (
            <div style={body}>✓ The companion is installed and runs as an app.</div>
          ) : canInstall ? (
            <>
              <div style={{ ...body, marginBottom: 12 }}>
                Install the companion to your home screen / desktop for a full-screen app that also works offline.
              </div>
              <button style={goldBtn} onClick={() => promptInstall()}>
                Install the app
              </button>
            </>
          ) : (
            <>
              <div style={{ ...body, marginBottom: 8 }}>
                Your browser hasn’t offered an install prompt yet. You can still add it manually:
              </div>
              <ul style={{ ...body, margin: 0, paddingLeft: 18 }}>
                <li><b>Chrome (desktop):</b> click the install icon ⊕ in the address bar, or menu ⋮ → “Install Old World Companion”.</li>
                <li><b>Android / Chrome:</b> menu ⋮ → “Install app”.</li>
                <li><b>iPhone / Safari:</b> Share → “Add to Home Screen”.</li>
              </ul>
            </>
          )}
        </div>

        {/* Appearance */}
        <div style={card}>
          <div style={title}>Appearance</div>
          <div style={{ ...body, marginBottom: 12 }}>Choose a light or dark theme for the app.</div>
          <div style={{ display: 'flex', gap: 8 }}>
            {(['light', 'dark'] as const).map((m) => {
              const on = mode === m;
              return (
                // Ivory <-> Slate Night cross-fades (view transition) instead of flipping. Tapping the
                // theme that is already on did nothing before and still does nothing.
                <button key={m} onClick={() => { if (!on) withViewTransition(() => setTheme(m), 'fade'); }} aria-pressed={on}
                  style={{ flex: 1, padding: '11px 14px', borderRadius: 11, cursor: 'pointer', border: `1px solid ${on ? TOW.goldDeep : TOW.lineStrong}`, background: on ? 'rgba(138,108,48,0.14)' : 'transparent', color: on ? TOW.goldDeep : TOW.parchDim, fontFamily: towFont.display, fontWeight: 600, fontSize: 14.5 }}>
                  {m === 'light' ? 'Light' : 'Dark'}
                </button>
              );
            })}
          </div>
        </div>

        {/* Target calculator: aan/uit voor de Target-knop op de unitkaart in een game. */}
        <div style={card}>
          <div style={title}>Target calculator</div>
          <div style={{ ...body, marginBottom: 12 }}>Adds a Target button to unit cards in a game: expected wounds against each enemy unit.</div>
          <div style={{ display: 'flex', gap: 8 }}>
            {([false, true] as const).map((v) => {
              const on = targetAan === v;
              return (
                <button key={String(v)} onClick={() => setTargetAan(v)} aria-pressed={on}
                  style={{ flex: 1, padding: '11px 14px', borderRadius: 11, cursor: 'pointer', border: `1px solid ${on ? TOW.goldDeep : TOW.lineStrong}`, background: on ? 'rgba(138,108,48,0.14)' : 'transparent', color: on ? TOW.goldDeep : TOW.parchDim, fontFamily: towFont.display, fontWeight: 600, fontSize: 14.5 }}>
                  {v ? 'On' : 'Off'}
                </button>
              );
            })}
          </div>
        </div>

        {/* Tactics library: de tactiekdatabank (nog geen hoofdtab, 22-11-2026). */}
        {onTactics && (
          <button
            type="button"
            onClick={onTactics}
            className="m-nopress"
            style={{ ...card, width: '100%', minHeight: 52, display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer', textAlign: 'left', color: TOW.ink }}
          >
            <span style={{ flex: 1, minWidth: 0, fontFamily: towFont.display, fontWeight: 600, fontSize: 15.5, color: TOW.ink }}>Tactics library</span>
            <span aria-hidden style={{ fontSize: 20, lineHeight: 1, color: TOW.muted }}>›</span>
          </button>
        )}

        {/* Updates */}
        <div style={card}>
          <div style={title}>Updates</div>
          {needRefresh ? (
            <>
              <div style={{ ...body, marginBottom: 12, color: TOW.ink }}>A new version is ready.</div>
              <button style={goldBtn} onClick={updateApp}>
                Update now
              </button>
            </>
          ) : (
            <>
              <div style={{ ...body, marginBottom: 12 }}>
                The app updates itself automatically. You can also check now.
              </div>
              <button style={{ ...ghostBtn, opacity: checking ? 0.6 : 1 }} onClick={onCheck} disabled={checking}>
                {checking ? 'Checking…' : 'Check for updates'}
              </button>
              {checkedNote && (
                <div style={{ ...body, marginTop: 10, color: TOW.goldDeep }}>{checkedNote}</div>
              )}
            </>
          )}
        </div>

        {/* Account */}
        <AccountSection card={card} title={title} body={body} goldBtn={goldBtn} ghostBtn={ghostBtn} />

        {/* Campaign */}
        <CampaignSection card={card} title={title} body={body} goldBtn={goldBtn} ghostBtn={ghostBtn} />

        {/* Sync army lists */}
        <ListSyncSection card={card} title={title} body={body} goldBtn={goldBtn} ghostBtn={ghostBtn} />

        {/* Feedback */}
        <FeedbackSection card={card} title={title} body={body} goldBtn={goldBtn} ghostBtn={ghostBtn} />

        {/* About */}
        <div style={card}>
          <div style={title}>About</div>
          <div style={body}>
            Rules quoted verbatim from{' '}
            <a href="https://tow.whfb.app/" target="_blank" rel="noreferrer" style={{ color: TOW.goldDeep, textDecoration: 'underline' }}>
              tow.whfb.app
            </a>
            . Unofficial personal-use aid. Warhammer: The Old World © Games Workshop.
          </div>
        </div>

        {/* Version */}
        <div style={card}>
          <div style={title}>Version</div>
          <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 12 }}>
            <span style={{ ...body, color: TOW.ink, fontWeight: 600 }}>v{APP_VERSION}</span>
            <span style={{ fontFamily: towFont.serif, fontSize: 12.5, color: TOW.muted }}>build {BUILD_SHA} · {BUILD_DATE}</span>
          </div>
        </div>

        {/* Test accounts (advanced) */}
        <TestAccountsSection card={card} title={title} body={body} goldBtn={goldBtn} ghostBtn={ghostBtn} />
      </div>
    </div>
  );
}

/**
 * "Earlier versions" — de bewaarde cloud-kopieën, en de knop om er een terug te zetten.
 *
 * WAAROM DIT ER MOET ZIJN. De server bewaart al sinds 02-08 de laatste tien versies per sleutel, en
 * de botsings-dialoog beloofde met zoveel woorden dat de niet-gekozen kopie terug te halen was. Maar
 * er was geen enkele weg ernaartoe: "Fetch now" haalt de HUIDIGE rij op, en die had je met "Keep this
 * device" net zelf overschreven. De belofte klopte op de server en nergens anders (Joost 20-09).
 *
 * Standaard ingeklapt: dit is een noodgreep, geen dagelijks gereedschap, en tien tijdstempels boven
 * de gewone knoppen maken het scherm alleen maar drukker.
 *
 * Terugzetten VRAAGT een bevestiging, anders dan "Fetch now". Daar haal je op wat er nú staat; hier
 * draai je de tijd terug op alle apparaten tegelijk, en dat is niet iets wat je per ongeluk doet.
 */
function EerdereVersies({ body, ghostBtn }: { body: React.CSSProperties; ghostBtn: React.CSSProperties }) {
  const sync = useListSync();
  const [open, setOpen] = useState(false);
  const [rijen, setRijen] = useState<CloudVersie[] | null>(null);
  const [bezig, setBezig] = useState(false);
  const [fout, setFout] = useState<string | null>(null);
  const [bevestig, setBevestig] = useState<number | null>(null);

  const laad = async () => {
    setBezig(true); setFout(null);
    try { setRijen(await sync.versies()); }
    catch (e) { setFout(e instanceof Error ? e.message : 'Could not load earlier versions.'); }
    finally { setBezig(false); }
  };

  if (!open) {
    return (
      <button
        style={{ ...ghostBtn, marginTop: 8, color: TOW.muted, borderColor: TOW.line }}
        onClick={() => { setOpen(true); if (!rijen) void laad(); }}
      >
        Earlier versions…
      </button>
    );
  }

  // Stays a conditional render (opening loads the versions); the panel rises in.
  return (
    <div className="m-rise" style={{ marginTop: 10, border: `1px solid ${TOW.line}`, borderRadius: 10, padding: '10px 12px', background: TOW.panel }}>
      <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 8, marginBottom: 8 }}>
        <div style={{ ...eb, fontSize: 8.5, color: TOW.gold }}>Earlier versions</div>
        <button style={{ ...ghostBtn, padding: '4px 8px', fontSize: 12, borderColor: TOW.line, color: TOW.muted }} onClick={() => setOpen(false)}>Close</button>
      </div>
      <div style={{ ...body, marginBottom: 10 }}>
        The last ten saved copies of this key, newest first. Taking one puts it back on this device
        <b> and</b> in the cloud, so your other devices get it too.
      </div>
      {bezig && <div style={{ ...body, fontStyle: 'italic' }}>Loading…</div>}
      {fout && <div style={{ ...body, color: TOW.blood }}>{fout}</div>}
      {rijen && rijen.length === 0 && !bezig && (
        <div style={{ ...body, fontStyle: 'italic', color: TOW.muted }}>
          Nothing saved yet — a version is kept each time the cloud copy is replaced.
        </div>
      )}
      {rijen && rijen.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {rijen.map((v) => (
            <div key={v.id} style={{ border: `1px solid ${TOW.line}`, borderRadius: 9, padding: '8px 10px', background: TOW.cardLt }}>
              <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 }}>
                <span style={{ fontFamily: towFont.display, fontWeight: 600, fontSize: 13.5, color: TOW.ink }}>
                  {v.aantal} list{v.aantal === 1 ? '' : 's'}
                </span>
                {/* Relatief ("until 3 hours ago") om snel de goede te vinden, exact ernaast om zeker te
                    zijn (28-10-2026). */}
                <span style={{ fontFamily: towFont.serif, fontSize: 11.5, color: TOW.muted, textAlign: 'right' }} title={wanneerVol(v.vervangenOp)}>
                  until {geleden(v.vervangenOp)}
                  <span style={{ display: 'block', fontSize: 10.5 }}>{wanneerVol(v.vervangenOp)}</span>
                </span>
              </div>
              {/* De NAMEN, niet alleen een aantal: "5 lists" zegt niet of dit de kopie is die je zoekt. */}
              {v.namen.length > 0 && (
                <div style={{ fontFamily: towFont.serif, fontSize: 12, color: TOW.inkDim, lineHeight: 1.45, marginTop: 2 }}>
                  {v.namen.slice(0, 6).join(', ')}{v.namen.length > 6 ? `, and ${v.namen.length - 6} more` : ''}
                </div>
              )}
              {bevestig === v.id ? (
                <div style={{ display: 'flex', gap: 6, marginTop: 8, flexWrap: 'wrap' }}>
                  <button
                    style={{ ...ghostBtn, padding: '6px 10px', fontSize: 12.5, borderColor: TOW.goldDeep, color: TOW.ink, opacity: sync.status === 'syncing' ? 0.6 : 1 }}
                    disabled={sync.status === 'syncing'}
                    onClick={async () => { await sync.herstelVersie(v.id); setBevestig(null); void laad(); }}
                  >
                    Yes, replace everything with this
                  </button>
                  <button style={{ ...ghostBtn, padding: '6px 10px', fontSize: 12.5, borderColor: TOW.line, color: TOW.muted }} onClick={() => setBevestig(null)}>Cancel</button>
                </div>
              ) : (
                <button style={{ ...ghostBtn, padding: '6px 10px', fontSize: 12.5, marginTop: 8 }} onClick={() => setBevestig(v.id)}>Restore this</button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** Een klok die elke `ms` tikt, zodat "3 minutes ago" niet blijft hangen terwijl je kijkt. */
function useNu(ms: number): number {
  const [nu, setNu] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNu(Date.now()), ms);
    return () => window.clearInterval(t);
  }, [ms]);
  return nu;
}

/**
 * Status + knoppen van de lijst-sync, voor beide routes (account en wachtwoord).
 *
 * SINDS HET SAMENVOEGEN (28-10-2026). Vroeger stonden hier "Upload now" en "Fetch now" naast elkaar,
 * en wat ze precies deden was niet te zien: "upload" schreef dit apparaat blind over de cloud heen.
 * Nu voegt de sync zelf alles samen, dus de hoofdknop is gewoon "Sync now" (ophalen, samenvoegen,
 * pushen). De twee harde varianten blijven als noodgreep, met een naam die zegt wat ze vervangen, en
 * vragen één bevestiging: ze gooien bewust de andere kant weg (Joost: "gewoon altijd dezelfde
 * lijsten" — dat moet vanzelf gaan, niet via een keuze).
 */
function SyncBediening({
  body, goldBtn, ghostBtn, onStop,
}: {
  body: React.CSSProperties; goldBtn: React.CSSProperties; ghostBtn: React.CSSProperties;
  onStop?: () => void;
}) {
  const sync = useListSync();
  const nu = useNu(30_000);
  const [bezig, setBezig] = useState(false);
  const [bevestig, setBevestig] = useState<'cloud' | 'hier' | null>(null);
  const druk = sync.status === 'syncing' || bezig;

  const doe = async (fn: () => Promise<void>) => {
    setBezig(true);
    try { await fn(); } finally { setBezig(false); setBevestig(null); }
  };

  // "Synced · 3 minutes ago" = wanneer dit apparaat voor het laatst heeft vastgesteld dat het gelijk
  // is aan de cloud, ook als er niets veranderde. Dat is de vraag die je hebt ("is mijn telefoon
  // bij?"); wanneer de cloud zelf het laatst veranderde staat in de tooltip.
  const gecontroleerd = sync.lastCheckedAt ?? sync.lastSyncedAt;
  const statusText = sync.status === 'syncing' ? 'Syncing…'
    : sync.status === 'error' ? 'Sync error'
    : gecontroleerd ? `Synced · ${geleden(gecontroleerd, nu)}`
    : 'Connected';
  const statusTitel = [
    sync.lastCheckedAt ? `Last checked: ${wanneerVol(sync.lastCheckedAt)}` : null,
    sync.lastSyncedAt ? `Cloud copy last changed: ${wanneerVol(sync.lastSyncedAt)}` : null,
  ].filter(Boolean).join(' · ') || undefined;
  const statusColor = sync.status === 'error' ? TOW.blood : sync.status === 'synced' ? '#4f6b3a' : TOW.muted;

  const klein: React.CSSProperties = { ...ghostBtn, padding: '7px 11px', fontSize: 12.5, color: TOW.inkDim, borderColor: TOW.line };
  const uitleg: React.CSSProperties = { fontFamily: towFont.serif, fontSize: 12, color: TOW.muted, lineHeight: 1.4, margin: '3px 0 0' };

  const hard = (soort: 'cloud' | 'hier', label: string, tekst: string, fn: () => Promise<void>) => (
    <div style={{ marginTop: 8 }}>
      {bevestig === soort ? (
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          <button style={{ ...klein, borderColor: TOW.goldDeep, color: TOW.ink, opacity: druk ? 0.6 : 1 }} disabled={druk} onClick={() => doe(fn)}>
            {druk ? 'Working…' : `Yes, ${label.charAt(0).toLowerCase()}${label.slice(1)}`}
          </button>
          <button style={{ ...klein, color: TOW.muted }} onClick={() => setBevestig(null)}>Cancel</button>
        </div>
      ) : (
        <button style={{ ...klein, opacity: druk ? 0.6 : 1 }} disabled={druk} onClick={() => setBevestig(soort)}>{label}</button>
      )}
      <p style={uitleg}>{tekst}</p>
    </div>
  );

  return (
    <>
      <div style={{ ...eb, fontSize: 8.5, color: statusColor, marginBottom: 10 }} title={statusTitel}>
        {statusText} · {sync.listCount} list{sync.listCount === 1 ? '' : 's'}
      </div>
      {sync.error && <div style={{ ...body, color: TOW.blood, marginBottom: 10 }}>{sync.error}</div>}
      <div style={{ ...body, fontSize: 12.5, color: TOW.muted, marginBottom: 10 }}>
        Lists merge automatically between your devices: edits, new lists and deletions on either device
        are combined, and if the same list was changed on both, the newest edit wins.
      </div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button style={{ ...goldBtn, opacity: druk ? 0.6 : 1 }} disabled={druk} onClick={() => doe(() => sync.pushNow())}>
          {druk ? 'Syncing…' : 'Sync now'}
        </button>
        {onStop && <button style={{ ...ghostBtn, color: TOW.muted, borderColor: TOW.line }} onClick={onStop}>Stop syncing</button>}
      </div>

      {/* Noodgrepen: zelden nodig sinds het samenvoegen, dus klein en onder elkaar, elk met wat het doet. */}
      <div style={{ marginTop: 14, borderTop: `1px solid ${TOW.line}`, paddingTop: 8 }}>
        <div style={{ ...eb, fontSize: 8, color: TOW.muted }}>Rarely needed</div>
        {hard('hier', 'Replace cloud with this device',
          'Your other devices get exactly the lists on this one; anything only in the cloud is removed.',
          () => sync.overwriteCloud())}
        {hard('cloud', 'Replace this device with the cloud',
          'This device gets exactly the cloud’s lists; anything only on this device is removed.',
          () => sync.pullNow())}
      </div>
    </>
  );
}

// Sync your saved army lists + groups across devices with a self-chosen password (no login). The
// password is hashed into the actual sync key (see deriveKey); same password → same syncs.
function ListSyncSection({
  card, title, body, goldBtn, ghostBtn,
}: {
  card: React.CSSProperties; title: React.CSSProperties; body: React.CSSProperties;
  goldBtn: React.CSSProperties; ghostBtn: React.CSSProperties;
}) {
  const sync = useListSync();
  const { user } = useAuth();
  const [pass, setPass] = usePersistentState<string | null>('tow:syncPass', null);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [localErr, setLocalErr] = useState<string | null>(null);
  const [reveal, setReveal] = useState(false);
  // Both this device and the password already hold lists → ask which wins.
  const [choice, setChoice] = useState<{ key: string; password: string; cloud: CloudLists } | null>(null);

  const inputStyle: React.CSSProperties = {
    width: '100%', borderRadius: 10, border: `1px solid ${TOW.lineStrong}`, background: TOW.cardLt,
    color: TOW.ink, padding: '10px 12px', fontFamily: towFont.serif, fontSize: 15, boxSizing: 'border-box',
  };

  const finish = (password: string) => { setPass(password); setInput(''); setLocalErr(null); setChoice(null); setReveal(false); };

  const connect = async () => {
    const password = input.trim();
    if (password.length < 4) { setLocalErr('Use at least 4 characters.'); return; }
    setBusy(true); setLocalErr(null);
    try {
      const key = await deriveKey(password);
      const cloud = await sync.peek(key);
      const cloudHas = !!cloud && Array.isArray(cloud.lists) && cloud.lists.length > 0;
      if (cloudHas && sync.listCount > 0) {
        setChoice({ key, password, cloud: cloud! });   // both sides have lists — let the user pick
      } else if (cloudHas) {
        sync.adoptCloud(key, cloud!); finish(password); // this device empty → take the saved lists
      } else {
        await sync.pushMine(key); finish(password);     // nothing saved yet → seed from here
      }
    } catch (e) {
      setLocalErr(e instanceof Error ? e.message : 'Could not connect — check your password and connection.');
    } finally {
      setBusy(false);
    }
  };

  const stop = () => { sync.disconnect(); setPass(null); setReveal(false); };

  return (
    <div style={card}>
      <div style={title}>Sync army lists</div>

      {sync.viaAccount ? (
        // ── Automatic, on the signed-in account ──
        // No password to show or manage: the key is derived from the account, so every device you sign
        // in on lands on the same lists. This is also what makes a campaign list visible to Isle of
        // Celedon, which reads it from the cloud copy.
        <>
          <div style={{ ...body, marginBottom: 10 }}>
            Your lists &amp; groups sync automatically to your account — sign in on another device and they’re
            there. This is also how the campaign reads your army list.
          </div>
          <SyncBediening body={body} goldBtn={goldBtn} ghostBtn={ghostBtn} />
          <EerdereVersies body={body} ghostBtn={ghostBtn} />
        </>
      ) : sync.key ? (
        // ── Connected with a self-chosen password (the no-login route) ──
        <>
          <div style={{ ...body, marginBottom: 10 }}>
            Your saved lists &amp; groups sync to every device that uses this password. Enter the same password on your other device.
          </div>
          {/* Ingelogd, maar dit apparaat hangt aan een eigen wachtwoord-sleutel. Inloggen stapt daar
              bewust NIET overheen (anders raak je je wachtwoord-lijsten kwijt), maar dat betekende ook
              dat je account-lijsten hier nooit binnenkwamen en uit-en-weer-inloggen niets deed — zonder
              dat iets dat vertelde (Joost 02-08). Nu staat het er, met de overstap ernaast. */}
          {user && sync.useAccountKey && (
            <div style={{ border: `1px solid ${TOW.gold}`, borderRadius: 10, padding: '10px 12px', marginBottom: 10, background: 'rgba(184,134,47,0.08)' }}>
              <div style={{ ...body, marginBottom: 8 }}>
                You’re signed in as <b>{user.email}</b>, but this device syncs on its own password — so the
                lists on your account are <b>not</b> the ones you see here. Signing out and back in will not
                change that.
              </div>
              <button style={{ ...ghostBtn, borderColor: TOW.gold, color: TOW.ink }} onClick={() => sync.useAccountKey?.()}>
                Use my account’s lists instead
              </button>
            </div>
          )}
          {pass ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
              <code style={{ flex: 1, minWidth: 0, fontFamily: towFont.display, fontWeight: 700, fontSize: 15, color: TOW.ink, background: TOW.cardLt, border: `1px solid ${TOW.lineStrong}`, borderRadius: 10, padding: '10px 12px', overflow: 'hidden', textOverflow: 'ellipsis' }}>{reveal ? pass : '•'.repeat(Math.min(12, Math.max(4, pass.length)))}</code>
              <button style={{ ...ghostBtn, padding: '10px 12px' }} onClick={() => setReveal((r) => !r)}>{reveal ? 'Hide' : 'Show'}</button>
            </div>
          ) : (
            <div style={{ ...body, fontStyle: 'italic', marginBottom: 6 }}>Connected with an older sync key. Stop and reconnect with a password to switch.</div>
          )}
          <SyncBediening body={body} goldBtn={goldBtn} ghostBtn={ghostBtn} onStop={stop} />
          <EerdereVersies body={body} ghostBtn={ghostBtn} />
        </>
      ) : choice ? (
        // ── Conflict on connect: both this device and the password already have lists ──
        <>
          <div style={{ ...body, marginBottom: 12 }}>
            That password already has <b>{choice.cloud.lists.length}</b> list{choice.cloud.lists.length === 1 ? '' : 's'} saved, and this device has <b>{sync.listCount}</b>. Which should win?
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <button style={goldBtn} onClick={() => { sync.adoptCloud(choice.key, choice.cloud); finish(choice.password); }}>
              Use the saved lists (replace this device)
            </button>
            <button style={ghostBtn} onClick={async () => { setBusy(true); try { await sync.pushMine(choice.key); finish(choice.password); } catch (e) { setLocalErr(e instanceof Error ? e.message : 'Failed'); } finally { setBusy(false); } }}>
              Keep this device’s lists (overwrite the saved ones)
            </button>
            <button style={{ ...ghostBtn, color: TOW.muted, borderColor: TOW.line }} onClick={() => setChoice(null)}>Cancel</button>
          </div>
        </>
      ) : (
        // ── Not set up ──
        <>
          <div style={{ ...body, marginBottom: 12 }}>
            Keep your army lists &amp; groups in sync between your phone and computer — no account needed. Pick a password, then enter the same one on your other device.
          </div>
          <input type="password" value={input} onChange={(e) => setInput(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && connect()} placeholder="Choose a sync password" style={{ ...inputStyle, marginBottom: 8 }} />
          <button style={{ ...goldBtn, width: '100%', opacity: input.trim().length < 4 || busy ? 0.5 : 1 }} disabled={input.trim().length < 4 || busy} onClick={connect}>{busy ? 'Connecting…' : 'Sync with this password'}</button>
          {localErr && <div style={{ ...body, color: TOW.blood, marginTop: 8 }}>{localErr}</div>}
          <div style={{ fontFamily: towFont.serif, fontSize: 12, color: TOW.muted, marginTop: 10, lineHeight: 1.45 }}>
            Anyone who knows this password can see and change your lists, so pick something only you would use. It’s the only secret — there’s no account to recover it.
          </div>
        </>
      )}
    </div>
  );
}

// Optional Supabase Auth (email + password) — sign in with the SAME account as the campaign, the
// basis for the account-based coupling. Login is never required: the army builder is local, so this
// section only ever unlocks the future campaign link, it doesn't gate anything here.
function AccountSection({
  card, title, body, goldBtn, ghostBtn,
}: {
  card: React.CSSProperties; title: React.CSSProperties; body: React.CSSProperties;
  goldBtn: React.CSSProperties; ghostBtn: React.CSSProperties;
}) {
  const { user, loading } = useAuth();
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const inputStyle: React.CSSProperties = {
    width: '100%', borderRadius: 10, border: `1px solid ${TOW.lineStrong}`, background: TOW.cardLt,
    color: TOW.ink, padding: '10px 12px', fontFamily: towFont.serif, fontSize: 15, boxSizing: 'border-box',
  };

  const canSubmit = !!email.trim() && password.length > 0 && !busy;

  const submit = async () => {
    if (!canSubmit) return;
    const mail = email.trim();
    if (mode === 'signup' && password.length < 6) { setError('Password too short — use at least 6 characters.'); return; }
    setBusy(true); setError(null); setNotice(null);
    try {
      if (mode === 'signup') {
        const { error: err, needsConfirmation } = await authSignUp(mail, password);
        if (err) { setError(err); }
        else if (needsConfirmation) {
          setNotice('Account created. Check your email to confirm, then sign in.');
          setPassword(''); setMode('signin');
        }
        // else: confirmation off → onAuthStateChange flips this section to the signed-in view.
      } else {
        const { error: err } = await authSignIn(mail, password);
        if (err) setError(err);
        // success → onAuthStateChange updates the view; clear the password either way.
        else setPassword('');
      }
    } catch {
      setError('Something went wrong — please try again.');
    } finally {
      setBusy(false);
    }
  };

  const signOut = async () => {
    setBusy(true); setError(null); setNotice(null);
    try {
      const { error: err } = await authSignOut();
      if (err) setError(err);
    } finally {
      setBusy(false);
    }
  };

  const switchMode = (m: 'signin' | 'signup') => { setMode(m); setError(null); setNotice(null); };

  return (
    <div style={card}>
      <div style={title}>Account</div>

      {user ? (
        // ── Signed in ──
        <>
          <div style={{ ...eb, fontSize: 8.5, color: TOW.goldDeep, marginBottom: 6 }}>Signed in as</div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
            <span style={{ width: 11, height: 11, borderRadius: 99, background: TOW.goldDeep, border: `1px solid ${TOW.line}`, flexShrink: 0 }} />
            <span style={{ ...body, color: TOW.ink, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis' }}>{user.email}</span>
          </div>
          <div style={{ ...body, marginBottom: 12 }}>
            This is the account the companion links to your campaign profile. Signing out only affects the account — your saved army lists stay on this device.
          </div>
          <button style={{ ...ghostBtn, color: TOW.muted, borderColor: TOW.line, opacity: busy ? 0.6 : 1 }} disabled={busy} onClick={signOut}>
            {busy ? 'Signing out…' : 'Sign out'}
          </button>
          {error && <div style={{ ...body, color: TOW.blood, marginTop: 10 }}>{error}</div>}
        </>
      ) : (
        // ── Signed out ──
        <>
          <div style={{ ...body, marginBottom: 12 }}>
            Sign in with the same account as your Isle of Celedon campaign. Optional — the army builder works without an account; this just links the companion to your player profile.
          </div>

          {/* Sign in / Register toggle — mirrors the Appearance toggle. */}
          <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
            {(['signin', 'signup'] as const).map((m) => {
              const on = mode === m;
              return (
                <button key={m} onClick={() => switchMode(m)} aria-pressed={on}
                  style={{ flex: 1, padding: '10px 14px', borderRadius: 11, cursor: 'pointer', border: `1px solid ${on ? TOW.goldDeep : TOW.lineStrong}`, background: on ? 'rgba(138,108,48,0.14)' : 'transparent', color: on ? TOW.goldDeep : TOW.parchDim, fontFamily: towFont.display, fontWeight: 600, fontSize: 14 }}>
                  {m === 'signin' ? 'Sign in' : 'Register'}
                </button>
              );
            })}
          </div>

          <input
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && submit()}
            placeholder="Email"
            style={{ ...inputStyle, marginBottom: 8 }}
          />
          <input
            type="password"
            autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && submit()}
            placeholder="Password"
            style={{ ...inputStyle, marginBottom: 8 }}
          />
          <button style={{ ...goldBtn, width: '100%', opacity: canSubmit ? 1 : 0.5 }} disabled={!canSubmit} onClick={submit}>
            {busy ? (mode === 'signup' ? 'Creating…' : 'Signing in…') : loading ? 'Please wait…' : (mode === 'signup' ? 'Create account' : 'Sign in')}
          </button>

          {/* Wachtwoord vergeten — alleen bij Sign in; bij Register slaat het nergens op. Zelfde
              gedrag als in de campagne-login-popup, inclusief het neutrale antwoord: of een account
              bestaat is niets wat een inlogformulier hoort te verklappen. */}
          {mode === 'signin' && (
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                const adres = email.trim();
                if (!adres) { setNotice(null); setError('Fill in your email above first.'); return; }
                setBusy(true); setError(null); setNotice(null);
                const { error: fout } = await authResetPassword(adres);
                setBusy(false);
                if (fout) setError(fout);
                else setNotice(`If ${adres} has an account, a reset link is on its way. Open it on this device and you can set a new password here.`);
              }}
              style={{
                display: 'block', margin: '10px auto 0', border: 'none', background: 'none',
                padding: 4, cursor: busy ? 'default' : 'pointer', opacity: busy ? 0.5 : 1,
                fontFamily: towFont.serif, fontSize: 13, color: TOW.goldDeep,
                textDecoration: 'underline', textUnderlineOffset: 3,
              }}
            >
              Forgot your password?
            </button>
          )}

          {error && <div style={{ ...body, color: TOW.blood, marginTop: 10 }}>{error}</div>}
          {notice && <div style={{ ...body, color: TOW.goldDeep, marginTop: 10 }}>{notice}</div>}
        </>
      )}
    </div>
  );
}

// Your campaign(s) on Isle of Celedon. Nothing to link by hand any more: signing in with the same
// account as the campaign site IS the coupling (see lib/campaign.ts). One account can hold more than
// one campaign — your own preparation for the real campaign, plus a slot in the grensmaster's
// playtest game — so this section can offer a choice. With one campaign there is nothing to choose
// and no picker appears.
function CampaignSection({
  card, title, body, goldBtn, ghostBtn,
}: {
  card: React.CSSProperties; title: React.CSSProperties; body: React.CSSProperties;
  goldBtn: React.CSSProperties; ghostBtn: React.CSSProperties;
}) {
  const { user } = useAuth();
  const { campagnes, actief: ctx, laden, fout } = useCampagnes();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [listsRaw, setListsRaw] = usePersistentState<unknown[]>('tow:lists', []);
  // Hernoem-editor: welke register-unit staat open (naam-slug) + het concept.
  const [hernoemId, setHernoemId] = useState<string | null>(null);
  const [hernoemNaam, setHernoemNaam] = useState('');

  const messageFor = (e: unknown): string => {
    if (e instanceof Error && e.message) return e.message;
    return 'Could not reach the campaign — check your connection.';
  };

  const refresh = async () => {
    if (busy) return;
    setBusy(true); setError(null);
    await verversCampagnes();
    setBusy(false);
  };

  // Hernoem een veteraan: de server hernoemt de register-rij én de cloud-lijsten (XP/abilities/
  // scars reizen mee); daarna trekken we de lokale lijsten gelijk en verversen we de context.
  // Vereist de koppelcode van een game-slot — een voorbereiding heeft nog geen regimenten.
  const hernoem = async (unitId: string) => {
    const naam = hernoemNaam.trim();
    const code = ctx?.koppelcode;
    if (!code || !naam || busy) return;
    setBusy(true); setError(null);
    try {
      const res = await hernoemRegiment(code, unitId, naam);
      setListsRaw((ls) => (Array.isArray(ls) ? ls : []).map((raw) => {
        const l = raw as { id?: string; campaign?: boolean; campaignKey?: string; campaignSpeler?: string; entries?: { uid?: string; customName?: string; unitId?: string }[] };
        // 04-10-2026: alleen DE campagnelijst (de server-wijzer), zoals de server hem ook hernoemt.
        if (!l || typeof l !== 'object' || !isCampagneLijst(l, ctx) || !Array.isArray(l.entries)) return raw;
        // Dezelfde sleutel als de campagne (campaignUnitId: uid, anders de oude naam-slug). Matchen op
        // de naam-slug vond nooit iets meer sinds de entries een uid dragen.
        const sleutel = res.unitId || unitId;
        return { ...l, entries: l.entries.map((e) => (e && campaignUnitId(e) === sleutel ? { ...e, customName: res.naam } : e)) };
      }));
      setHernoemId(null); setHernoemNaam('');
      await verversCampagnes();
    } catch (e) {
      setError(e instanceof Error && e.message === 'NAAM_BESTAAT_AL'
        ? 'That name is already taken by another regiment.'
        : messageFor(e));
    } finally {
      setBusy(false);
    }
  };

  // DE campagnelijst uit tow:lists (04-10-2026): de lijst waar de server-wijzer naar wijst. Er is er
  // hooguit één; was: alles met de markering van deze speler, gesorteerd op fase.
  type CampLijst = { id?: string; name?: string; points?: number; entries?: unknown[]; campaign?: boolean; campaignKey?: string; campaignSpeler?: string };
  const campaignLists = (Array.isArray(listsRaw) ? (listsRaw as CampLijst[]) : [])
    .filter((l) => l && l.id && isCampagneLijst(l, ctx));

  return (
    <div style={card}>
      <div style={title}>Campaign</div>

      {!user ? (
        <div style={body}>
          Sign in above with your <b style={{ color: TOW.ink }}>Isle of Celedon</b> account and your campaign appears
          here by itself — same email and password as the campaign site. There is no code to enter any more.
        </div>
      ) : laden && !ctx ? (
        <div style={body}>Looking for your campaign…</div>
      ) : !ctx ? (
        <>
          <div style={{ ...body, marginBottom: 10 }}>
            This account isn’t part of a campaign yet. Sign up on the campaign site and confirm your faction there —
            after that it shows up here on its own.
          </div>
          {fout && <div style={{ ...body, color: TOW.blood, marginBottom: 10 }}>{fout}</div>}
          <button style={{ ...ghostBtn, opacity: busy ? 0.6 : 1 }} disabled={busy} onClick={refresh}>
            {busy ? 'Checking…' : 'Check again'}
          </button>
        </>
      ) : (
        <>
          {/* Meer dan één campagne ⇒ kiezen. Anders is er niets te kiezen en tonen we geen kiezer. */}
          {campagnes.length > 1 && (
            <>
              <div style={{ ...eb, fontSize: 8.5, color: TOW.goldDeep, marginBottom: 6 }}>Which campaign</div>
              <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
                {campagnes.map((c) => {
                  const on = c.key === ctx.key;
                  return (
                    <button key={c.key} onClick={() => kiesCampagne(c.key)} aria-pressed={on}
                      style={{ flex: 1, padding: '10px 12px', borderRadius: 11, cursor: on ? 'default' : 'pointer', border: `1px solid ${on ? TOW.goldDeep : TOW.lineStrong}`, background: on ? 'rgba(138,108,48,0.14)' : 'transparent', color: on ? TOW.goldDeep : TOW.parchDim, fontFamily: towFont.display, fontWeight: 600, fontSize: 13.5 }}>
                      {c.label}
                    </button>
                  );
                })}
              </div>
            </>
          )}

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
            {ctx.speler.kleur && <span style={{ width: 11, height: 11, borderRadius: 99, background: ctx.speler.kleur, border: `1px solid ${TOW.line}`, flexShrink: 0 }} />}
            <span style={{ ...body, color: TOW.ink }}>{ctx.speler.naam} · {ctx.speler.factie || 'no faction yet'}</span>
          </div>
          <div style={{ ...eb, fontSize: 8.5, color: TOW.goldDeep, marginBottom: 4 }}>
            {ctx.label} · Act {ctx.fase} · {ctx.puntenCap} pts
          </div>
          <div style={{ ...body, fontSize: 12.5, color: TOW.muted, marginBottom: 12 }}>
            {ctx.gelockt
              ? `Your Act ${ctx.fase} list is locked — you can look at it, but not change it until Act ${ctx.fase + 1} opens.`
              : 'Linked through your account. Your army lists reach the campaign on their own.'}
          </div>

          {/* Regiment-register: je opgeslagen (named) units in de campagne, mét hun staat van
              dienst. Namen geef je in de army builder — tik een unit in een campagne-lijst aan. */}
          {ctx.units.length > 0 && (
            <div style={{ marginBottom: 12 }}>
              <div style={{ ...eb, fontSize: 8.5, color: TOW.goldDeep, marginBottom: 6 }}>Your regiments</div>
              {ctx.units.map((u) => {
                // De campagne-sleutel van het regiment (04-10-2026). Tot nu toe ging hier de naam-slug
                // heen, en die bestond in het register niet: hernoemen faalde altijd (NIET_GEVONDEN).
                // Een oudere server stuurt unitId nog niet; dan de slug, die de server als terugval kent.
                const rowId = u.unitId ?? regimentSlug(u.naam);
                const open = hernoemId === rowId;
                return (
                  <div key={rowId} style={{ marginBottom: open ? 8 : 4, opacity: u.status === 'actief' ? 1 : 0.55 }}>
                    <div style={{ display: 'flex', alignItems: 'baseline', gap: 7 }}>
                      <span style={{ flex: 1, minWidth: 0, fontFamily: towFont.serif, fontSize: 12.5, color: TOW.ink }}>{u.naam}</span>
                      <span style={{ ...eb, fontSize: 7.5, color: TOW.muted, flexShrink: 0 }}>
                        {u.xp} XP{u.abilities ? ` · ${u.abilities} abl` : ''}{u.littekens ? ` · ${u.littekens} scar${u.littekens === 1 ? '' : 's'}` : ''}{u.status !== 'actief' ? ' · reserve' : ''}
                      </span>
                      {ctx.koppelcode && (
                        <button
                          onClick={() => { setHernoemId(open ? null : rowId); setHernoemNaam(u.naam); }}
                          style={{ flexShrink: 0, border: `1px solid ${TOW.line}`, background: 'transparent', borderRadius: 7, cursor: 'pointer', color: TOW.goldDeep, padding: '2px 8px', ...eb, fontSize: 7 }}
                        >
                          {open ? 'Cancel' : 'Rename'}
                        </button>
                      )}
                    </div>
                    {open && (
                      <div className="m-rise" style={{ display: 'flex', gap: 6, marginTop: 5 }}>
                        <input
                          value={hernoemNaam}
                          onChange={(e) => setHernoemNaam(e.target.value)}
                          onKeyDown={(e) => { if (e.key === 'Enter') void hernoem(rowId); }}
                          maxLength={40}
                          autoFocus
                          style={{ flex: 1, minWidth: 0, borderRadius: 8, border: `1px solid ${TOW.lineStrong}`, background: TOW.cardLt, color: TOW.ink, padding: '7px 10px', fontFamily: towFont.serif, fontSize: 13, boxSizing: 'border-box', outline: 'none' }}
                        />
                        <button
                          disabled={busy || !hernoemNaam.trim()}
                          onClick={() => void hernoem(rowId)}
                          style={{ ...goldBtn, flexShrink: 0, padding: '7px 14px', fontSize: 12, opacity: busy || !hernoemNaam.trim() ? 0.6 : 1 }}
                        >
                          Save
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
              <div style={{ fontFamily: towFont.serif, fontStyle: 'italic', fontSize: 11, color: TOW.faint, marginTop: 6 }}>
                Name units in the army builder: open a campaign list, tap a unit, then tap “Name” next to the close button. Rename here keeps a regiment’s XP — the new name follows it everywhere, including your lists.
              </div>
            </div>
          )}

          {/* Your campaign lists — tik = openen in de Army-builder. */}
          <div style={{ marginBottom: 12 }}>
            <div style={{ ...eb, fontSize: 8.5, color: TOW.goldDeep, marginBottom: 6 }}>Your campaign lists</div>
            {campaignLists.length > 0 ? (
              <>
                {campaignLists.map((l) => (
                  <button key={l.id} onClick={() => { if (!l.id) return; setPersisted('tow:builder-active', l.id); setPersisted('tow:tab', 'army'); }}
                    style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 8, textAlign: 'left', padding: '9px 11px', borderRadius: 9, cursor: 'pointer', border: `1px solid ${TOW.line}`, background: TOW.cardLt, marginBottom: 5 }}>
                    <span style={{ flex: 1, minWidth: 0, fontFamily: towFont.display, fontWeight: 600, fontSize: 13.5, color: TOW.ink, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{l.name || 'Untitled list'}</span>
                    <span style={{ ...eb, fontSize: 7.5, color: TOW.muted, flexShrink: 0 }}>
                      {l.points ?? 0} pts · {Array.isArray(l.entries) ? l.entries.length : 0}u
                    </span>
                    <span aria-hidden style={{ color: TOW.goldDeep, fontSize: 15, flexShrink: 0 }}>›</span>
                  </button>
                ))}
                <div style={{ fontFamily: towFont.serif, fontStyle: 'italic', fontSize: 11, color: TOW.faint, marginTop: 2 }}>
                  Tap a list to open it in the Army builder.
                </div>
              </>
            ) : (
              <div style={{ fontFamily: towFont.serif, fontStyle: 'italic', fontSize: 11.5, color: TOW.muted }}>
                No campaign list on this device yet. Open the <b>Army</b> tab: the campaign panel at the top sets it up for
                you, with the right points cap and faction already set.
              </div>
            )}
          </div>

          {error && <div style={{ ...body, color: TOW.blood, marginBottom: 10 }}>{error}</div>}
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button style={{ ...ghostBtn, opacity: busy ? 0.6 : 1 }} disabled={busy} onClick={refresh}>{busy ? 'Refreshing…' : 'Refresh'}</button>
            <button style={{ ...ghostBtn, color: TOW.muted, borderColor: TOW.line }}
              onClick={() => { setPersisted('tow:celedon-tour', 'pending'); setPersisted('tow:tab', 'army'); }}>
              Show me around
            </button>
          </div>
        </>
      )}
    </div>
  );
}

interface FeedbackItem {
  id: string;
  message: string;
  contact: string | null;
  app_version: string | null;
  created_at: string;
}

// Feedback inbox: anyone can leave a bug/idea; the messages are not publicly readable.
// The owner can reveal them with a password (checked server-side via an RPC).
function FeedbackSection({
  card,
  title,
  body,
  goldBtn,
  ghostBtn,
}: {
  card: React.CSSProperties;
  title: React.CSSProperties;
  body: React.CSSProperties;
  goldBtn: React.CSSProperties;
  ghostBtn: React.CSSProperties;
}) {
  const [message, setMessage] = useState('');
  const [contact, setContact] = useState('');
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Owner viewer
  const [showGate, setShowGate] = useState(false);
  const [pw, setPw] = useState('');
  const [loading, setLoading] = useState(false);
  const [items, setItems] = useState<FeedbackItem[] | null>(null);
  const [viewError, setViewError] = useState<string | null>(null);

  const input: React.CSSProperties = {
    width: '100%',
    borderRadius: 10,
    border: `1px solid ${TOW.lineStrong}`,
    background: TOW.cardLt,
    color: TOW.ink,
    padding: '10px 12px',
    fontFamily: towFont.serif,
    fontSize: 14,
    boxSizing: 'border-box',
  };

  const send = async () => {
    if (!message.trim()) return;
    setSending(true);
    setError(null);
    const { error: err } = await supabase
      .from(TOW_FEEDBACK)
      .insert({ message: message.trim(), contact: contact.trim() || null, app_version: BUILD_LABEL });
    setSending(false);
    if (err) setError(err.message);
    else {
      setSent(true);
      setMessage('');
      setContact('');
    }
  };

  const unlock = async () => {
    setLoading(true);
    setViewError(null);
    const { data, error: err } = await supabase.rpc('get_tow_feedback', { pw });
    setLoading(false);
    if (err) {
      setViewError(err.message);
      return;
    }
    const res = data as { authorized: boolean; items: FeedbackItem[] } | null;
    if (res && res.authorized) setItems(res.items || []);
    else setViewError('Incorrect password.');
  };

  return (
    <div style={card}>
      <div style={title}>Feedback</div>
      {sent ? (
        <>
          <div style={{ ...body, color: TOW.goldDeep, marginBottom: 10 }}>✓ Thanks! Your feedback was sent.</div>
          <button style={ghostBtn} onClick={() => setSent(false)}>Send more</button>
        </>
      ) : (
        <>
          <div style={{ ...body, marginBottom: 10 }}>
            Found a bug or have an idea? Let me know — it goes straight to the developer.
          </div>
          <textarea
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="Your bug report, idea or comment…"
            rows={4}
            style={{ ...input, resize: 'vertical', marginBottom: 8 }}
          />
          <input
            value={contact}
            onChange={(e) => setContact(e.target.value)}
            placeholder="Name or email (optional)"
            style={{ ...input, marginBottom: 10 }}
          />
          <button style={{ ...goldBtn, opacity: !message.trim() || sending ? 0.5 : 1 }} onClick={send} disabled={!message.trim() || sending}>
            {sending ? 'Sending…' : 'Send feedback'}
          </button>
          {error && <div style={{ ...body, color: TOW.blood, marginTop: 10 }}>{error}</div>}
        </>
      )}

      {/* Owner-only viewer */}
      <div style={{ marginTop: 16, paddingTop: 12, borderTop: `1px solid ${TOW.line}` }}>
        {!showGate && items === null ? (
          <button
            onClick={() => setShowGate(true)}
            style={{ background: 'none', border: 'none', cursor: 'pointer', fontFamily: towFont.serif, fontSize: 12.5, color: TOW.muted, textDecoration: 'underline', padding: 0 }}
          >
            Show feedback (owner)
          </button>
        ) : items === null ? (
          <div className="m-rise" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ ...eb, fontSize: 8.5, color: TOW.muted }}>Owner password</div>
            <input
              type="password"
              value={pw}
              onChange={(e) => setPw(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && unlock()}
              placeholder="Password"
              style={input}
            />
            <div style={{ display: 'flex', gap: 8 }}>
              <button style={{ ...goldBtn, flex: 1, opacity: loading ? 0.5 : 1 }} onClick={unlock} disabled={loading}>
                {loading ? 'Unlocking…' : 'Show feedback'}
              </button>
              <button style={ghostBtn} onClick={() => { setShowGate(false); setPw(''); setViewError(null); }}>Cancel</button>
            </div>
            {viewError && <div style={{ ...body, color: TOW.blood }}>{viewError}</div>}
          </div>
        ) : (
          <div className="m-rise">
            <div style={{ display: 'flex', alignItems: 'center', marginBottom: 8 }}>
              <span style={{ ...eb, fontSize: 8.5, color: TOW.goldDeep }}>Feedback · {items!.length}</span>
              <button
                onClick={() => { setItems(null); setShowGate(false); setPw(''); }}
                style={{ marginLeft: 'auto', background: 'none', border: 'none', cursor: 'pointer', fontFamily: towFont.serif, fontSize: 12.5, color: TOW.muted, textDecoration: 'underline' }}
              >
                Hide
              </button>
            </div>
            {items!.length === 0 ? (
              <div style={{ ...body, fontStyle: 'italic' }}>No feedback yet.</div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {items!.map((f) => (
                  <div key={f.id} style={{ border: `1px solid ${TOW.line}`, borderRadius: 10, background: TOW.cardLt, padding: '10px 12px' }}>
                    <div style={{ fontFamily: towFont.serif, fontSize: 13.5, color: TOW.ink, whiteSpace: 'pre-wrap', lineHeight: 1.4 }}>{f.message}</div>
                    <div style={{ fontFamily: towFont.serif, fontSize: 11.5, color: TOW.muted, marginTop: 6 }}>
                      {new Date(f.created_at).toLocaleString()}
                      {f.contact ? ` · ${f.contact}` : ''}
                      {f.app_version ? ` · v${f.app_version}` : ''}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

// ── Test accounts (advanced) ─────────────────────────────────────────────────────────────────────
// Joost speelt de campagne met zichzelf als meerdere spelers: een paar echte wegwerp-accounts
// (gmail-plus-aliassen) waartussen hij wisselt om per speler een lijst te bouwen en battles te
// spelen. Wisselen = écht uit- en inloggen (zie lib/testAccounts.ts), daarna herlaadt de app.
//
// Bewust ingeklapt en helemaal onderaan: een gewone speler heeft hier niets te zoeken, maar er valt
// ook niets te beveiligen — het zijn je eigen wachtwoorden, die je zelf invoert. Wel eerlijk zeggen
// dat ze leesbaar op dit apparaat staan.
const AMBER = '#c07a1e';

function TestAccountsSection({
  card, title, body, goldBtn, ghostBtn,
}: {
  card: React.CSSProperties; title: React.CSSProperties; body: React.CSSProperties;
  goldBtn: React.CSSProperties; ghostBtn: React.CSSProperties;
}) {
  const accounts = useTestAccounts();
  const { user } = useAuth();
  const [open, setOpen] = usePersistentState<boolean>('tow:testaccounts-open', false);
  const [toon, setToon] = useState<string | null>(null);      // e-mail waarvan het wachtwoord zichtbaar is
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [herladen, setHerladen] = useState(false);
  const [label, setLabel] = useState('');
  const [email, setEmail] = useState('');
  const [pass, setPass] = useState('');
  const [eigen, setEigen] = useState(false);

  const inputStyle: React.CSSProperties = {
    width: '100%', borderRadius: 10, border: `1px solid ${TOW.lineStrong}`, background: TOW.cardLt,
    color: TOW.ink, padding: '9px 11px', fontFamily: towFont.serif, fontSize: 14, boxSizing: 'border-box',
  };

  const mail = (user?.email || '').trim().toLowerCase();

  const voegToe = () => {
    const { error: err } = voegTestAccountToe({ label, email, password: pass, eigen });
    if (err) { setError(err); return; }
    setLabel(''); setEmail(''); setPass(''); setEigen(false); setError(null);
  };

  const seed = () => {
    for (const a of STANDAARD_TESTACCOUNTS) voegTestAccountToe(a);
    setError(null);
  };

  const wissel = async (a: TestAccount) => {
    if (busy) return;
    setBusy(a.email); setError(null); setHerladen(false);
    const { error: err, herladenNodig } = await wisselNaarTestAccount(a);
    if (err) { setError(err); setBusy(null); }        // bij succes herlaadt de pagina
    else if (herladenNodig) setHerladen(true);        // tenzij de browser dat negeerde
  };

  if (!open) {
    return (
      <div style={{ textAlign: 'center', padding: '4px 0 8px' }}>
        <button
          onClick={() => setOpen(true)}
          style={{ background: 'none', border: 'none', cursor: 'pointer', fontFamily: towFont.serif, fontSize: 12.5, color: TOW.muted, textDecoration: 'underline', padding: 0 }}
        >
          Test accounts (advanced)
        </button>
      </div>
    );
  }

  return (
    <div className="m-rise" style={card}>
      <div style={{ display: 'flex', alignItems: 'center', marginBottom: 6 }}>
        <div style={{ ...title, marginBottom: 0 }}>Test accounts</div>
        <button
          onClick={() => setOpen(false)}
          style={{ marginLeft: 'auto', background: 'none', border: 'none', cursor: 'pointer', fontFamily: towFont.serif, fontSize: 12.5, color: TOW.muted, textDecoration: 'underline' }}
        >
          Hide
        </button>
      </div>

      <div style={{ ...body, marginBottom: 10 }}>
        Play the campaign as several players from this device. Each entry is a real account: switching
        signs you out and back in with that password (about a second), then reloads the app so its army
        lists and campaign link come up clean.
      </div>

      <div style={{ border: `1px solid ${AMBER}`, background: 'rgba(192,122,30,0.10)', borderRadius: 10, padding: '9px 11px', marginBottom: 12 }}>
        <div style={{ fontFamily: towFont.serif, fontSize: 12.5, color: TOW.ink, lineHeight: 1.45 }}>
          These passwords are stored <b>readable</b> in this browser and are shown here on request. Only
          ever put throwaway test accounts in this list — never another player’s account.
        </div>
      </div>

      {accounts.length === 0 ? (
        <div style={{ ...body, fontStyle: 'italic', marginBottom: 12 }}>No test accounts yet.</div>
      ) : (
        <div style={{ marginBottom: 12 }}>
          {accounts.map((a) => {
            const on = a.email.trim().toLowerCase() === mail;
            const zichtbaar = toon === a.email;
            return (
              <div key={a.email} style={{ border: `1px solid ${on ? (a.eigen ? TOW.goldDeep : AMBER) : TOW.line}`, background: on ? 'rgba(192,122,30,0.08)' : TOW.cardLt, borderRadius: 10, padding: '9px 11px', marginBottom: 6 }}>
                <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
                  <span style={{ flex: 1, minWidth: 0, fontFamily: towFont.display, fontWeight: 600, fontSize: 14, color: TOW.ink, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {a.label}{a.eigen ? ' · own account' : ''}
                  </span>
                  {on && <span style={{ ...eb, fontSize: 7.5, color: a.eigen ? TOW.goldDeep : AMBER, flexShrink: 0 }}>Active</span>}
                </div>
                <div style={{ fontFamily: towFont.serif, fontSize: 12, color: TOW.muted, marginTop: 2, overflow: 'hidden', textOverflow: 'ellipsis' }}>{a.email}</div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 7 }}>
                  <code style={{ flex: 1, minWidth: 0, fontFamily: towFont.serif, fontSize: 12.5, color: zichtbaar ? TOW.ink : TOW.muted, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {zichtbaar ? a.password : '•'.repeat(Math.min(14, Math.max(6, a.password.length)))}
                  </code>
                  <button onClick={() => setToon(zichtbaar ? null : a.email)} style={{ ...ghostBtn, flexShrink: 0, padding: '5px 10px', fontSize: 12 }}>
                    {zichtbaar ? 'Hide' : 'Show'}
                  </button>
                </div>
                <div style={{ display: 'flex', gap: 6, marginTop: 8, flexWrap: 'wrap' }}>
                  <button
                    disabled={on || !!busy}
                    onClick={() => void wissel(a)}
                    style={{ ...goldBtn, padding: '7px 14px', fontSize: 12.5, opacity: on || busy ? 0.5 : 1, cursor: on || busy ? 'default' : 'pointer' }}
                  >
                    {busy === a.email ? 'Switching…' : on ? 'Signed in' : 'Switch'}
                  </button>
                  <button
                    disabled={!!busy}
                    onClick={() => { verwijderTestAccount(a.email); if (toon === a.email) setToon(null); }}
                    style={{ ...ghostBtn, padding: '7px 12px', fontSize: 12.5, color: TOW.muted, borderColor: TOW.line, opacity: busy ? 0.5 : 1 }}
                  >
                    Remove
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Toevoegen */}
      <div style={{ ...eb, fontSize: 8.5, color: TOW.goldDeep, marginBottom: 6 }}>Add an account</div>
      <input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Label (e.g. Player 2)" style={{ ...inputStyle, marginBottom: 6 }} />
      <input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email" autoComplete="off" style={{ ...inputStyle, marginBottom: 6 }} />
      <input value={pass} onChange={(e) => setPass(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && voegToe()} placeholder="Password" autoComplete="off" style={{ ...inputStyle, marginBottom: 6 }} />
      <label style={{ display: 'flex', alignItems: 'center', gap: 7, marginBottom: 9, cursor: 'pointer' }}>
        <input type="checkbox" checked={eigen} onChange={(e) => setEigen(e.target.checked)} />
        <span style={{ fontFamily: towFont.serif, fontSize: 12.5, color: TOW.parchDim }}>This is my own account (no “testing as” warning)</span>
      </label>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button style={{ ...goldBtn, padding: '9px 16px', fontSize: 13.5, opacity: email.trim() && pass ? 1 : 0.5 }} disabled={!email.trim() || !pass} onClick={voegToe}>
          Add account
        </button>
        <button style={{ ...ghostBtn, padding: '9px 14px', fontSize: 13 }} onClick={seed}>
          Add the three campaign test accounts
        </button>
      </div>
      {error && <div style={{ ...body, color: TOW.blood, marginTop: 10 }}>{error}</div>}
      {herladen && (
        <div style={{ marginTop: 10 }}>
          <div style={{ ...body, color: AMBER, marginBottom: 6 }}>
            Signed in — this browser didn’t reload by itself. One tap finishes the switch.
          </div>
          <button style={{ ...goldBtn, padding: '9px 16px', fontSize: 13.5 }} onClick={() => window.location.replace(window.location.href)}>
            Reload now
          </button>
        </div>
      )}
      <div style={{ fontFamily: towFont.serif, fontStyle: 'italic', fontSize: 11, color: TOW.faint, marginTop: 10, lineHeight: 1.45 }}>
        Switching puts this device on the new account’s own list sync. If you used a self-chosen sync
        password before, set it again under “Sync army lists” when you’re done testing.
      </div>
    </div>
  );
}
