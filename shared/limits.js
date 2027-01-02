// Site defaults. See "Room and request limits" in README.md for units.
// The screen is not a guest. All invitations share the same seats.
export const phoneLimit = 12
export const queueLimit = 100
export const onlineQueueLimit = 24

// Per connected phone. Each sliding window counts attempts.
export const addLimit = 8
export const editLimit = 16
export const actionWindowMs = 10000
export const danmakuChars = 30
export const danmakuCooldownMs = 3000
export const searchLimit = 30
export const searchWindowMs = 60000
export const catalogResultLimit = 24

// Shared by everyone in the room.
export const concurrentSearches = 6
export const reactionCooldownMs = 2000
export const reactionLevelLimit = 5
export const lyricSyncSeconds = 8

// Per public IP at each Cloudflare location. Pairing and API calls have
// independent counters with the same ceiling. Feedback has its own binding.
export const trafficPerMinute = 120
export const feedbackPerMinute = 3

// Optional Worker protection for new public room routes, per IP.
export const hostWindowMs = 10 * 60 * 1000
export const hostFreeLimit = 5
export const hostAttemptLimit = 10
export const hostPassSeconds = 24 * 60 * 60

// Transport safeguards, separate from the user action limits above.
export const commandBurst = 12
export const burstWindowMs = 500
export const commandChars = 512
export const phoneMessagesPerSecond = 30
export const screenMessagesPerSecond = 120
export const phonePacketChars = 4096
export const screenPacketChars = 65536
export const searchBodyBytes = 1024
