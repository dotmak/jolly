/**
 * Release names, in four steps:
 *   parse  – read a release name            (parseRelease, guessMediaType)
 *   rank   – pick the best torrent          (scoreTorrent, better, RES_RANK, bestResolution)
 *   plan   – decide what to download        (airingSeasons, episodeGroups, seriesPlans)
 *   labels – describe it for the UI         (seasonLabel, episodeRanges, seasonRanges, describePlan…)
 * Import from '$lib/release' – this file re-exports all of them.
 */
export * from './parse';
export * from './rank';
export * from './plan';
export * from './labels';
