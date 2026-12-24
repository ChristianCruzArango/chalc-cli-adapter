// layout.mjs — mapa autónomo de ubicaciones de los cinco asistentes soportados (spec 044, R1). Responsabilidad
// ÚNICA: declarar dónde lee cada asistente sus skills, MCP e instrucciones sin importar `lib/` de chalc.
// Razón de cambio: que un asistente cambie sus rutas (se contrasta con `lib/targetfiles.mjs` en tests).
//
// Este archivo lo emite chalc dentro de `.chalc/evals/lib/`. No edites aquí: se regenera al equipar el repo.

export const LAYOUT = {
  claude:      { skillsDir: ['.claude', 'skills'], mcpFile: ['.mcp.json'],                 mcpKey: 'mcpServers',  rulesFile: ['CLAUDE.md'] },
  codex:       { skillsDir: ['.chalc', 'skills'],  mcpFile: ['.codex', 'config.toml'],     mcpKey: 'mcp_servers', rulesFile: ['AGENTS.md'], mcpFormat: 'toml' },
  copilot:     { skillsDir: ['.chalc', 'skills'],  mcpFile: ['.vscode', 'mcp.json'],       mcpKey: 'servers',     rulesFile: ['AGENTS.md'] },
  cursor:      { skillsDir: ['.chalc', 'skills'],  mcpFile: ['.cursor', 'mcp.json'],       mcpKey: 'mcpServers',  rulesFile: ['AGENTS.md'] },
  antigravity: { skillsDir: ['.agents', 'skills'], mcpFile: ['.agents', 'mcp_config.json'], mcpKey: 'mcpServers',  rulesFile: ['AGENTS.md'] }
};
