interface ImportMetaEnv { readonly PROD: boolean; readonly BASE_URL: string; readonly VITE_BASE_PATH?: string; readonly VITE_USE_API?: 'true' | 'false'; readonly VITE_DATA_SOURCE?: 'api' | 'static'; readonly VITE_API_URL?: string; readonly VITE_PORTAL_URL?: string; }
interface ImportMeta { readonly env: ImportMetaEnv; }
