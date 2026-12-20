// Every message the site shows, worded exactly as in the build spec.
// Keep all user-facing status text here so it stays consistent.

export const MSG = {
  // Accounts
  loggedOutBanner: "You're not logged in. Your data is saved on this device only. Log in to keep it on every device.",
  loginEmailSent: 'Check your email for a login link.',
  loggedIn: (email) => `Logged in as ${email}.`,
  loggedOut: "You're logged out. Data on this device is still here.",
  dataMoved: 'Your saved data was added to your account.',
  deleteConfirm: "Delete your account and all your data? This can't be undone.",
  accountDeleted: 'Your account and data were deleted.',

  // Yahoo import
  importIntro: 'Paste the Yahoo league data from Claude in Chrome. You can paste it all at once or one section at a time.',
  sectionSaved: (section) => `Saved ${section}.`,
  importSuccess: ({ teams, players, weeks, ranked, unmatched }) =>
    `Imported: ${teams} teams, ${players} players, ${weeks} weeks, ${ranked} ranked players. ${unmatched} players need matching.`,
  invalidData: "This doesn't look like Yahoo league data. Check that the whole JSON was pasted.",
  missingSection: (section) => `Missing ${section}. The rest was imported. Paste ${section} to finish.`,
  resynced: (leagueName) => `Updated ${leagueName} from Yahoo.`,
  unmatchedPlayers: (n) => `${n} players couldn't be matched.`,
  unmatchedLink: 'Match them now',
  savedBeforeLogin: 'Imported on this device. Log in to save it to your account.',

  // My Teams and Home
  noLeagues: 'No leagues yet. Open your Yahoo league with Claude in Chrome and paste the sync message from the README.',
  lastSynced: (ago, source = 'Yahoo') => `Last synced from ${source}: ${ago} ago`,
  staleData: 'Your Yahoo data is over 7 days old. Sync again to update rosters and scores.',
  lineupWarning: (player, status) => `${player} is ${status} and in your starting lineup.`,
  lineupEmpty: (player, gain) => `Start ${player} in your empty slot: +${gain} projected points.`,
  lineupEmptyWarning: (n) => `You have ${n} empty starting ${n === 1 ? 'slot' : 'slots'}.`,
  lineupGood: 'Your lineup looks good.',
  optimizerSwap: (bench, starter, points) => `Swap ${bench} in for ${starter}: +${points} projected points.`,

  // Tools
  startSit: (player, reason) => `Start ${player}. ${reason}`,
  tradeFair: 'Fair trade.',
  tradeWin: (value) => `You win this trade by ${value}.`,
  tradeLose: (value) => `You lose this trade by ${value}.`,
  tradeBalance: (player) => `To make this fair, add ${player} or similar.`,
  noLeagueForTool: (format) => `Import a league to use your real scoring and roster settings. Using ${format} defaults for now.`,
  rankingsSaved: 'Rankings saved.',
  exportDone: (n) => `Exported ${n} players to CSV.`,
  oddsMissing: "Betting lines aren't available right now.",
  askAiNoKey: "Add your own Claude API key in Settings to use Ask AI. It's optional.",

  // Errors and empty states
  dataLoadFailed: "Couldn't load the latest player data. Showing the last saved version.",
  offline: "You're offline. Showing saved data.",
  noResults: (query) => `No players found for "${query}".`,
  generalError: 'Something went wrong. Try again.',
};
