import { route } from '$lib/server/http';
import { getSettings, updateSettings } from '$lib/server/settings';

export const GET = route(() => getSettings());

export const PUT = route(async ({ request }) => updateSettings(await request.json().catch(() => ({}))));
