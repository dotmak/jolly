import { route } from '$lib/server/core/http';
import { getSettings, updateSettings } from '$lib/server/core/settings';

export const GET = route(() => getSettings());

export const PUT = route(async ({ request }) => updateSettings(await request.json().catch(() => ({}))));
