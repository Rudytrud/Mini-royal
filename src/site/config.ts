/**
 * Contract address shown on the home page.
 *
 * Set `VITE_CONTRACT_ADDRESS` in the environment before `vite build`
 * (Vercel project env, or a local `.env` file). Vite exposes that
 * variable to this module. Leave it empty to show "Coming soon" with
 * copy disabled. This is the only place the address is read.
 */
export const CONTRACT_ADDRESS = String(import.meta.env.VITE_CONTRACT_ADDRESS ?? '').trim();
