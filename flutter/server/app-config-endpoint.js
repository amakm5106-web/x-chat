// X Chat Android (Flutter) remote-config endpoint.
//
// The app fetches GET /app/config on every launch. Add this route to the
// PhooSar Worker (phoosar-api/src/index.js) so announcements, feature
// flags, maintenance mode and update prompts reach installed apps
// without a reinstall. NOT deployed yet — paste into the Worker and
// deploy when ready; until then the app uses built-in defaults.
//
// Edit the values below (or read them from KV / env vars) to push changes:
// - announcement: shown as a banner on the Chat tab ('' = hidden)
// - maintenance: true blocks the app with maintenanceMessage
// - features.phoosar: false hides the ဖူးစာ feature behind a notice
// - latestVersion + apkUrl: prompts an update download
// - minVersion: older apps are forced to update
//
// In the Worker's fetch handler, before the auth-required section:
//
//   if (path === '/app/config' && method === 'GET') {
//     return json(req, APP_CONFIG);
//   }

export const APP_CONFIG = {
  announcement: '',
  maintenance: false,
  maintenanceMessage: '',
  features: { phoosar: true, news: true, chats: true, contacts: true },
  latestVersion: '1.1.0',
  minVersion: '1.0.0',
  apkUrl: '',
  updateNotes: 'News tab နဲ့ + menu (ချန်နယ်/အုပ်စု/အဆက်အသွယ် အသစ်) ပါလာပါပြီ။',
};
