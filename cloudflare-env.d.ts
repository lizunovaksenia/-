declare namespace Cloudflare {
  interface Env {
    DB?: D1Database;
    BUCKET?: R2Bucket;
    ADMIN_EMAIL?: string;
    ADMIN_SETUP_HASH?: string;
    ADMIN_SETUP_UNTIL?: string;
    TELEGRAM_SETTINGS_KEY?: string;
  }
}
