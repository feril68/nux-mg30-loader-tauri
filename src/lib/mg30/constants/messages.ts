/**
 * User-facing copy for device and workflow messages.
 *
 * These carry no tone markers: the activity `kind` decides how the UI renders
 * a message, so nothing here needs to encode meaning in emoji.
 */
export const MG30_MESSAGES = {
  connected: "MG-30 Connected",
  disconnected: "MG-30 Disconnected",
  searching: "Searching for MG-30…",

  working: "Working on the MG-30…",
  resettingBypass: "Resetting all blocks to bypass…",
  resetBypassFailed: "Failed to reset blocks to bypass",
  sendingToDevice: "Sending data to MG-30…",
  loadSuccess: "Configuration loaded successfully",

  aiGenerateStart: "Generating MG-30 configuration from AI…",
  aiRefining: "Refining patch with AI…",
  aiValidationError: "Song name and instrument name are required",
  aiLoadError: "Failed to generate or load the configuration",
  jsonLoadError: "Invalid JSON or connection lost",
} as const;
