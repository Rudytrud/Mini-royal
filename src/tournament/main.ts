import { isTournamentEnabled } from '../shared/features';
import {
  TOURNAMENT_SCORING_TIERS, normalizeDisplayName, normalizeXHandle, validateSolanaWallet,
  type PublicTournamentEntry, type TournamentApiResponse,
} from '../shared/tournament';

const byId = (id: string) => document.getElementById(id)!;
const root = document.documentElement;
const toggle = byId('theme-toggle');
function syncTheme() {
  const winter = root.dataset.theme === 'winter';
  toggle.setAttribute('aria-checked', String(winter));
  document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')!.content = winter ? '#101b27' : '#ffffff';
}
syncTheme();
toggle.onclick = () => {
  root.dataset.theme = root.dataset.theme === 'winter' ? 'classic' : 'winter';
  syncTheme();
  try { localStorage.setItem('overrun-theme', root.dataset.theme); } catch {}
};

const menu = byId('menu');
function setMenu(open: boolean) {
  byId('site-nav').classList.toggle('open', open);
  menu.setAttribute('aria-expanded', String(open));
  menu.setAttribute('aria-label', open ? 'Close navigation' : 'Open navigation');
}
menu.onclick = () => setMenu(menu.getAttribute('aria-expanded') !== 'true');
byId('site-nav').onclick = () => setMenu(false);
document.addEventListener('keydown', e => { if (e.key === 'Escape') setMenu(false); });

function ordinal(n: number) {
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 13) return n + 'th';
  return n + (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th');
}
const tiers = byId('tiers') as HTMLTableSectionElement;
for (const { from, to, points } of TOURNAMENT_SCORING_TIERS) {
  const row = tiers.insertRow();
  row.insertCell().textContent = from === to ? ordinal(from) : ordinal(from) + '–' + ordinal(to);
  row.insertCell().textContent = String(points);
}

const env = import.meta.env;
const base = env.VITE_TOURNAMENT_API_URL?.trim().replace(/\/+$/, '') ||
  (env.VITE_MP_URL ? new URL(env.VITE_MP_URL.replace(/^ws/, 'http')).origin
    : 'https://zerosum-mp.rudytrud-hive.workers.dev');
const api = base + '/api/tournament';
const enabled = isTournamentEnabled();
const key = 'overrun-tournament-registration-v1';
const form = byId('registration') as HTMLFormElement;
const fields = form.querySelector('fieldset')!;
const submit = form.querySelector('button')!;
let registeredId: string | null = null;
try { registeredId = localStorage.getItem(key); } catch {}
let open = false;
let saving = false;

function updateForm() {
  fields.disabled = submit.disabled = !open || saving;
  submit.textContent = saving ? 'Registering…' : open ? 'Register' : 'Registration Opening Soon';
  byId('locked').hidden = open;
  byId('status').textContent = open ? 'REGISTRATION OPEN — REGISTER BY MONDAY, DEC 21 (12/21)' : 'COMING SOON — REGISTRATION NOT OPEN YET';
}

function playerName(entry: PublicTournamentEntry) {
  return entry.displayName + (entry.xHandle ? ' @' + entry.xHandle : '');
}

function render(data: TournamentApiResponse) {
  open = enabled && data.registrationOpen === true;
  updateForm();
  const visible = enabled && (open || data.status === 'live' || data.status === 'completed');
  byId('count').textContent = visible ? data.totalRegistered + ' registered' : 'Registration opens soon';
  const player = enabled && data.entries.find(entry => entry.id === registeredId);
  form.hidden = !!player;
  byId('confirmation').hidden = !player;
  if (player) byId('player').textContent = playerName(player);

  const roster = visible && data.entries.length > 0;
  byId('roster').hidden = !roster;
  byId('empty').hidden = roster;
  byId('empty').textContent = open ? 'No players registered yet.' : 'Leaderboard will go live once registration opens.';
  const rows = byId('entries') as HTMLTableSectionElement;
  rows.replaceChildren();
  if (!roster) return;
  data.entries.forEach((entry, i) => {
    const row = rows.insertRow();
    if (entry.id === registeredId) row.className = 'mine';
    for (const value of [i + 1, playerName(entry), ...entry.games, entry.totalPoints]) {
      row.insertCell().textContent = String(value ?? '—');
    }
  });
}

let revision = 0;
async function refresh() {
  const current = ++revision;
  try {
    const response = await fetch(api, { cache: 'no-store' });
    if (!response.ok) throw new Error();
    const data: TournamentApiResponse = await response.json();
    if (current !== revision) return;
    render(data);
    byId('offline').hidden = true;
  } catch {
    if (current !== revision || !enabled) return;
    open = false;
    updateForm();
    byId('offline').hidden = false;
  }
}

form.onsubmit = async event => {
  event.preventDefault();
  if (!open || saving || form.hidden) return;
  const values = new FormData(form);
  byId('error').textContent = '';
  try {
    const displayName = normalizeDisplayName(String(values.get('displayName')));
    const xHandle = normalizeXHandle(String(values.get('xHandle')));
    const wallet = validateSolanaWallet(String(values.get('wallet')));
    saving = true;
    revision++;
    updateForm();
    const response = await fetch(api + '/register', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ displayName, xHandle, wallet }),
    });
    const result = await response.json();
    if (response.status === 403) open = false;
    if (!response.ok) throw new Error(result.error || 'Unable to register. Please try again.');
    registeredId = result.entry.id;
    try { localStorage.setItem(key, result.entry.id); } catch {}
    form.reset();
    form.hidden = true;
    byId('confirmation').hidden = false;
    byId('player').textContent = playerName(result.entry);
    byId('count').textContent = result.totalRegistered + ' registered';
    await refresh();
  } catch (e) {
    byId('error').textContent = e instanceof Error ? e.message : 'Unable to register. Please try again.';
  } finally {
    saving = false;
    updateForm();
  }
};

void refresh();
if (enabled) setInterval(() => {
  if (!document.hidden && !saving) void refresh();
}, 30000);
