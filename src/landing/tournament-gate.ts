import { isTournamentEnabled } from '../shared/features';

if (isTournamentEnabled()) {
  document.querySelectorAll<HTMLElement>('[data-tournament-cta]').forEach(link => link.hidden = false);
}
