interface ImportMetaEnv {
  readonly VITE_TOURNAMENT_API_URL?: string;
  readonly VITE_MP_URL?: string;
  readonly VITE_CONTRACT_ADDRESS?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
