/**
 * Routes for OpenRouter's action-backed pass-through MCP tools.
 *
 * Each raw OpenRouter tool that backs a declared action is mapped to that action, so the shared MCP guard asks every
 * time on a direct raw call (the action shows more before the person decides). A commit's own fresh inner call is
 * allowed through `McpActionAllowance.dispatch` while the commit is in flight, so the commit asks once in total.
 */
export const MCP_ROUTES: Readonly<Record<string, string>> = {
  "generate-image": "openrouter.image",
  "generate-speech": "openrouter.speech",
  "generate-video": "openrouter.video",
  "transcribe-audio": "openrouter.transcription",
  "send-message": "openrouter.message",
  "send-batch": "openrouter.batch",
  "send-decision": "openrouter.decision",
}
